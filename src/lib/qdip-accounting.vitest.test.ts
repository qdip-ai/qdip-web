import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('server-only', () => ({}))

import { attachSession, QDIP_SESSION_COOKIE } from '@/lib/qdip-oidc'
import { GET as ownerCheck } from '@/app/api/owner-access/route'
import { accountingForRequest, totalsByCurrency } from './qdip-accounting'

const date = '2026-01-01'
const entry = {
  id: 'test-invoice',
  provider: 'Test provider',
  label: 'Invoice',
  period: date,
  currency: 'USD',
  amountMinor: 1234,
  kind: 'paid',
  product: 'Test product',
} as const
const ledger = {
  asOf: date,
  products: ['Test product'],
  entries: [entry],
}

beforeEach(() => {
  vi.stubEnv('ZITADEL_ISSUER', 'https://identity.example.test')
  vi.stubEnv('ZITADEL_CLIENT_ID', 'test-client')
  vi.stubEnv('QDIP_AUTH_COOKIE_SECRET', 'test-cookie-signing-secret-longer-than-32-characters')
  vi.stubEnv('ZITADEL_QDIP_PROJECT_ID', '123456789')
  vi.stubEnv('ZITADEL_QDIP_ORGANIZATION_ID', '987654321')
  vi.stubEnv('QDIP_ACCOUNTING_LEDGER', JSON.stringify(ledger))
})

afterEach(() => vi.unstubAllEnvs())

function signedSession(hasPixelRole = true, expiry = Math.floor(Date.now() / 1000) + 600) {
  const request = new NextRequest('https://qdip.ai/accounting')
  const response = new NextResponse()
  attachSession(response, request, {
    sub: hasPixelRole ? 'owner' : 'another-admin',
    issuer: 'https://identity.example.test',
    clientId: 'test-client',
    projectId: '123456789',
    organizationId: '987654321',
    expiresAt: expiry,
    roles: hasPixelRole ? ['qdip_pixel'] : ['observatory_admin'],
  })
  return response.cookies.get(QDIP_SESSION_COOKIE)?.value
}

describe('private accounting boundary', () => {
  it('returns data only to the authenticated user with the exact qdip_pixel role on the site', () => {
    expect(accountingForRequest('qdip.ai', signedSession())).toEqual({ status: 'ready', ledger })
    expect(accountingForRequest('qdip.ai', undefined)).toEqual({ status: 'signin' })
    expect(accountingForRequest('qdip.ai', signedSession(false))).toEqual({ status: 'denied' })
    expect(accountingForRequest('studio.qdip.ai', signedSession())).toEqual({ status: 'denied' })
    expect(accountingForRequest('qdip.ai, studio.qdip.ai', signedSession())).toEqual({ status: 'denied' })
  })

  it('tells gez.qdip.ai the same answer', () => {
    const ask = (host: string, cookie?: string) =>
      ownerCheck(
        new NextRequest('https://qdip.ai/api/owner-access', {
          headers: { host, ...(cookie ? { cookie: `${QDIP_SESSION_COOKIE}=${cookie}` } : {}) },
        })
      ).status
    expect(ask('qdip.ai', signedSession())).toBe(204)
    expect(ask('qdip.ai')).toBe(401)
    expect(ask('qdip.ai', signedSession(true, 1))).toBe(401)
    expect(ask('qdip.ai', signedSession(false))).toBe(403)
    expect(ask('studio.qdip.ai', signedSession())).toBe(403)
  })

  it('fails closed for tampering, expired sessions and missing role', () => {
    const signed = signedSession()
    expect(accountingForRequest('qdip.ai', signed + 'tampered')).toEqual({ status: 'signin' })
    expect(accountingForRequest('qdip.ai', signedSession(true, 1))).toEqual({ status: 'signin' })
    expect(accountingForRequest('qdip.ai', signedSession(false))).toEqual({ status: 'denied' })
  })

  it('rejects duplicate records, invalid amounts and missing ledger without disclosing raw configuration', () => {
    for (const raw of [
      '',
      '{invalid',
      JSON.stringify({ ...ledger, entries: [entry, entry] }),
      JSON.stringify({ ...ledger, entries: [{ ...entry, amountMinor: -1 }] }),
      JSON.stringify({ ...ledger, entries: [{ ...entry, product: 'Unknown' }] }),
    ]) {
      vi.stubEnv('QDIP_ACCOUNTING_LEDGER', raw)
      expect(accountingForRequest('qdip.ai', signedSession())).toEqual({ status: 'unavailable' })
      expect(accountingForRequest('qdip.ai', signedSession(false))).toEqual({ status: 'denied' })
    }
  })

  it('uses integer minor units and does not add other currencies or non-paid records into paid totals', () => {
    expect(
      totalsByCurrency(
        [
          entry,
          { ...entry, id: 'second', amountMinor: 1 },
          { ...entry, id: 'pln', currency: 'PLN', amountMinor: 100 },
          { ...entry, id: 'accrued', kind: 'accrued' },
          { ...entry, id: 'projected', kind: 'projected' },
          { ...entry, id: 'tariff', kind: 'tariff' },
        ],
        'paid'
      )
    ).toEqual([
      { currency: 'PLN', amountMinor: 100 },
      { currency: 'USD', amountMinor: 1235 },
    ])
    expect(totalsByCurrency([], 'paid')).toEqual([])
  })
})
