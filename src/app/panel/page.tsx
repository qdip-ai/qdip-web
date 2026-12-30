import type { Metadata } from 'next'
import { cookies, headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { readablePeriod } from '@/features/owner-panel/cost-period'
import { COST_VIEWS, Costs } from '@/features/owner-panel/costs'
import { PanelShell } from '@/features/owner-panel/panel-shell'
import { PERIODS, SITE_NAMES, StatisticsView } from '@/features/owner-panel/statistics-view'
import { readCostRecords, todayInWarsaw } from '@/lib/cost-records'
import { accountingForRequest } from '@/lib/qdip-accounting'
import { ownerAccess } from '@/lib/owner-access'
import { loginUrl, QDIP_SESSION_COOKIE } from '@/lib/qdip-oidc'
import { SITES, siteStatistics } from '@/lib/site-statistics'
import { PLATFORM_ORIGINS } from '@/routing-config'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = {
  title: 'Панель',
  robots: { index: false, follow: false, noarchive: true },
}

export default async function PanelPage({
  searchParams,
}: {
  searchParams: Promise<{
    by?: string | string[]
    days?: string | string[]
    site?: string | string[]
    view?: string | string[]
  }>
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
      <PanelShell current="costs" title="Витрати QDIP" note={`Рахунки станом на ${readablePeriod(result.ledger.asOf)}`}>
        <Costs
          ledger={result.ledger}
          stored={await readCostRecords(session)}
          today={todayInWarsaw()}
          view={COST_VIEWS.find((name) => name === query.by) ?? 'month'}
        />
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

  return (
    <PanelShell current="site">
      <StatisticsView statistics={statistics} days={days} site={site} />
    </PanelShell>
  )
}
