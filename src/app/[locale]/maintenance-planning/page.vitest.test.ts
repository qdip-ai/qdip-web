import { describe, expect, it, vi } from 'vitest'

vi.mock('next/navigation', () => ({
  redirect: (href: string) => {
    throw new Error(`REDIRECT:${href}`)
  },
  notFound: () => {
    throw new Error('NOT_FOUND')
  },
}))

import MaintenancePlanningPage, { metadata } from './page'

describe('retired maintenance planning route', () => {
  it.each(['en', 'uk', 'pl'] as const)('redirects directly to the existing RR in %s', async (locale) => {
    await expect(MaintenancePlanningPage({ params: Promise.resolve({ locale }) })).rejects.toThrow(
      `REDIRECT:https://rr.qdip.ai/${locale}`
    )
  })
  it('does not advertise a duplicate page or redirect an unsupported language', async () => {
    expect(metadata.robots).toEqual({ index: false, follow: true })
    await expect(MaintenancePlanningPage({ params: Promise.resolve({ locale: 'de' }) })).rejects.toThrow('NOT_FOUND')
  })
})
