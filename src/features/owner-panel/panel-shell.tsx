import type { ReactNode } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import burgundyStyles from '@/components/marketing/marketing-deep-burgundy.module.css'
import { DesignSystemProvider } from '@/design-system'
import { OwnDevice } from './own-device'
import styles from './panel.module.css'

const TABS = [
  { view: 'site', href: '/panel', label: 'Сайти' },
  { view: 'costs', href: '/panel?view=costs', label: 'Витрати' },
] as const

export function PanelShell({
  current,
  title,
  note,
  children,
}: {
  current: (typeof TABS)[number]['view']
  title?: string
  note?: string
  children?: ReactNode
}) {
  return (
    <DesignSystemProvider theme="burgundy" mode="dark" className={burgundyStyles.theme}>
      <header lang="uk" className="ds-product-header">
        <div className={`ds-product-header-inner ${styles.bar}`}>
          <div className={styles.lockup}>
            <Link href="/uk">
              <Image src="/qdip-panel-logo.webp" alt="" width={27} height={34} priority />
              qdip.ai
            </Link>
            <Link href="/panel" prefetch={false} className={styles.path}>
              /panel
            </Link>
          </div>
          <nav aria-label="Панель" className={styles.tabs}>
            {TABS.map(({ view, href, label }) => (
              <Link key={href} href={href} prefetch={false} aria-current={view === current ? 'page' : undefined}>
                {label}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <main id="main-content" lang="uk" className={styles.shell}>
        {title ? (
          <header>
            <h1>{title}</h1>
            {note ? <p>{note}</p> : null}
          </header>
        ) : null}
        {children}
        <OwnDevice />
      </main>
    </DesignSystemProvider>
  )
}
