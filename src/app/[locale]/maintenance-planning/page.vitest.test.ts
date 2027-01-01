import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { observatorySitemap } from '../../platform-discovery'
import { maintenancePlanningCopy } from '@/features/maintenance-planning'
import { generateMetadata } from './page'

const metadata = (locale: string) => generateMetadata({ params: Promise.resolve({ locale }) })
const url = (locale: string) => `https://observatory.qdip.ai/${locale}/maintenance-planning`

describe('maintenance planning metadata', () => {
  it.each(['en', 'uk', 'pl'] as const)(
    'has its own title, canonical and language links in %s, as in the sitemap',
    async (locale) => {
      const { title, description, alternates } = await metadata(locale)
      const copy = maintenancePlanningCopy(locale)
      expect(title).toEqual({ absolute: `${copy.title} — QDIP Observatory` })
      expect(description).toBe(copy.subtitle)
      expect(alternates).toEqual({
        canonical: url(locale),
        languages: { en: url('en'), uk: url('uk'), pl: url('pl'), 'x-default': url('en') },
      })
      const entry = observatorySitemap([], []).find((item) => item.url === url(locale))
      expect(entry?.alternates?.languages).toEqual(alternates?.languages)
    }
  )

  it('is not indexed for an unknown language', async () => {
    expect(await metadata('de')).toEqual({ robots: { index: false, follow: false } })
  })
})
