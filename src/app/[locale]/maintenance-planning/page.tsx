import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { isSupportedLocale, SUPPORTED_LOCALES } from '@/lib/observatory-i18n'
import { readinessRecoveryHref } from '@/observatory/readiness-recovery-link'

export const metadata: Metadata = { robots: { index: false, follow: true } }

export function generateStaticParams() {
  return SUPPORTED_LOCALES.map((locale) => ({ locale }))
}

export default async function MaintenancePlanningPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  if (!isSupportedLocale(locale)) notFound()
  redirect(readinessRecoveryHref(locale))
}
