import type { ReactNode } from 'react'
import Link from 'next/link'
import { QdipLogo } from '@/components/marketing/qdip-logo'
import burgundyStyles from '@/components/marketing/marketing-deep-burgundy.module.css'
import { DesignSystemProvider } from '@/design-system'
import styles from './panel.module.css'

const TABS = [
  { href: '/panel', label: 'Сайт' },
  { href: '/accounting', label: 'Витрати' },
] as const

export function PanelShell({
  current,
  title,
  note,
  children,
}: {
  current: (typeof TABS)[number]['href']
  title: string
  note?: string
  children?: ReactNode
}) {
  return (
    <DesignSystemProvider theme="burgundy" mode="dark" className={burgundyStyles.theme}>
      <main id="main-content" lang="uk" className={styles.shell}>
        <div className={styles.bar}>
          <Link href="/uk" aria-label="QDIP" className={styles.logo}>
            <QdipLogo inverse />
          </Link>
          <nav aria-label="Панель" className={styles.tabs}>
            {TABS.map(({ href, label }) => (
              <Link key={href} href={href} prefetch={false} aria-current={href === current ? 'page' : undefined}>
                {label}
              </Link>
            ))}
          </nav>
        </div>
        <header>
          <h1>{title}</h1>
          {note ? <p>{note}</p> : null}
        </header>
        {children}
      </main>
    </DesignSystemProvider>
  )
}
