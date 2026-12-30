import type { Metadata } from 'next'
import Link from 'next/link'
import { cookies, headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { Costs } from '@/features/owner-panel/costs'
import { PanelShell } from '@/features/owner-panel/panel-shell'
import styles from '@/features/owner-panel/panel.module.css'
import { accountingForRequest } from '@/lib/qdip-accounting'
import { ownerAccess } from '@/lib/owner-access'
import { loginUrl, QDIP_SESSION_COOKIE } from '@/lib/qdip-oidc'
import { SITES, siteStatistics, type Count, type Site } from '@/lib/site-statistics'
import { PLATFORM_ORIGINS } from '@/routing-config'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = {
  title: 'Панель',
  robots: { index: false, follow: false, noarchive: true },
}

const PERIODS = [7, 30, 90]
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
const SITE_NAMES: Record<Site, string> = {
  gez: 'gez.qdip.ai',
  qdip: 'qdip.ai',
  studio: 'studio.qdip.ai',
  observatory: 'observatory.qdip.ai',
  future: 'future.qdip.ai',
  ops: 'ops.qdip.ai',
  agro: 'agro.qdip.ai',
  doctor: 'doctor.qdip.ai',
  ro: 'ro.qdip.ai',
  cats: 'cats.qdip.ai',
}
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
  doctor: 'Model Doctor',
  ro: 'Route Optimizer',
  cats: 'Котячий Картель',
  email: 'Пошта',
  phone: 'Телефон',
}
const LANGUAGES: Record<string, string> = { uk: 'Українська', en: 'Англійська', pl: 'Польська' }

const regions = new Intl.DisplayNames('uk', { type: 'region' })
const country = (code: string) => (code === 'unknown' ? 'Невідомо' : (regions.of(code) ?? code))
const dayLabel = (day: string) =>
  new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(day))

function Bars({ rows, of }: { rows: Count[]; of?: number }) {
  const max = Math.max(1, of ?? 0, ...rows.map(({ count }) => count))
  if (rows.every(({ count }) => count === 0)) return <p>Ще немає даних</p>
  return (
    <ul className={styles.bars}>
      {rows.map(({ key, count }) => (
        <li key={key}>
          <div>
            <span>{key}</span>
            <span>
              {count}
              {of ? <small> · {Math.round((count / of) * 100)}%</small> : null}
            </span>
          </div>
          <i style={{ width: `${(count / max) * 100}%` }} />
        </li>
      ))}
    </ul>
  )
}

const named = (names: [string, string][], counts: Record<string, number>): Count[] =>
  names.map(([id, key]) => ({ key, count: counts[id] ?? 0 }))

export default async function PanelPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string | string[]; site?: string | string[]; view?: string | string[] }>
}) {
  const [requestHeaders, cookieStore, query] = await Promise.all([headers(), cookies(), searchParams])
  const session = cookieStore.get(QDIP_SESSION_COOKIE)?.value
  const access = ownerAccess(requestHeaders.get('host'), session)
  if (access === 'signin')
    redirect(loginUrl(PLATFORM_ORIGINS.site + (query.view === 'costs' ? '/panel?view=costs' : '/panel')))
  if (access !== 'allowed' || !session) notFound()

  if (query.view === 'costs') {
    const result = accountingForRequest(requestHeaders.get('host'), session)
    return result.status === 'ready' ? (
      <PanelShell current="costs" title="Витрати QDIP" note={`Дані станом на ${result.ledger.asOf}`}>
        <Costs ledger={result.ledger} />
      </PanelShell>
    ) : (
      <PanelShell current="costs" title="Витрати QDIP" note="Дані витрат недоступні" />
    )
  }

  const days = PERIODS.find((period) => String(period) === query.days) ?? 30
  const site = SITES.find((name) => name === query.site)
  const title = site ? SITE_NAMES[site] : 'Усі сайти'
  const statistics = await siteStatistics(session, days, site)
  if (!statistics)
    return (
      <PanelShell
        current="site"
        title={title}
        note="Статистика зараз недоступна. Це не означає, що відвідувань не було."
      />
    )

  const { visits, pages, finished, forms, sites, openedPages } = statistics
  const { daily, countries, languages, reached, longest, scenarios, clicks } = statistics
  const href = (to: { site?: Site; days?: number }) =>
    `/panel?days=${to.days ?? days}${to.site ? `&site=${to.site}` : ''}`
  const peak = Math.max(1, ...daily.map(({ count }) => count))
  const clicked = (target: string) => clicks.find(({ key }) => key === target)?.count ?? 0
  return (
    <PanelShell
      current="site"
      title={title}
      note={
        'Рахуються відвідування, а не люди. Країна визначена за часовим поясом.' +
        (!site || site === 'ops' ? ' На ops.qdip.ai рахуються лише ті, хто дозволив статистику.' : '')
      }
    >
      <nav aria-label="Сайт" className={styles.periods}>
        {[undefined, ...SITES].map((name) => (
          <Link
            key={name ?? 'all'}
            href={href({ site: name })}
            prefetch={false}
            aria-current={name === site ? 'page' : undefined}
          >
            {name ? SITE_NAMES[name].replace(/\.qdip\.ai$/, '') : 'Усі'}
          </Link>
        ))}
      </nav>
      <nav aria-label="Період" className={styles.periods}>
        {PERIODS.map((period) => (
          <Link
            key={period}
            href={href({ site, days: period })}
            prefetch={false}
            aria-current={period === days ? 'page' : undefined}
          >
            {period} днів
          </Link>
        ))}
      </nav>
      <div className={styles.tiles}>
        {[
          ['Відвідування', visits],
          ['Дійшли до кінця', finished],
          ['Відкрили форму', forms],
          ['Перейшли в LinkedIn', clicked('linkedin')],
        ].map(([label, value]) => (
          <section key={label}>
            <span>{label}</span>
            <b>{value}</b>
          </section>
        ))}
      </div>
      <section>
        <h2>Відвідування за днями</h2>
        <ul className={styles.days} aria-hidden="true">
          {daily.map(({ day, count }) => (
            <li key={day}>
              <span>
                {dayLabel(day)}: {count}
              </span>
              <i style={{ height: `${(count / peak) * 100}%` }} />
            </li>
          ))}
        </ul>
        <div className={styles.axis}>
          <span>{dayLabel(daily[0].day)}</span>
          <span>Найбільше за день: {Math.max(...daily.map(({ count }) => count))}</span>
          <span>{dayLabel(daily[daily.length - 1].day)}</span>
        </div>
        <details>
          <summary>Показати таблицею</summary>
          <table>
            <thead>
              <tr>
                <th>День</th>
                <th>Відвідування</th>
              </tr>
            </thead>
            <tbody>
              {daily
                .filter(({ count }) => count > 0)
                .reverse()
                .map(({ day, count }) => (
                  <tr key={day}>
                    <td>{dayLabel(day)}</td>
                    <td>{count}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </details>
      </section>
      <div className={styles.grid}>
        {site ? null : (
          <section>
            <h2>Відвідування за сайтами</h2>
            <Bars rows={sites.map(({ key, count }) => ({ key: SITE_NAMES[key as Site], count }))} />
          </section>
        )}
        {site === 'gez' ? (
          <>
            <section>
              <h2>Докуди дійшли</h2>
              <Bars rows={named(BLOCKS, reached)} of={pages} />
            </section>
            <section>
              <h2>Де були найдовше</h2>
              <Bars rows={named(BLOCKS, longest)} />
            </section>
            <section>
              <h2>Які сценарії дивилися</h2>
              <Bars rows={named(SCENARIOS, scenarios)} />
            </section>
          </>
        ) : null}
        {site && site !== 'gez' ? (
          <section>
            <h2>Які сторінки відкривали</h2>
            <Bars
              rows={openedPages.slice(0, 15).map(({ key, count }) => ({ key: PAGE_NAMES[key] ?? `/${key}`, count }))}
            />
          </section>
        ) : null}
        <section>
          <h2>Країни</h2>
          <Bars rows={countries.map(({ key, count }) => ({ key: country(key), count }))} />
        </section>
        <section>
          <h2>Куди натискали</h2>
          <Bars rows={clicks.map(({ key, count }) => ({ key: TARGETS[key] ?? 'Інше', count }))} />
        </section>
        <section>
          <h2>Мова</h2>
          <Bars rows={languages.map(({ key, count }) => ({ key: LANGUAGES[key], count }))} />
        </section>
      </div>
    </PanelShell>
  )
}
