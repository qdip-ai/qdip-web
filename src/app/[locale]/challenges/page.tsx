import type { Metadata } from 'next'
import { observatoryMetadata } from '../../platform-discovery'
import { notFound } from 'next/navigation'

import { PrototypeShell } from '@/components/observatory/prototype-shell'
import { DecisionChallengeWorkspace } from '@/features/decision-challenge'
import { getDecisionChallengeMetadataI18n } from '@/features/decision-challenge/i18n'
import { isSupportedLocale, type Locale, SUPPORTED_LOCALES } from '@/lib/observatory-i18n'

export function generateStaticParams() {
  return SUPPORTED_LOCALES.map((locale) => ({ locale }))
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  if (!isSupportedLocale(locale)) return {}
  const metadata = getDecisionChallengeMetadataI18n(locale)
  return observatoryMetadata(locale, 'challenges', metadata.title, metadata.description)
}

export default async function DecisionChallengePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  if (!isSupportedLocale(locale)) notFound()
  return (
    <PrototypeShell locale={locale as Locale} activeRoute="/challenges" theme="cyan">
      <DecisionChallengeWorkspace locale={locale as Locale} />
    </PrototypeShell>
  )
}
