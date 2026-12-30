import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { countryOf, siteStatistics, summarizeMarks } from './site-statistics'

const now = new Date('2026-12-30T12:00:00Z')
const line = (uri: string, at = '2026-12-30T10:00:00Z') =>
  JSON.stringify({ ts: new Date(at).getTime() / 1000, request: { uri } })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('site statistics', () => {
  it('counts visits, countries, reached blocks and clicks', () => {
    const log = [
      line('/_s/uk/Europe-Warsaw/visit'),
      line('/_s/uk/Europe-Warsaw/see-top'),
      line('/_s/uk/Europe-Warsaw/see-about'),
      line('/_s/uk/Europe-Warsaw/go-form-about'),
      line('/_s/uk/Europe-Warsaw/go-form-try'),
      line('/_s/uk/Europe-Warsaw/scenario-5'),
      line('/_s/uk/Europe-Warsaw/longest-work'),
      line('/_s/en/Europe-Kyiv/visit', '2026-12-29T10:00:00Z'),
      line('/_s/pl/Europe-Warsaw/again'),
    ].join('\n')
    const result = summarizeMarks(log, 7, now)
    expect(result).toMatchObject({
      visits: 2,
      pages: 3,
      countries: [
        { key: 'PL', count: 1 },
        { key: 'UA', count: 1 },
      ],
      reached: { top: 1, about: 1 },
      longest: { work: 1 },
      scenarios: { '5': 1 },
      clicks: [{ key: 'form', count: 2 }],
    })
    expect(result.daily).toHaveLength(7)
    expect(result.daily.slice(-2)).toEqual([
      { day: '2026-12-29', count: 1 },
      { day: '2026-12-30', count: 1 },
    ])
  })

  it('separates the sites and sums them without double counting forms', () => {
    const log = [
      line('/_s/uk/Europe-Warsaw/visit'),
      line('/_s/uk/Europe-Warsaw/go-form-try'),
      line('/_s/qdip/uk/Europe-Warsaw/visit'),
      line('/_s/qdip/uk/Europe-Warsaw/page-decision'),
      line('/_s/qdip/uk/Europe-Warsaw/form'),
      line('/_s/ops/pl/Europe-Warsaw/visit'),
      line('/_s/ops/pl/Europe-Warsaw/end'),
      line('/_s/unknown/pl/Europe-Warsaw/visit'),
    ].join('\n')
    const all = summarizeMarks(log, 7, now)
    expect(all).toMatchObject({ visits: 3, forms: 1, finished: 1 })
    expect(all.sites.slice(0, 4)).toEqual([
      { key: 'gez', count: 1 },
      { key: 'ops', count: 1 },
      { key: 'qdip', count: 1 },
      { key: 'agro', count: 0 },
    ])
    expect(summarizeMarks(log, 7, now, 'qdip')).toMatchObject({
      visits: 1,
      forms: 1,
      openedPages: [{ key: 'decision', count: 1 }],
    })
    expect(summarizeMarks(log, 7, now, 'gez')).toMatchObject({ visits: 1, forms: 1, finished: 0 })
  })

  it('compares with the previous period only when it was recorded in full', () => {
    const recent = [
      line('/_s/uk/Europe-Warsaw/visit', '2026-12-30T20:30:00Z'),
      line('/_s/qdip/uk/Europe-Warsaw/visit', '2026-12-22T10:00:00Z'),
      line('/_s/uk/Europe-Warsaw/visit', '2026-12-20T10:00:00Z'),
    ]
    const late = new Date('2026-12-30T21:00:00Z')
    expect(summarizeMarks(recent.join('\n'), 7, late).previous).toBeNull()
    const full = [...recent, line('/_s/uk/Europe-Warsaw/see-top', '2026-12-17T10:00:00Z')].join('\n')
    const all = summarizeMarks(full, 7, late)
    expect(all.previous).toBe(2)
    expect(all.hours[21]).toBe(1)
    expect(all.siteDaily.gez).toEqual([0, 0, 0, 0, 0, 0, 1])
    expect(summarizeMarks(full, 7, late, 'qdip').previous).toBe(1)
  })

  it('puts a visit after midnight in Warsaw on the new day and ignores older days', () => {
    const result = summarizeMarks(
      [
        line('/_s/uk/Europe-Warsaw/visit', '2026-12-29T23:30:00Z'),
        line('/_s/uk/Europe-Warsaw/visit', '2026-12-01T10:00:00Z'),
      ].join('\n'),
      7,
      now
    )
    expect(result.visits).toBe(1)
    expect(result.daily.at(-1)).toEqual({ day: '2026-12-30', count: 1 })
  })

  it('ignores broken lines, foreign paths and our own test traffic', () => {
    const log = [
      '{broken',
      'null',
      line('/_s/uk/Europe-Warsaw/visit?x=1'),
      line('/_s/xx/Europe-Warsaw/visit'),
      line('/_s/uk/<script>/visit'),
      line('/_s/uk/Antarctica-Troll/visit'),
      JSON.stringify({ ts: 1e300, request: { uri: '/_s/uk/Europe-Warsaw/visit' } }),
    ].join('\n')
    expect(summarizeMarks(log, 7, now).visits).toBe(0)
  })

  it('finds the country for old, new and long time zone names', () => {
    expect(
      ['Europe-Kiev', 'Europe-Kyiv', 'Asia-Kolkata', 'America-Argentina-Buenos_Aires', 'America-Port-au-Prince'].map(
        countryOf
      )
    ).toEqual(['UA', 'UA', 'IN', 'AR', 'HT'])
    expect(['UTC', 'unknown', 'Nowhere-City'].map(countryOf)).toEqual(['unknown', 'unknown', 'unknown'])
  })

  it('reports missing data instead of zeros', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockResolvedValueOnce(new Response('no', { status: 404 }))
    expect(await siteStatistics('signed', 7, undefined, now)).toBeNull()
    fetchMock.mockRejectedValueOnce(new Error('offline'))
    expect(await siteStatistics('signed', 7, undefined, now)).toBeNull()
    fetchMock.mockResolvedValueOnce(new Response(line('/_s/uk/Europe-Warsaw/visit')))
    expect((await siteStatistics('signed', 7, undefined, now))?.visits).toBe(1)
    expect(fetchMock.mock.lastCall?.[1].headers).toEqual({ Cookie: 'qdip_oidc_session=signed' })
  })
})
