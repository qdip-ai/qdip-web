import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { PrototypeShell } from '@/components/observatory/prototype-shell'
import { maintenancePlanningCopy, MaintenancePlanningWorkspace } from '@/features/maintenance-planning'
import { maintenanceProvenance, readMaintenancePlans } from '@/features/maintenance-planning/archive'
import { isSupportedLocale, SUPPORTED_LOCALES } from '@/lib/observatory-i18n'

export function generateStaticParams() {
  return SUPPORTED_LOCALES.map((locale) => ({ locale }))
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  if (!isSupportedLocale(locale)) return {}
  const copy = maintenancePlanningCopy(locale)
  return { title: { absolute: `${copy.title} — QDIP Observatory` }, description: copy.subtitle }
}

export default async function MaintenancePlanningPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  if (!isSupportedLocale(locale)) notFound()
  return (
    <PrototypeShell locale={locale} activeRoute="/maintenance-planning" theme="amber">
      <MaintenancePlanningWorkspace locale={locale} plans={readMaintenancePlans()} provenance={maintenanceProvenance} />
    </PrototypeShell>
  )
}
