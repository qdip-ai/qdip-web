import Link from 'next/link'

import { DesignSystemProvider } from '@/design-system'
import { QdipLogo } from '@/components/marketing/qdip-logo'
import marketingStyles from '@/components/marketing/qdip-site.module.css'
import burgundyStyles from '@/components/marketing/marketing-deep-burgundy.module.css'
import styles from './not-found.module.css'

export default function NotFound() {
  return (
    <DesignSystemProvider theme="burgundy" mode="dark" className={`${styles.page} ${burgundyStyles.theme}`}>
      <header className={styles.header}>
        <Link href="/" prefetch={false} aria-label="QDIP home">
          <QdipLogo />
        </Link>
      </header>
      <main className={styles.content} id="main-content" lang="en" tabIndex={-1}>
        <p className={styles.status}>404</p>
        <div className={styles.copy}>
          <h1 className="ds-display">Page not found</h1>
          <p>The requested page is unavailable or may have moved.</p>
          <Link className={marketingStyles.primaryButtonLarge} href="/" prefetch={false}>
            Back to home
          </Link>
        </div>
      </main>
    </DesignSystemProvider>
  )
}
