import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from './route'

const { sendDecisionLead } = vi.hoisted(() => ({ sendDecisionLead: vi.fn() }))

vi.mock('@/lib/decision-lead', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/decision-lead')>()),
  ZohoMailDelivery: class {
    sendDecisionLead = sendDecisionLead
  },
}))

const valid = {
  name: 'Ada Lovelace',
  organization: 'Example Org',
  email: 'ada@example.org',
  decision: 'Choose which projects get capacity.',
  locale: 'en',
  website: '',
}
let sequence = 0

function request(body: object) {
  return new NextRequest('https://qdip.ai/api/decision-inquiry', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': 'test-' + ++sequence },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  sendDecisionLead.mockReset().mockResolvedValue(undefined)
})

describe('Decision inquiry conversion receipt', () => {
  it('marks a confirmed delivery as eligible and an identical retry as ineligible', async () => {
    const first = await POST(request(valid))
    const receipt = await first.json()
    expect(first.status).toBe(200)
    expect(receipt).toEqual({ ok: true, id: expect.any(String), conversionEligible: true })

    const retry = await POST(request(valid))
    expect(await retry.json()).toEqual({ ok: true, id: receipt.id, conversionEligible: false })
    expect(sendDecisionLead).toHaveBeenCalledTimes(1)
  })

  it('never returns an eligible receipt for failed delivery or invalid data', async () => {
    sendDecisionLead.mockRejectedValueOnce(new Error('smtp_delivery_failed'))
    const failed = await POST(request({ ...valid, email: 'failure@example.org' }))
    expect(failed.status).toBe(502)
    expect(await failed.json()).toEqual({ error: 'delivery_failed' })

    const invalid = await POST(request({ ...valid, email: 'invalid' }))
    expect(invalid.status).toBe(400)
    expect(await invalid.json()).not.toHaveProperty('conversionEligible')

    const honeypot = await POST(request({ ...valid, website: 'bot' }))
    expect(await honeypot.json()).not.toHaveProperty('conversionEligible')
    expect(sendDecisionLead).toHaveBeenCalledTimes(1)
  })
})
