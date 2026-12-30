import 'server-only'

import { z } from 'zod'
import { getQdipSession } from '@/lib/qdip-oidc'
import { isSurfaceHost } from '@/routing-config'

const text = z.string().trim().min(1).max(500)
const entrySchema = z.object({
  id: text,
  provider: text,
  label: text,
  period: text,
  currency: z.enum(['USD', 'PLN', 'EUR']),
  amountMinor: z.number().int().min(0).max(1_000_000_000_000),
  kind: z.enum(['paid', 'accrued', 'projected', 'tariff']),
  product: text.nullable(),
  note: text.optional(),
})
const ledgerSchema = z
  .object({
    asOf: z.iso.date(),
    products: z.array(text).max(100),
    entries: z.array(entrySchema).max(1000),
  })
  .refine(
    ({ products, entries }) =>
      new Set(products).size === products.length &&
      new Set(entries.map(({ id }) => id)).size === entries.length &&
      entries.every(({ product }) => product === null || products.includes(product))
  )

export type AccountingEntry = z.infer<typeof entrySchema>
type AccountingLedger = z.infer<typeof ledgerSchema>
type AccountingResult = { status: 'signin' | 'denied' | 'unavailable' } | { status: 'ready'; ledger: AccountingLedger }

/** The ledger stays in runtime configuration, never the public repository or browser bundle. */
export function accountingForRequest(host: string | null, signedSession: string | undefined): AccountingResult {
  if (!host || /[,\s@/?#]/.test(host) || !isSurfaceHost('site', host)) return { status: 'denied' }

  const session = getQdipSession(signedSession)
  if (!session) return { status: 'signin' }
  // An exact, explicitly authorized immutable subject, from the issuer-bound signed session.
  const owner = process.env.QDIP_ACCOUNTING_OWNER_SUB?.trim()
  if (!owner || session.sub !== owner) return { status: 'denied' }

  const raw = process.env.QDIP_ACCOUNTING_LEDGER
  if (!raw || raw.length > 500_000) return { status: 'unavailable' }
  try {
    const result = ledgerSchema.safeParse(JSON.parse(raw))
    return result.success ? { status: 'ready', ledger: result.data } : { status: 'unavailable' }
  } catch {
    return { status: 'unavailable' }
  }
}

export function totalsByCurrency(entries: readonly AccountingEntry[], kind: AccountingEntry['kind']) {
  const totals = new Map<AccountingEntry['currency'], number>()
  for (const entry of entries) {
    if (entry.kind === kind) totals.set(entry.currency, (totals.get(entry.currency) ?? 0) + entry.amountMinor)
  }
  return [...totals]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, amountMinor]) => ({ currency, amountMinor }))
}
