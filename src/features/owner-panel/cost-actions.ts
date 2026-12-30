'use server'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { cookies, headers } from 'next/headers'
import { z } from 'zod'
import { amountInMinor, changeCostRecords, removeRecord, stopMonthly, todayInWarsaw } from '@/lib/cost-records'
import { accountingForRequest } from '@/lib/qdip-accounting'
import { QDIP_SESSION_COOKIE } from '@/lib/qdip-oidc'

export type CostResult = { ok: boolean; message: string }
const refused: CostResult = { ok: false, message: 'Немає доступу. Увійдіть у панель ще раз.' }
const notSaved: CostResult = { ok: false, message: 'Не збережено: сховище витрат недоступне.' }

/** Every action checks the owner again: an action can be called without opening the page. */
async function owner() {
  const [requestHeaders, cookieStore] = await Promise.all([headers(), cookies()])
  const session = cookieStore.get(QDIP_SESSION_COOKIE)?.value
  const result = accountingForRequest(requestHeaders.get('host'), session)
  return result.status === 'ready' && session ? { session, products: result.ledger.products } : null
}

async function save(
  session: string,
  change: Parameters<typeof changeCostRecords>[1],
  message: string
): Promise<CostResult> {
  try {
    if (!(await changeCostRecords(session, change))) return notSaved
  } catch {
    console.error('cost_records', { status: 'write_error' })
    return notSaved
  }
  revalidatePath('/panel')
  return { ok: true, message }
}

const formSchema = z.object({
  repeat: z.enum(['once', 'monthly']),
  provider: z.string().trim().min(1).max(100),
  amount: z.string().max(30),
  currency: z.enum(['USD', 'PLN', 'EUR']),
  date: z.iso.date(),
  product: z.string().max(500),
  note: z.string().trim().max(300),
})

export async function addCost(form: FormData): Promise<CostResult> {
  const access = await owner()
  if (!access) return refused
  const parsed = formSchema.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { ok: false, message: 'Заповніть назву, суму й дату.' }
  const { repeat, provider, amount, currency, date, note } = parsed.data
  const amountMinor = amountInMinor(amount)
  if (!amountMinor) return { ok: false, message: 'Перевірте суму: наприклад, 20 або 20,50.' }
  const today = todayInWarsaw()
  if (date < '2020-01-01' || date > `${Number(today.slice(0, 4)) + 2}-12-31`)
    return { ok: false, message: 'Перевірте рік у даті.' }
  if (repeat === 'once' && date > today)
    return { ok: false, message: 'Ця дата ще не настала. Разову витрату додають, коли її сплачено.' }
  const product = parsed.data.product || null
  if (product && !access.products.includes(product)) return { ok: false, message: 'Такого продукту немає.' }

  const record = { id: randomUUID(), provider, currency, amountMinor, product, note }
  return repeat === 'once'
    ? save(
        access.session,
        (records) => ({ ...records, payments: [...records.payments, { ...record, date }] }),
        'Витрату додано.'
      )
    : save(
        access.session,
        (records) => ({
          ...records,
          monthly: [...records.monthly, { ...record, from: date, until: null, skipped: [] }],
        }),
        'Щомісячну витрату налаштовано.'
      )
}

export async function removeCost(entryId: string): Promise<CostResult> {
  const access = await owner()
  if (!access) return refused
  if (typeof entryId !== 'string') return notSaved
  return save(access.session, (records) => removeRecord(records, entryId), 'Видалено.')
}

export async function stopMonthlyCost(id: string): Promise<CostResult> {
  const access = await owner()
  if (!access) return refused
  if (typeof id !== 'string') return notSaved
  return save(access.session, (records) => stopMonthly(records, id, todayInWarsaw()), 'Зупинено.')
}
