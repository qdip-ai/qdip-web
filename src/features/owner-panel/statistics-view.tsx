import type { ReactNode } from 'react'
import { area as areaShape, curveMonotoneX, line as lineShape } from 'd3'
import { ChevronDown } from 'lucide-react'
import Link from 'next/link'
import { SITES, type Count, type Site, type SiteStatistics } from '@/lib/site-statistics'
import panel from './panel.module.css'
import { SiteSelect } from './site-select'
import styles from './statistics.module.css'
import { VisitsChart } from './visits-chart'

export const PERIODS = [7, 30, 90]
export const SITE_NAMES: Record<Site, string> = {
  gez: 'gez.qdip.ai',
  qdip: 'qdip.ai',
  studio: 'studio.qdip.ai',
  observatory: 'observatory.qdip.ai',
  future: 'future.qdip.ai',
  ops: 'ops.qdip.ai',
  agro: 'agro.qdip.ai',
  ro: 'ro.qdip.ai',
  cats: 'cats.qdip.ai',
}
const BLOCKS: [string, string][] = [
  ['top', 'Перший екран'],
  ['try', 'Приклад із 5 сценаріями'],
  ['loop', 'Підхід'],
  ['work', 'Продукти'],
  ['writing', 'Питання'],
  ['about', 'Хто за цим стоїть'],
]
const SCENARIOS: [string, string][] = [
  ['1', 'Найкращий результат'],
  ['2', 'Стабільний ризик'],
  ['3', 'Середній результат'],
  ['4', 'Негативна тенденція'],
  ['5', 'Банкрутство'],
]
const PAGE_NAMES: Record<string, string> = { home: 'Головна', other: 'Інші сторінки' }
const TARGETS: Record<string, string> = {
  form: 'Форма «Описати проблему»',
  linkedin: 'LinkedIn',
  qdip: 'QDIP',
  serviceops: 'ServiceOps',
  ops: 'ServiceOps',
  future: 'Future Engine',
  gez: 'gez.qdip.ai',
  studio: 'Studio',
  observatory: 'Observatory',
  agro: 'AgroOps',
  ro: 'Route Optimizer',
  cats: 'Котячий Картель',
  email: 'Пошта',
  phone: 'Телефон',
}
const LANGUAGES: Record<string, string> = { uk: 'Українська', en: 'Англійська', pl: 'Польська' }

const regions = new Intl.DisplayNames('uk', { type: 'region' })
const country = (code: string) =>
  code === 'unknown'
    ? '🌐 Невідомо'
    : `${String.fromCodePoint(...[...code].map((c) => c.charCodeAt(0) + 127397))} ${regions.of(code) ?? code}`
const dayLabel = (day: string) =>
  new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(day))
const plural = new Intl.PluralRules('uk')
const visitsWord = (n: number) => (['one', 'few'].includes(plural.select(n)) ? 'відвідування' : 'відвідувань')
const named = (names: [string, string][], counts: Record<string, number>): Count[] =>
  names.map(([id, key]) => ({ key, count: counts[id] ?? 0 }))

/** Paths in a 100 × 100 box; `top` leaves room above the highest point. */
function curve(counts: number[], top: number) {
  const peak = Math.max(1, ...counts)
  const points = counts.map((count, i): [number, number] => [
    (i / (counts.length - 1)) * 100,
    98 - (count / peak) * (98 - top),
  ])
  return {
    points,
    line: lineShape().curve(curveMonotoneX)(points) ?? '',
    area: areaShape().curve(curveMonotoneX).y0(100)(points) ?? '',
  }
}

function Card({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className={styles.card}>
      <h2>{title}</h2>
      {note ? <p className={styles.note}>{note}</p> : null}
      {children}
    </section>
  )
}

function Bars({ rows, of }: { rows: Count[]; of?: number }) {
  const max = Math.max(1, of ?? 0, ...rows.map(({ count }) => count))
  if (rows.every(({ count }) => count === 0)) return <p className={styles.empty}>Ще немає даних</p>
  return (
    <ul className={styles.bars}>
      {rows.map(({ key, count }) => (
        <li key={key}>
          <i style={{ width: `${Math.min(100, (count / max) * 100)}%` }} />
          <span>{key}</span>
          <b>{of ? `${Math.min(100, Math.round((count / of) * 100))}%` : count}</b>
        </li>
      ))}
    </ul>
  )
}

/** The width of the stream at every step is its share of all openings of the site. */
function Journey({ steps }: { steps: { label: string; count: number }[] }) {
  const all = steps[0].count
  const share = (count: number) => (all ? Math.min(1, count / all) : 0)
  const edge = (i: number, side: 1 | -1) => 50 + side * Math.max(1, share(steps[i].count) * 46)
  const upper = `M0,${edge(0, -1)} L20,${edge(0, -1)} C36,${edge(0, -1)} 34,${edge(1, -1)} 50,${edge(1, -1)} C66,${edge(1, -1)} 64,${edge(2, -1)} 80,${edge(2, -1)} L100,${edge(2, -1)}`
  const lower = `L100,${edge(2, 1)} L80,${edge(2, 1)} C64,${edge(2, 1)} 66,${edge(1, 1)} 50,${edge(1, 1)} C34,${edge(1, 1)} 36,${edge(0, 1)} 20,${edge(0, 1)} L0,${edge(0, 1)} Z`
  return (
    <div className={styles.journey}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="stream" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className={styles.stopLight} />
            <stop offset="0.45" className={styles.stopMiddle} />
            <stop offset="1" className={styles.stopDeep} />
          </linearGradient>
        </defs>
        <path d={`${upper} ${lower}`} fill="url(#stream)" />
        <path d={upper} className={styles.shine} />
      </svg>
      <ol>
        {steps.map(({ label, count }, i) => (
          <li key={label}>
            <b>{count}</b>
            <span>{label}</span>
            {i > 0 && all ? <small>{Math.round(share(count) * 100)}%</small> : null}
          </li>
        ))}
      </ol>
    </div>
  )
}

/** A 24-hour dial: midnight on top, the longer the ray, the more visits. */
function Clock({ hours }: { hours: number[] }) {
  const peak = Math.max(...hours)
  const busiest = hours.indexOf(peak)
  const hour = (h: number) => `${String(h).padStart(2, '0')}:00`
  return (
    <div className={styles.clock}>
      <svg viewBox="-120 -120 240 240" role="img" aria-label="Відвідування за годинами доби">
        <defs>
          <radialGradient id="dial" cx="0.35" cy="0.25" r="0.9">
            <stop offset="0" className={styles.stopMiddle} />
            <stop offset="1" className={styles.stopDeep} />
          </radialGradient>
        </defs>
        <circle r={99} className={styles.face} />
        <circle r={38} fill="url(#dial)" />
        <path d="M-27,-19 A33,33 0 0 1 19,-27" className={styles.shine} />
        {hours.map((count, h) => (
          <g key={h} transform={`rotate(${h * 15 + 7.5})`}>
            <title>{`${hour(h)}–${hour((h + 1) % 24)}: ${count} ${visitsWord(count)}`}</title>
            <rect x={-12} y={-100} width={24} height={58} fill="transparent" />
            <line y1={-46} y2={-50} className={styles.tick} />
            {count ? (
              <line y1={-46} y2={-50 - (count / peak) * 46} className={h === busiest ? styles.busiest : styles.ray} />
            ) : null}
          </g>
        ))}
        {[0, 6, 12, 18].map((h) => (
          <text key={h} x={Math.sin((h * Math.PI) / 12) * 109} y={-Math.cos((h * Math.PI) / 12) * 109}>
            {h}
          </text>
        ))}
        <text className={styles.clockValue}>{peak ? hour(busiest) : '—'}</text>
      </svg>
      <p>
        {peak
          ? `Найчастіше заходять між ${hour(busiest)} і ${hour((busiest + 1) % 24)}: ${peak} ${visitsWord(peak)}.`
          : 'Ще немає даних'}
      </p>
    </div>
  )
}

function SiteCards({
  statistics: { sites, siteDaily },
  href,
}: {
  statistics: SiteStatistics
  href: (site: Site) => string
}) {
  const quiet = sites.filter(({ count }) => count === 0)
  return (
    <section aria-label="Сайти" className={styles.sites}>
      {sites
        .filter(({ count }) => count > 0)
        .map(({ key, count }) => {
          const { line, area } = curve(siteDaily[key as Site], 12)
          return (
            <Link key={key} href={href(key as Site)} prefetch={false} className={styles.site}>
              <span>{SITE_NAMES[key as Site]}</span>
              <b>{count}</b>
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <path d={area} className={styles.area} />
                <path d={line} className={styles.line} />
              </svg>
            </Link>
          )
        })}
      {quiet.length ? <p>Поки без відвідувань: {quiet.map(({ key }) => SITE_NAMES[key as Site]).join(', ')}</p> : null}
    </section>
  )
}

export function StatisticsView({
  statistics,
  days,
  site,
}: {
  statistics: SiteStatistics
  days: number
  site: Site | undefined
}) {
  const { visits, previous, pages, finished, forms, daily, hours, countries, languages, clicks } = statistics
  const { reached, longest, scenarios, openedPages } = statistics
  const href = (to: { site?: Site; days?: number }) =>
    `/panel?days=${to.days ?? days}${to.site ? `&site=${to.site}` : ''}`
  const linkedin = clicks.find(({ key }) => key === 'linkedin')?.count ?? 0
  const chart = curve(
    daily.map(({ count }) => count),
    14
  )
  const change = previous === null ? null : visits - previous
  return (
    <>
      <div className={styles.controls}>
        <SiteSelect
          current={site ?? 'all'}
          title={site ? SITE_NAMES[site] : 'Усі сайти'}
          options={[
            { value: 'all', href: href({}), label: 'Усі сайти' },
            ...SITES.map((name) => ({ value: name, href: href({ site: name }), label: SITE_NAMES[name] })),
          ]}
        />
        <nav aria-label="Період" className={panel.periods}>
          {PERIODS.map((period) => (
            <Link
              key={period}
              href={href({ site, days: period })}
              prefetch={false}
              scroll={false}
              aria-current={period === days ? 'page' : undefined}
            >
              {period} днів
            </Link>
          ))}
        </nav>
      </div>

      <section className={styles.hero}>
        <div className={styles.figure}>
          <b>{visits}</b>
          <div>
            <h2>{visitsWord(visits)}</h2>
            <p>
              {change === null
                ? `за ${days} днів. Порівняння з’явиться, коли накопичаться попередні ${days} днів`
                : change === 0
                  ? `за ${days} днів, стільки ж, як за попередні ${days}`
                  : `за ${days} днів, на ${Math.abs(change)} ${change > 0 ? 'більше' : 'менше'}, ніж за попередні ${days}`}
            </p>
          </div>
        </div>
        <VisitsChart
          key={`${site}-${days}`}
          line={chart.line}
          area={chart.area}
          points={daily.map(({ day, count }, i) => ({
            label: dayLabel(day),
            count,
            text: `${count} ${visitsWord(count)}`,
            y: chart.points[i][1],
          }))}
        />
        <div className={styles.axis}>
          <span>{dayLabel(daily[0].day)}</span>
          <span>{dayLabel(daily[Math.floor(daily.length / 2)].day)}</span>
          <span>{dayLabel(daily[daily.length - 1].day)}</span>
        </div>
      </section>

      {site ? null : <SiteCards statistics={statistics} href={(name) => href({ site: name })} />}

      <Card title="Шлях відвідувача" note="Відсотки від усіх відкриттів сайту, разом із повторними">
        <Journey
          steps={[
            { label: 'Відкрили сайт', count: pages },
            { label: 'Дійшли до кінця', count: finished },
            { label: 'Форма або LinkedIn', count: forms + linkedin },
          ]}
        />
        <p className={styles.note}>
          Форма: {forms}. LinkedIn: {linkedin}.
        </p>
      </Card>

      <div className={styles.grid}>
        <Card title="Коли заходять" note="За варшавським часом">
          <Clock hours={hours} />
        </Card>
        <Card title="Звідки">
          <Bars rows={countries.map(({ key, count }) => ({ key: country(key), count }))} />
        </Card>
        {site === 'gez' ? (
          <>
            <Card title="Докуди дочитують">
              <Bars rows={named(BLOCKS, reached)} of={pages} />
            </Card>
            <Card title="Де затримуються найдовше">
              <Bars rows={named(BLOCKS, longest)} />
            </Card>
            <Card title="Які сценарії дивляться">
              <Bars rows={named(SCENARIOS, scenarios)} />
            </Card>
          </>
        ) : null}
        {site && site !== 'gez' ? (
          <Card title="Які сторінки відкривають">
            <Bars
              rows={openedPages.slice(0, 15).map(({ key, count }) => ({ key: PAGE_NAMES[key] ?? `/${key}`, count }))}
            />
          </Card>
        ) : null}
        <Card title="Куди натискають">
          <Bars rows={clicks.map(({ key, count }) => ({ key: TARGETS[key] ?? 'Інше', count }))} />
        </Card>
        <Card title="Якою мовою читають">
          <Bars rows={languages.map(({ key, count }) => ({ key: LANGUAGES[key], count }))} />
        </Card>
      </div>

      <details className={styles.table}>
        <summary>
          Усі дні таблицею
          <span className={styles.chevron}>
            <ChevronDown size={20} aria-hidden />
          </span>
        </summary>
        <table>
          <thead>
            <tr>
              <th>День</th>
              <th>Відвідування</th>
            </tr>
          </thead>
          <tbody>
            {daily.toReversed().map(({ day, count }) => (
              <tr key={day}>
                <td>{dayLabel(day)}</td>
                <td>{count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <p className={styles.note}>
        Рахуються відвідування, а не люди. Країна визначена за часовим поясом.
        {!site || site === 'ops' ? ' На ops.qdip.ai після входу рахуються лише ті, хто дозволив статистику.' : ''}
      </p>
    </>
  )
}
