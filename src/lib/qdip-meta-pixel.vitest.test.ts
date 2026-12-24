import { afterEach, describe, expect, it } from 'vitest'
import { eligibleMetaLeadId, trackMetaLead, type PixelBrowser } from './qdip-meta-pixel'

const receipt = { ok: true, id: '76b9ff74-e71c-49cc-a960-69f8e98f9075', conversionEligible: true }

function browser(hostname: string): PixelBrowser {
  return { location: { hostname }, document }
}

afterEach(() => {
  document.querySelectorAll('script[data-qdip-meta-pixel]').forEach((script) => script.remove())
})

describe('QDIP Meta lead measurement', () => {
  it('accepts only explicitly consented, confirmed new Decision Intelligence inquiries', () => {
    expect(eligibleMetaLeadId(receipt, 'decision', true)).toBe(receipt.id)
    expect(eligibleMetaLeadId(receipt, 'decision', false)).toBeNull()
    expect(eligibleMetaLeadId(receipt, 'serviceops', true)).toBeNull()
    expect(eligibleMetaLeadId({ ...receipt, conversionEligible: false }, 'decision', true)).toBeNull()
    expect(eligibleMetaLeadId({ ok: true }, 'decision', true)).toBeNull()
    expect(eligibleMetaLeadId({ ...receipt, ok: false }, 'decision', true)).toBeNull()
    expect(eligibleMetaLeadId({ ...receipt, id: 'not-a-uuid' }, 'decision', true)).toBeNull()
    expect(eligibleMetaLeadId(null, 'decision', true)).toBeNull()
  })

  it('does not install the SDK on ServiceOps, other QDIP surfaces or previews', () => {
    for (const host of ['ops.qdip.ai', 'studio.qdip.ai', 'qdip.localhost', 'preview.vercel.app', 'qdip.ai.example']) {
      const client = browser(host)
      trackMetaLead(receipt.id, client)
      expect(client.fbq).toBeUndefined()
    }
    expect(document.querySelector('script[data-qdip-meta-pixel]')).toBeNull()
  })

  it('initializes the exact dataset, disables automatic collection and queues one Lead per receipt', () => {
    const client = browser('qdip.ai')
    trackMetaLead(receipt.id, client)
    trackMetaLead(receipt.id, client)
    expect(client.fbq?.queue).toEqual([
      ['set', 'autoConfig', false, '1697076251827715'],
      ['init', '1697076251827715'],
      ['trackSingle', '1697076251827715', 'Lead', {}, { eventID: receipt.id }],
    ])
    const scripts = document.querySelectorAll<HTMLScriptElement>('script[data-qdip-meta-pixel]')
    expect(scripts).toHaveLength(1)
    expect(scripts[0].src).toBe('https://connect.facebook.net/en_US/fbevents.js')
  })
})
