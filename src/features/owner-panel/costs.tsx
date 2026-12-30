import { entriesFrom, nextPayment, type RecordsResult } from '@/lib/cost-records'
import { totalsByCurrency, type AccountingEntry, type AccountingLedger } from '@/lib/qdip-accounting'
import { CostForm, RemoveCost } from './cost-form'
import { readablePeriod } from './cost-period'
import styles from './statistics.module.css'

type Kind = AccountingEntry['kind']
const SECTIONS: { kind: Kind; title: string; missing: string; note?: string }[] = [
  { kind: 'paid', title: 'Оплачені рахунки', missing: 'оплачені рахунки' },
  { kind: 'accrued', title: 'Поточні нарахування', missing: 'поточні нарахування' },
  { kind: 'projected', title: 'Прогноз витрат', missing: 'прогноз витрат' },
  {
    kind: 'tariff',
    title: 'Тарифи підписок',
    missing: 'тарифи підписок',
    note: 'Довідкові ціни, не підтверджені платежі',
  },
]

const money = (amountMinor: number, currency: string) =>
  new Intl.NumberFormat('uk-UA', { style: 'currency', currency, currencyDisplay: 'code' }).format(amountMinor / 100)
const summary = (entries: AccountingEntry[], kind: Kind) =>
  totalsByCurrency(entries, kind)
    .map(({ amountMinor, currency }) => money(amountMinor, currency))
    .join(' · ')
const details = ({ label, product, note }: AccountingEntry) => [label, product ?? 'Спільні витрати', note ?? '']

/** What all records of a provider have in common is written once, above them. */
function Provider({ name, entries, kind }: { name: string; entries: AccountingEntry[]; kind: Kind }) {
  const shared = details(entries[0]).map((text, i) => entries.every((entry) => details(entry)[i] === text))
  const pick = (entry: AccountingEntry, common: boolean) =>
    details(entry)
      .filter((text, i) => text && shared[i] === common)
      .join(' · ')
  const peak = (currency: string) =>
    Math.max(1, ...entries.filter((entry) => entry.currency === currency).map(({ amountMinor }) => amountMinor))
  return (
    <div className={styles.provider}>
      <h3>
        <span>{name}</span>
        {entries.length > 1 ? <span>{summary(entries, kind)}</span> : null}
      </h3>
      <p className={styles.note}>{pick(entries[0], true)}</p>
      <ul className={styles.bars}>
        {entries.map((entry) => (
          <li key={entry.id}>
            <i style={{ width: `${(entry.amountMinor / peak(entry.currency)) * 100}%` }} />
            <span>
              {readablePeriod(entry.period)}
              {pick(entry, false) ? <small>{pick(entry, false)}</small> : null}
            </span>
            <b>{money(entry.amountMinor, entry.currency)}</b>
            {/^(own|auto):/.test(entry.id) ? (
              <RemoveCost id={entry.id} name={`${name}, ${readablePeriod(entry.period)}`} />
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function Costs({
  ledger: { products, entries: invoices },
  stored,
  today,
}: {
  ledger: AccountingLedger
  stored: RecordsResult
  today: string
}) {
  const entries = stored.status === 'ready' ? [...invoices, ...entriesFrom(stored.records, today)] : invoices
  const monthly = stored.status === 'ready' ? stored.records.monthly.filter(({ until }) => !until) : []
  const paid = totalsByCurrency(entries, 'paid')
  const filled = SECTIONS.filter(({ kind }) => entries.some((entry) => entry.kind === kind))
  const missing = SECTIONS.filter((section) => !filled.includes(section)).map((section) => section.missing)
  const allocated = products
    .map((product) => {
      const own = entries.filter((entry) => entry.product === product)
      return { product, paid: summary(own, 'paid'), accrued: summary(own, 'accrued') }
    })
    .filter((row) => row.paid || row.accrued)
  const unallocated = products.filter((product) => !allocated.some((row) => row.product === product))
  return (
    <>
      <section className={styles.hero}>
        <div className={styles.paid}>
          <h2>{paid.length ? 'Оплачено' : 'Підтверджених платежів немає'}</h2>
          {paid.map(({ currency, amountMinor }) => (
            <b key={currency}>
              {new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 2 }).format(amountMinor / 100)}
              <small>{currency}</small>
            </b>
          ))}
        </div>
      </section>

      {stored.status === 'ready' ? (
        <CostForm
          key={today}
          today={today}
          products={products}
          providers={[...new Set(entries.map(({ provider }) => provider))]}
        />
      ) : (
        <p role="alert">
          {stored.status === 'broken'
            ? 'Файл доданих витрат не читається. Нижче лише рахунки, додані витрати не враховано.'
            : 'Додавати витрати поки не можна: сховище не підключено.'}
        </p>
      )}

      {monthly.length ? (
        <section>
          <h2>Щомісяця, автоматично</h2>
          <ul className={styles.monthly}>
            {monthly.map((cost) => (
              <li key={cost.id}>
                <span>
                  <b>{cost.provider}</b>
                  <small>
                    {Number(cost.from.slice(8))} числа, наступне {readablePeriod(nextPayment(cost, today))}
                  </small>
                </span>
                <b>{money(cost.amountMinor, cost.currency)}</b>
                <RemoveCost id={cost.id} name={cost.provider} monthly />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {filled.map(({ kind, title, note }) => {
        const rows = entries.filter((entry) => entry.kind === kind)
        const providers = [...new Set(rows.map(({ provider }) => provider))]
        return (
          <section key={kind}>
            <h2>{title}</h2>
            {kind === 'paid' ? null : <p>Разом: {summary(rows, kind)}</p>}
            {note ? <p className={styles.note}>{note}</p> : null}
            {providers.map((name) => (
              <Provider key={name} name={name} kind={kind} entries={rows.filter(({ provider }) => provider === name)} />
            ))}
          </section>
        )
      })}

      <section>
        <h2>Витрати за продуктами</h2>
        {allocated.length ? (
          <dl className={styles.products}>
            {allocated.map((row) => (
              <div key={row.product}>
                <dt>{row.product}</dt>
                {row.paid ? <dd>Оплачено: {row.paid}</dd> : null}
                {row.accrued ? <dd>Нараховано: {row.accrued}</dd> : null}
              </div>
            ))}
          </dl>
        ) : (
          <p>Усі витрати поки спільні: за продуктами їх не розподілено.</p>
        )}
        {allocated.length && unallocated.length ? (
          <p className={styles.note}>Без окремих витрат: {unallocated.join(', ')}</p>
        ) : null}
      </section>

      {missing.length ? <p className={styles.note}>Немає даних: {missing.join(', ')}.</p> : null}
    </>
  )
}
