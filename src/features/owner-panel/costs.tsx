import { totalsByCurrency, type AccountingEntry, type AccountingLedger } from '@/lib/qdip-accounting'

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

export function Costs({ ledger: { products, entries } }: { ledger: AccountingLedger }) {
  return (
    <>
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
    </>
  )
}
