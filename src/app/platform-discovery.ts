import type { Metadata, MetadataRoute } from 'next'
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, type Locale } from '../i18n/config'
import { isSurfaceHost, type PlatformSurface } from '../routing-config'
import { DIP_USE_CASES } from '../use-cases/registry'
import { QDIP_SITE_URL } from './seo-copy'

export const OBSERVATORY_SITE_URL = 'https://observatory.qdip.ai'
const STUDIO_SITE_URL = 'https://studio.qdip.ai'
const publicObservatoryPages = ['', 'challenges', 'developers', 'plugins'] as const
const pluginSlug = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/

export function discoverySurface(host: string | null): PlatformSurface {
  if (isSurfaceHost('observatory', host)) return 'observatory'
  if (isSurfaceHost('studio', host)) return 'studio'
  return 'site'
}

export function discoveryRobots(surface: PlatformSurface): MetadataRoute.Robots {
  const common = ['/platform/', '/admin/', '/api/']
  if (surface === 'site') {
    return {
      rules: { userAgent: '*', allow: '/', disallow: [...common, '/panel'] },
      sitemap: QDIP_SITE_URL + '/sitemap.xml',
      host: QDIP_SITE_URL,
    }
  }
  if (surface === 'studio') {
    // All localized workspace views have a noindex response header. The public
    // shell is crawlable so that crawlers can observe noindex; auth still owns access.
    return { rules: { userAgent: '*', allow: '/', disallow: [...common, '/panel', '/studio/'] }, host: STUDIO_SITE_URL }
  }
  const internal = SUPPORTED_LOCALES.flatMap((locale) => [
    `/${locale}/admin`,
    `/${locale}/decisions`,
    `/${locale}/portfolio`,
  ])
  return {
    rules: { userAgent: '*', allow: '/', disallow: [...common, '/panel', '/studio/', ...internal] },
    sitemap: OBSERVATORY_SITE_URL + '/sitemap.xml',
    host: OBSERVATORY_SITE_URL,
  }
}

function observatoryUrl(locale: Locale, path: string) {
  return `${OBSERVATORY_SITE_URL}/${locale}${path ? '/' + path.replace(/^\//, '') : ''}`
}

export function observatoryAlternates(
  locale: Locale,
  path = ''
): {
  canonical: string
  languages: Record<string, string>
} {
  return {
    canonical: observatoryUrl(locale, path),
    languages: {
      ...Object.fromEntries(SUPPORTED_LOCALES.map((language) => [language, observatoryUrl(language, path)])),
      'x-default': observatoryUrl(DEFAULT_LOCALE, path),
    },
  }
}

export function observatoryMetadata(locale: Locale, path: string, title: string, description: string): Metadata {
  const alternates = observatoryAlternates(locale, path)
  return {
    title: { absolute: title },
    description,
    alternates,
    openGraph: { title, description, url: alternates.canonical, siteName: 'QDIP Observatory', type: 'website' },
  }
}

/** Only server-published use cases and canonical slug names of already public plugins. */
export function observatorySitemap(
  visibleIds: readonly string[],
  published: readonly { name: string; slug?: string | null }[]
): MetadataRoute.Sitemap {
  const routes = new Set<string>(publicObservatoryPages)
  for (const application of DIP_USE_CASES) {
    if (visibleIds.includes(application.id)) routes.add(application.route.replace(/^\//, ''))
  }
  for (const plugin of published) {
    const slug = plugin.slug || plugin.name
    if (pluginSlug.test(slug)) routes.add(`plugins/${slug}`)
  }
  return SUPPORTED_LOCALES.flatMap((locale) =>
    [...routes].map((path) => {
      const { canonical, languages } = observatoryAlternates(locale, path)
      return { url: canonical, alternates: { languages } }
    })
  )
}
