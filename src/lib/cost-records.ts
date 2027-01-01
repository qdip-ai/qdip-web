import 'server-only'

import { z } from 'zod'
import type { AccountingEntry } from '@/lib/qdip-accounting'
import { QDIP_SESSION_COOKIE } from '@/lib/qdip-oidc'

const date = z.iso.date()
const common = {
  id: z.string().min(1).max(60),
  provider: z.string().trim().min(1).max(100),
  currency: z.enum(['USD', 'PLN', 'EUR']),
  amountMinor: z.number().int().min(1).max(1_000_000_000),
  product: z.string().trim().min(1).max(500).nullable(),
  note: z.string().trim().max(300),
}
const paymentSchema = z.object({ ...common, date })
/** Repeats every month on the day of `from`; `until` is the last day it may be added. */
const monthlySchema = z.object({
  ...common,
  from: date,
  until: date.nullable(),
  skipped: z.array(z.string().regex(/^\d{4}-\d{2}$/)).max(1200),
})
const recordsSchema = z.object({
  version: z.literal(1),
  payments: z.array(paymentSchema).max(10_000),
  monthly: z.array(monthlySchema).max(200),
})
export type CostRecords = z.infer<typeof recordsSchema>
export type MonthlyCost = z.infer<typeof monthlySchema>

export const todayInWarsaw = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', dateStyle: 'short' }).format(now)

/** The n-th payment date; a day the month does not have becomes its last day. */
function paymentDate(from: string, n: number): string {
  const [year, month, day] = from.split('-').map(Number)
  const lastDay = new Date(Date.UTC(year, month + n, 0)).getUTCDate()
  return new Date(Date.UTC(year, month - 1 + n, Math.min(day, lastDay))).toISOString().slice(0, 10)
}

function duePayments({ from, until, skipped }: MonthlyCost, today: string): string[] {
  const dates: string[] = []
  const end = until && until < today ? until : today
  for (let n = 0, next = from; next <= end; next = paymentDate(from, ++n))
    if (!skipped.includes(next.slice(0, 7))) dates.push(next)
  return dates
}

export function nextPayment({ from }: MonthlyCost, today: string): string {
  let n = 0
  while (paymentDate(from, n) <= today) n++
  return paymentDate(from, n)
}

/** Monthly costs are worked out on reading: nothing runs on a schedule, so no month can be missed or added twice. */
export function entriesFrom({ payments, monthly }: CostRecords, today: string): AccountingEntry[] {
  const entry = (
    { provider, currency, amountMinor, product, note }: CostRecords['payments'][number] | MonthlyCost,
    id: string,
    label: string,
    period: string
  ): AccountingEntry => ({
    id,
    provider,
    label,
    period,
    currency,
    amountMinor,
    kind: 'paid',
    product,
    ...(note ? { note } : {}),
  })
  return [
    ...payments
      .filter((payment) => payment.date <= today)
      .map((payment) => entry(payment, `own:${payment.id}`, 'Додано вручну', payment.date)),
    ...monthly.flatMap((cost) =>
      duePayments(cost, today).map((day) =>
        entry(cost, `auto:${cost.id}:${day.slice(0, 7)}`, 'Щомісяця, автоматично', day)
      )
    ),
  ].sort((a, b) => b.period.localeCompare(a.period))
}

const COSTS_URL = 'https://gez.qdip.ai/_costs'

export type RecordsResult = { status: 'unavailable' } | { status: 'ready'; records: CostRecords }

/** The file is on the volume of gez, which asks /api/owner-access about this very session. */
const request = (session: string, file: string, init: RequestInit = {}) =>
  fetch(`${COSTS_URL}/${file}`, {
    ...init,
    headers: { ...init.headers, Cookie: `${QDIP_SESSION_COOKIE}=${session}` },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  })

/** Only a "no such file" that comes from the cost storage itself means an empty list; anything else is a failure. */
export async function readCostRecords(session: string): Promise<RecordsResult> {
  try {
    const response = await request(session, 'costs.json')
    if (response.status === 404 && response.headers.get('x-costs') === '1')
      return { status: 'ready', records: { version: 1, payments: [], monthly: [] } }
    if (!response.ok) return { status: 'unavailable' }
    const parsed = recordsSchema.safeParse(await response.json())
    return parsed.success ? { status: 'ready', records: parsed.data } : { status: 'unavailable' }
  } catch {
    return { status: 'unavailable' }
  }
}

let queue: Promise<unknown> = Promise.resolve()

/** Changes run one after another. The new file is written beside the old one and then swapped in. */
export function changeCostRecords(session: string, change: (records: CostRecords) => CostRecords): Promise<boolean> {
  const run = async () => {
    const current = await readCostRecords(session)
    if (current.status !== 'ready') return false
    const body = JSON.stringify(recordsSchema.parse(change(current.records)))
    const written = await request(session, 'costs.next.json', { method: 'PUT', body })
    if (!written.ok) return false
    const swapped = await request(session, 'costs.next.json', {
      method: 'MOVE',
      headers: { Destination: '/_costs/costs.json', Overwrite: 'T' },
    })
    return swapped.ok
  }
  const result = queue.then(run)
  queue = result.catch(() => undefined)
  return result
}

/** "20", "20,5", "1 234.56" → cents. Null when it is not an amount. */
export function amountInMinor(text: string): number | null {
  const match = /^(\d{1,8})(?:[.,](\d{1,2}))?$/.exec(text.replace(/[\s\u00a0\u202f]/g, ''))
  if (!match) return null
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
}

export function removeRecord(records: CostRecords, entryId: string): CostRecords {
  const [source, id, month] = entryId.split(':')
  if (source === 'own') return { ...records, payments: records.payments.filter((payment) => payment.id !== id) }
  if (source === 'auto' && month)
    return {
      ...records,
      monthly: records.monthly.map((cost) =>
        cost.id === id && !cost.skipped.includes(month) ? { ...cost, skipped: [...cost.skipped, month] } : cost
      ),
    }
  return records
}

/** What was already added stays. A cost that never came due disappears altogether. */
export function stopMonthly(records: CostRecords, id: string, today: string): CostRecords {
  return {
    ...records,
    monthly: records.monthly
      .filter((cost) => cost.id !== id || cost.from <= today)
      .map((cost) => (cost.id === id && !cost.until ? { ...cost, until: today } : cost)),
  }
}
