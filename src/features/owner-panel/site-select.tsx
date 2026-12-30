'use client'

import { ChevronDown } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import styles from './statistics.module.css'

/** The page title is the drop-down: a native select lies over it, so phones show their own picker. */
export function SiteSelect({
  current,
  title,
  options,
}: {
  current: string
  title: string
  options: { value: string; href: string; label: string }[]
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  return (
    <div className={styles.siteSelect} data-pending={pending || undefined}>
      <h1>{title}</h1>
      <span className={styles.chevron}>
        <ChevronDown size={20} aria-hidden />
      </span>
      <select
        aria-label="Сайт"
        value={current}
        onChange={(event) => {
          const next = options.find(({ value }) => value === event.target.value)
          if (next) startTransition(() => router.push(next.href, { scroll: false }))
        }}
      >
        {options.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </div>
  )
}
