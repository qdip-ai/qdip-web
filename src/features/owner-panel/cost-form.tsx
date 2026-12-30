'use client'

import { ChevronDown, X } from 'lucide-react'
import { useState, useTransition } from 'react'
import { addCost, removeCost, stopMonthlyCost, type CostResult } from './cost-actions'
import panel from './panel.module.css'
import styles from './statistics.module.css'

export function CostForm({ today, providers, products }: { today: string; providers: string[]; products: string[] }) {
  const [monthly, setMonthly] = useState(false)
  const [date, setDate] = useState(today)
  const [result, setResult] = useState<CostResult | null>(null)
  const [pending, startTransition] = useTransition()
  return (
    <details className={styles.table}>
      <summary>
        Додати витрату
        <span className={styles.chevron}>
          <ChevronDown size={20} aria-hidden />
        </span>
      </summary>
      <form
        className={styles.costForm}
        onSubmit={(event) => {
          event.preventDefault()
          const form = event.currentTarget
          const data = new FormData(form)
          startTransition(async () => {
            const answer = await addCost(data).catch(() => ({ ok: false, message: 'Не збережено. Спробуйте ще раз.' }))
            setResult(answer)
            if (answer.ok) {
              form.reset()
              setMonthly(false)
              setDate(today)
            }
          })
        }}
      >
        <fieldset className={panel.periods}>
          <legend className={styles.hidden}>Як часто</legend>
          {[
            { value: 'once', label: 'Один раз' },
            { value: 'monthly', label: 'Щомісяця' },
          ].map(({ value, label }) => (
            <label key={value}>
              <input
                type="radio"
                name="repeat"
                value={value}
                checked={monthly === (value === 'monthly')}
                onChange={() => setMonthly(value === 'monthly')}
              />
              {label}
            </label>
          ))}
        </fieldset>
        <label className={styles.wide}>
          На що
          <input
            name="provider"
            list="cost-providers"
            required
            maxLength={100}
            autoComplete="off"
            placeholder="Claude"
          />
          <datalist id="cost-providers">
            {providers.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </label>
        <label>
          Сума
          <input name="amount" required inputMode="decimal" autoComplete="off" maxLength={14} placeholder="20" />
        </label>
        <label>
          Валюта
          <select name="currency" defaultValue="USD">
            <option value="USD">USD, $</option>
            <option value="PLN">PLN, zł</option>
            <option value="EUR">EUR, €</option>
          </select>
        </label>
        <label>
          {monthly ? 'Перше списання' : 'Дата'}
          <input
            name="date"
            type="date"
            required
            min="2020-01-01"
            max={monthly ? undefined : today}
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </label>
        <label>
          Продукт
          <select name="product" defaultValue="">
            <option value="">Спільні витрати</option>
            {products.map((product) => (
              <option key={product}>{product}</option>
            ))}
          </select>
        </label>
        <label className={styles.wide}>
          Примітка
          <input name="note" maxLength={300} autoComplete="off" placeholder="Не обов’язково" />
        </label>
        {monthly && date ? (
          <p className={styles.wide}>
            Додаватиметься щомісяця {Number(date.slice(8))} числа.
            {Number(date.slice(8)) > 28 ? ' Якщо такого числа в місяці немає, то в останній день.' : ''}
            {date.slice(0, 7) < today.slice(0, 7) ? ' Минулі місяці додадуться одразу.' : ''}
          </p>
        ) : null}
        <button type="submit" disabled={pending} className={styles.wide}>
          {pending ? 'Зберігаю…' : monthly ? 'Додавати щомісяця' : 'Додати'}
        </button>
        <p role="status" className={styles.wide} data-error={result?.ok === false || undefined}>
          {result?.message}
        </p>
      </form>
    </details>
  )
}

export function RemoveCost({ id, name, monthly }: { id: string; name: string; monthly?: boolean }) {
  const [pending, startTransition] = useTransition()
  const run = () => {
    const question = monthly
      ? `Зупинити щомісячну витрату «${name}»? Уже додані записи залишаться.`
      : `Видалити «${name}»?`
    if (!window.confirm(question)) return
    startTransition(async () => {
      const answer = await (monthly ? stopMonthlyCost(id) : removeCost(id)).catch(() => null)
      if (!answer?.ok) window.alert(answer?.message ?? 'Не вдалося. Спробуйте ще раз.')
    })
  }
  return (
    <button
      type="button"
      className={monthly ? styles.stop : styles.remove}
      disabled={pending}
      onClick={run}
      aria-label={monthly ? `Зупинити: ${name}` : `Видалити: ${name}`}
    >
      {monthly ? 'Зупинити' : <X size={16} aria-hidden />}
    </button>
  )
}
