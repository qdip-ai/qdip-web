import 'server-only'

import { z } from 'zod'
import { QDIP_SESSION_COOKIE } from '@/lib/qdip-oidc'

const MARKS_URL = 'https://gez.qdip.ai/_marks'
const MAX_BYTES = 50 * 1024 * 1024
const DAY_ZONE = 'Europe/Warsaw'
/** Traffic of our own automated check of the page. */
const TEST_ZONE = 'Antarctica-Troll'

const lineSchema = z.object({ ts: z.number(), request: z.object({ uri: z.string().max(200) }) })
const MARK =
  /^\/_s\/(?:(qdip|studio|observatory|future|ops|agro|ro|cats)\/)?(en|uk|pl)\/([\w+-]{1,40})\/([a-z0-9-]{1,30})$/

export const SITES = ['gez', 'qdip', 'studio', 'observatory', 'future', 'ops', 'agro', 'ro', 'cats'] as const
export type Site = (typeof SITES)[number]

export type Count = { key: string; count: number }
export type SiteStatistics = {
  visits: number
  /** Visits in the period of the same length before; null while it is not fully recorded yet. */
  previous: number | null
  /** Visits by hour of the day, Warsaw time. */
  hours: number[]
  siteDaily: Record<Site, number[]>
  pages: number
  finished: number
  forms: number
  sites: Count[]
  openedPages: Count[]
  daily: { day: string; count: number }[]
  languages: Count[]
  countries: Count[]
  reached: Record<string, number>
  longest: Record<string, number>
  scenarios: Record<string, number>
  clicks: Count[]
}

let zoneCountries: Map<string, string> | undefined
function countryByZone() {
  if (zoneCountries) return zoneCountries
  zoneCountries = new Map()
  for (let a = 65; a <= 90; a++)
    for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b)
      const locale = new Intl.Locale(`und-${code}`) as Intl.Locale & {
        getTimeZones?: () => string[]
        timeZones?: string[]
      }
      // Withdrawn codes (DD, SU, UK) resolve to their current region and are skipped.
      if (locale.region !== code) continue
      for (const zone of locale.getTimeZones?.() ?? locale.timeZones ?? []) zoneCountries.set(zone, code)
    }
  return zoneCountries
}

/** The page sends "Europe-Warsaw"; old and new zone names (Kiev, Kyiv) lead to the same country. */
export function countryOf(mark: string): string {
  for (const zone of [mark.replace('-', '/'), mark.replace('-', '/').replace('-', '/')]) {
    try {
      const canonical = new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone
      const country = countryByZone().get(canonical) ?? countryByZone().get(zone)
      if (country) return country
    } catch {
      // Not a time zone name: try the next spelling.
    }
  }
  return 'unknown'
}

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: DAY_ZONE, dateStyle: 'short' })
const hourFormat = new Intl.DateTimeFormat('en-GB', { timeZone: DAY_ZONE, hour: '2-digit', hourCycle: 'h23' })
const sorted = (counts: Map<string, number>): Count[] =>
  [...counts].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))

/** Without a site, sums all of them. */
export function summarizeMarks(log: string, days: number, now: Date, site?: Site): SiteStatistics {
  const today = new Date(`${dayFormat.format(now)}T12:00:00Z`).getTime()
  const dayAgo = (n: number) => new Date(today - n * 86_400_000).toISOString().slice(0, 10)
  const daily = new Map(Array.from({ length: days }, (_, i) => [dayAgo(days - 1 - i), 0]))
  const dayIndex = new Map([...daily.keys()].map((day, i) => [day, i]))
  const firstDay = dayAgo(days - 1)
  const previousFirstDay = dayAgo(2 * days - 1)
  let earliestDay = '9999'
  let previous = 0
  const hours = Array<number>(24).fill(0)
  const siteDaily = Object.fromEntries(SITES.map((name) => [name, Array<number>(days).fill(0)])) as Record<
    Site,
    number[]
  >
  const languages = new Map<string, number>()
  const countries = new Map<string, number>()
  const events = new Map<string, number>()
  const sites = new Map<string, number>(SITES.map((name) => [name, 0]))
  const add = (counts: Map<string, number>, key: string) => counts.set(key, (counts.get(key) ?? 0) + 1)

  for (const line of log.split('\n')) {
    if (!line) continue
    let raw: unknown
    try {
      raw = JSON.parse(line)
    } catch {
      continue
    }
    const parsed = lineSchema.safeParse(raw)
    const mark = parsed.success ? MARK.exec(parsed.data.request.uri) : null
    if (!parsed.success || !mark || mark[3] === TEST_ZONE) continue
    const time = parsed.data.ts * 1000
    if (!Number.isFinite(time) || Math.abs(time) > 8e15) continue
    const day = dayFormat.format(time)
    const [, source = 'gez', language, zone, event] = mark
    if (day < earliestDay) earliestDay = day
    if (event === 'visit' && day >= previousFirstDay && day < firstDay && (!site || source === site)) previous++
    const index = dayIndex.get(day)
    if (index === undefined) continue
    if (event === 'visit') {
      add(sites, source)
      siteDaily[source as Site][index]++
    }
    if (site && source !== site) continue
    add(events, event)
    if (event === 'visit') {
      add(daily, day)
      hours[Number(hourFormat.format(time))]++
      add(languages, language)
      add(countries, countryOf(zone))
    }
  }

  const group = (prefix: string) =>
    new Map([...events].filter(([name]) => name.startsWith(prefix)).map(([name, n]) => [name.slice(prefix.length), n]))
  const clicks = new Map<string, number>()
  for (const [name, n] of group('go-')) {
    const target = name.split('-')[0]
    clicks.set(target, (clicks.get(target) ?? 0) + n)
  }
  const visits = events.get('visit') ?? 0
  return {
    visits,
    previous: earliestDay <= previousFirstDay ? previous : null,
    hours,
    siteDaily,
    pages: visits + (events.get('again') ?? 0),
    finished: (events.get('see-about') ?? 0) + (events.get('end') ?? 0),
    // gez has no form of its own: there it is the clicks that lead to the form.
    forms: site === 'gez' ? (clicks.get('form') ?? 0) : (events.get('form') ?? 0),
    sites: sorted(sites),
    openedPages: sorted(group('page-')),
    daily: [...daily].map(([day, count]) => ({ day, count })),
    languages: sorted(languages),
    countries: sorted(countries),
    reached: Object.fromEntries(group('see-')),
    longest: Object.fromEntries(group('longest-')),
    scenarios: Object.fromEntries(group('scenario-')),
    clicks: sorted(clicks),
  }
}

/** Reads with the owner's own sign-in, which gez checks through /api/owner-access.
 *  Returns null when the marks cannot be read: the panel then says so instead of showing zeros. */
export async function siteStatistics(
  signedSession: string,
  days: number,
  site?: Site,
  now = new Date()
): Promise<SiteStatistics | null> {
  try {
    const response = await fetch(MARKS_URL, {
      headers: { Cookie: `${QDIP_SESSION_COOKIE}=${signedSession}` },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok || Number(response.headers.get('content-length')) > MAX_BYTES) return null
    return summarizeMarks(await response.text(), days, now, site)
  } catch {
    return null
  }
}
