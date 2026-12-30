import type { Metadata } from 'next'
import { cookies, headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { accountingForRequest, totalsByCurrency, type AccountingEntry } from '@/lib/qdip-accounting'
import { loginUrl, QDIP_SESSION_COOKIE } from '@/lib/qdip-oidc'
import { PLATFORM_ORIGINS } from '@/routing-config'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = {
  title: 'Бухгалтерія',
  robots: { index: false, follow: false, noarchive: true },
}

const sections: { kind: AccountingEntry['kind']; title: string; empty: string }[] = [
  { kind: 'paid', title: 'Оплачені рахунки', empty: 'Немає підтверджених платежів' },
  { kind: 'accrued', title: 'Поточні нарахування', empty: 'Немає даних про поточні нарахування' },
  { kind: 'projected', title: 'Прогноз витрат', empty: 'Немає прогнозу' },
  { kind: 'tariff', title: 'Тарифи підписок', empty: 'Немає даних про тарифи' },
]

function money(amountMinor: number, currency: string) {
  return new Intl.NumberFormat('uk-UA', { style: 'currency', currency }).format(amountMinor / 100)
}

function summary(entries: AccountingEntry[], kind: AccountingEntry['kind']) {
  return totalsByCurrency(entries, kind)
    .map(({ amountMinor, currency }) => money(amountMinor, currency))
    .join(' · ')
}

function EntryBlock({
  entries,
  kind,
  title,
  empty,
}: {
  entries: AccountingEntry[]
  kind: AccountingEntry['kind']
  title: string
  empty: string
}) {
  const rows = entries.filter((entry) => entry.kind === kind)
  return (
    <section>
      <h2>{title}</h2>
      {rows.length === 0 ? (
        <p>{empty}</p>
      ) : (
        <>
          <p>Разом: {summary(rows, kind)}</p>
          {kind === 'tariff' && <p>Довідкові тарифи, не підтверджені платежі</p>}
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>Постачальник</th>
                  <th>Період</th>
                  <th>Продукт</th>
                  <th>Сума</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((entry) => (
                  <tr key={entry.id}>
                    <td>
                      {entry.provider}
                      <div>{entry.label}</div>
                      {entry.note && <small>{entry.note}</small>}
                    </td>
                    <td>{entry.period}</td>
                    <td>{entry.product ?? 'Спільні / не розподілено'}</td>
                    <td>{money(entry.amountMinor, entry.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}

export default async function AccountingPage() {
  const [requestHeaders, cookieStore] = await Promise.all([headers(), cookies()])
  const result = accountingForRequest(requestHeaders.get('host'), cookieStore.get(QDIP_SESSION_COOKIE)?.value)
  if (result.status === 'signin') redirect(loginUrl(PLATFORM_ORIGINS.site + '/accounting'))
  if (result.status === 'denied') notFound()
  if (result.status !== 'ready') {
    return (
      <main id="main-content">
        <h1>Бухгалтерія</h1>
        <p>Дані витрат недоступні</p>
      </main>
    )
  }
  const { products, entries, asOf } = result.ledger
  return (
    <main id="main-content" lang="uk" style={{ display: 'grid', gap: 24, padding: 16 }}>
      <header>
        <h1>Бухгалтерія QDIP</h1>
        <p>Дані станом на {asOf}</p>
      </header>
      {sections.map((section) => (
        <EntryBlock key={section.kind} entries={entries} {...section} />
      ))}
      <section>
        <h2>Продукти</h2>
        <p>Спільні витрати не розподіляються без підтверджених даних</p>
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th>Продукт</th>
                <th>Оплачено</th>
                <th>Поточні нарахування</th>
              </tr>
            </thead>
            <tbody>
              {products.map((product) => {
                const allocated = entries.filter((entry) => entry.product === product)
                return (
                  <tr key={product}>
                    <td>{product}</td>
                    <td>{summary(allocated, 'paid') || 'Немає даних'}</td>
                    <td>{summary(allocated, 'accrued') || 'Немає даних'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  )
}
