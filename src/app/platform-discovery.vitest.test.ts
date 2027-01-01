import { describe, expect, it } from 'vitest'
import { discoveryRobots, discoverySurface, observatoryAlternates, observatorySitemap } from './platform-discovery'

describe('public platform discovery', () => {
  it('classifies known hosts without reflecting arbitrary Host values into canonical URLs', () => {
    expect(discoverySurface('www.qdip.ai')).toBe('site')
    expect(discoverySurface('observatory.qdip.ai:443')).toBe('observatory')
    expect(discoverySurface('studio.localhost:3000')).toBe('studio')
    expect(discoverySurface('observatory.qdip.ai.attacker.example')).toBe('site')
    expect(discoverySurface(null)).toBe('site')
  })

  it('serves host-local robots and does not advertise any workspace sitemap', () => {
    const site = discoveryRobots('site')
    const observatory = discoveryRobots('observatory')
    const studio = discoveryRobots('studio')
    expect(site.sitemap).toBe('https://qdip.ai/sitemap.xml')
    expect(observatory.sitemap).toBe('https://observatory.qdip.ai/sitemap.xml')
    expect(studio.sitemap).toBeUndefined()
    expect(observatory.rules).toMatchObject({ disallow: ['/platform/', '/admin/', '/api/', '/studio/'] })
    // Protected pages are not listed, but crawlers can observe their noindex header.
    expect(JSON.stringify(observatory.rules)).not.toMatch(/\/uk\/decisions|\/pl\/admin|\/en\/portfolio/)
  })

  it('includes only fixed public routes and authorized published entries, with reciprocal canonical locales', () => {
    const sitemap = observatorySitemap(
      ['resource-allocation', 'unknown-private-id'],
      [
        { name: 'legacy', slug: 'public-plugin' },
        { name: 'invalid', slug: '../private' },
        { name: 'public-plugin', slug: 'public-plugin' },
      ]
    )
    expect(sitemap).toHaveLength(18)
    const urls = new Set(sitemap.map((entry) => entry.url))
    expect(urls.size).toBe(18)
    expect(urls.has('https://observatory.qdip.ai/pl/resource-allocation')).toBe(true)
    expect(urls.has('https://observatory.qdip.ai/uk/plugins/public-plugin')).toBe(true)
    expect(urls.has('https://observatory.qdip.ai/uk/maintenance-planning')).toBe(false)
    expect(
      [...urls].some((url) =>
        /legacy|private|decisions|portfolio|admin|gtm-lab|doctor|maintenance-planning|readiness-recovery/.test(url)
      )
    ).toBe(false)
    for (const entry of sitemap) {
      expect(Object.values(entry.alternates!.languages!).every((url) => urls.has(String(url)))).toBe(true)
    }
    expect(observatorySitemap([], [])).toHaveLength(12) // Core unavailable: no dynamic entries.
    expect(observatoryAlternates('uk', '/resource-allocation')).toEqual({
      canonical: 'https://observatory.qdip.ai/uk/resource-allocation',
      languages: {
        en: 'https://observatory.qdip.ai/en/resource-allocation',
        uk: 'https://observatory.qdip.ai/uk/resource-allocation',
        pl: 'https://observatory.qdip.ai/pl/resource-allocation',
        'x-default': 'https://observatory.qdip.ai/en/resource-allocation',
      },
    })
  })
})
