import { NextRequest, NextResponse } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const request = vi.hoisted(() => ({ host: 'qdip.ai', session: undefined as string | undefined }))
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: request.host }),
  cookies: async () => ({ get: () => (request.session ? { value: request.session } : undefined) }),
}))

import { addCost, removeCost, stopMonthlyCost } from './cost-actions'
import { attachSession, QDIP_SESSION_COOKIE } from '@/lib/qdip-oidc'
import { amountInMinor, entriesFrom, nextPayment, readCostRecords, type CostRecords } from '@/lib/cost-records'

/** Stands in for gez: the same three requests its Caddyfile allows. */
const files = new Map<string, string>()
let down = false
const storage = vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
  const file = String(url).replace('https://gez.qdip.ai/_costs/', '')
  const reply = (status: number, body: string | null = null) =>
    new Response(body, { status, headers: { 'X-Costs': '1' } })
  if (down) return new Response(null, { status: 404 })
  if (!(init.headers as Record<string, string>).Cookie.endsWith(request.session ?? '-')) return reply(401)
  if (init.method === 'PUT' && file === 'costs.next.json') return (files.set(file, String(init.body)), reply(201))
  if (init.method === 'MOVE' && file === 'costs.next.json') {
    files.set('costs.json', files.get(file) ?? '')
    files.delete(file)
    return reply(204)
  }
  return files.has(file) ? reply(200, files.get(file)) : reply(404)
})
const signIn = (roles: Parameters<typeof attachSession>[2]['roles']) => {
  const response = new NextResponse()
  attachSession(response, new NextRequest('https://qdip.ai/panel'), {
    sub: 'person',
    issuer: 'https://identity.example.test',
    clientId: 'test-client',
    projectId: '123456789',
    organizationId: '987654321',
    expiresAt: Math.floor(Date.now() / 1000) + 600,
    roles,
  })
  request.session = response.cookies.get(QDIP_SESSION_COOKIE)?.value
}
const form = (values: Record<string, string> = {}) => {
  const data = new FormData()
  const all = {
    repeat: 'once',
    provider: 'Claude',
    amount: '20',
    currency: 'USD',
    date: '2026-01-05',
    product: '',
    note: '',
  }
  for (const [key, value] of Object.entries({ ...all, ...values })) data.set(key, value)
  return data
}
const stored = async () => {
  const result = await readCostRecords(request.session ?? '')
  if (result.status !== 'ready') throw new Error(result.status)
  return result.records
}
const monthly = (values: Partial<CostRecords['monthly'][number]> = {}): CostRecords => ({
  version: 1,
  payments: [],
  monthly: [
    {
      id: 'm',
      provider: 'Claude',
      currency: 'USD',
      amountMinor: 2000,
      product: null,
      note: '',
      from: '2026-10-05',
      until: null,
      skipped: [],
      ...values,
    },
  ],
})
const periods = (records: CostRecords, today: string) => entriesFrom(records, today).map(({ period }) => period)

beforeEach(() => {
  files.clear()
  down = false
  vi.stubGlobal('fetch', storage)
  vi.stubEnv('ZITADEL_ISSUER', 'https://identity.example.test')
  vi.stubEnv('ZITADEL_CLIENT_ID', 'test-client')
  vi.stubEnv('QDIP_AUTH_COOKIE_SECRET', 'test-cookie-signing-secret-longer-than-32-characters')
  vi.stubEnv('ZITADEL_QDIP_PROJECT_ID', '123456789')
  vi.stubEnv('ZITADEL_QDIP_ORGANIZATION_ID', '987654321')
  vi.stubEnv('QDIP_ACCOUNTING_LEDGER', JSON.stringify({ asOf: '2026-01-01', products: ['A'], entries: [] }))
  request.host = 'qdip.ai'
  signIn(['qdip_pixel'])
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('monthly costs', () => {
  it('appear on their day, not before, and once a month', () => {
    expect(periods(monthly(), '2026-10-04')).toEqual([])
    expect(periods(monthly(), '2026-12-04')).toEqual(['2026-11-05', '2026-10-05'])
    expect(periods(monthly(), '2026-12-05')).toEqual(['2026-12-05', '2026-11-05', '2026-10-05'])
    expect(nextPayment(monthly().monthly[0], '2026-12-05')).toBe('2027-01-05')
    expect(entriesFrom(monthly(), '2026-10-05')[0]).toMatchObject({ kind: 'paid', amountMinor: 2000, currency: 'USD' })
  })

  it('fall on the last day of a shorter month and return to their own day', () => {
    expect(periods(monthly({ from: '2027-12-31' }), '2028-03-31')).toEqual([
      '2028-03-31',
      '2028-02-29',
      '2028-01-31',
      '2027-12-31',
    ])
  })

  it('stop without losing what was added, and a month can be removed', () => {
    expect(periods(monthly({ until: '2026-11-20', skipped: ['2026-10'] }), '2027-03-01')).toEqual(['2026-11-05'])
  })
})

describe('cost form', () => {
  it('reads amounts exactly', () => {
    expect(['20', '20,5', '1 234.56', '0,07'].map(amountInMinor)).toEqual([2000, 2050, 123456, 7])
    expect(['', '-5', '1.234,56', '2e3', '20.555', '$20'].map(amountInMinor)).toEqual(Array(6).fill(null))
  })

  it('saves, removes and stops', async () => {
    expect((await addCost(form({ product: 'A' }))).ok).toBe(true)
    expect((await addCost(form({ repeat: 'monthly' }))).ok).toBe(true)
    const records = await stored()
    expect(records.payments[0]).toMatchObject({
      provider: 'Claude',
      amountMinor: 2000,
      product: 'A',
      date: '2026-01-05',
    })
    await removeCost(`own:${records.payments[0].id}`)
    await removeCost(`auto:${records.monthly[0].id}:2026-01`)
    await stopMonthlyCost(records.monthly[0].id)
    const after = await stored()
    expect(after.payments).toEqual([])
    expect(after.monthly[0].skipped).toEqual(['2026-01'])
    expect(after.monthly[0].until).toMatch(/^\d{4}-/)
  })

  it('keeps every record when several are added at once', async () => {
    await Promise.all(Array.from({ length: 12 }, (_, i) => addCost(form({ provider: `P${i}` }))))
    expect((await stored()).payments).toHaveLength(12)
    expect([...files.keys()]).toEqual(['costs.json'])
  })

  it('refuses everyone but the owner, on the site host only', async () => {
    await addCost(form({ repeat: 'monthly' }))
    const before = files.get('costs.json')
    const id = (await stored()).monthly[0].id
    const attempts = async () => {
      for (const attempt of [() => addCost(form()), () => removeCost(`auto:${id}:2026-01`), () => stopMonthlyCost(id)])
        expect((await attempt()).ok).toBe(false)
    }
    request.session = undefined
    await attempts()
    signIn(['observatory_admin'])
    await attempts()
    signIn(['qdip_pixel'])
    request.host = 'studio.qdip.ai'
    await attempts()
    expect(files.get('costs.json')).toBe(before)
  })

  it('refuses wrong values', async () => {
    const cases: Record<string, string>[] = [
      { amount: '0' },
      { provider: ' ' },
      { currency: 'GBP' },
      { date: '2026-02-30' },
      { date: '2099-01-01', repeat: 'monthly' },
      { product: 'Unknown' },
      { repeat: 'weekly' },
    ]
    for (const wrong of cases) expect((await addCost(form(wrong))).ok).toBe(false)
    expect([...files.keys()]).toEqual([])
  })

  it('writes nothing when the stored file is broken or the storage does not answer', async () => {
    files.set('costs.json', '{broken')
    expect((await addCost(form())).ok).toBe(false)
    expect(files.get('costs.json')).toBe('{broken')
    files.clear()
    down = true
    expect(await readCostRecords(request.session ?? '')).toEqual({ status: 'unavailable' })
    expect((await addCost(form())).ok).toBe(false)
    expect(files.size).toBe(0)
  })
})
