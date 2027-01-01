import { observableUseCases, type UseCaseTheme } from '@/use-cases/registry'
import { MODEL_DOCTOR_ENABLED } from './model-doctor-availability'
import { READINESS_RECOVERY_ORIGIN } from './readiness-recovery-link'
import { localizePath, type Locale } from '@/i18n/config'

export type ObservatoryApplicationKind = 'challenge' | 'intake' | 'tool' | 'use-case'
export type ObservatoryApplicationIcon =
  'scale' | 'upload' | 'stethoscope' | 'wrench' | 'heart' | 'network' | 'sparkles'
export type ObservatoryApplication = {
  id: string
  route: string
  kind: ObservatoryApplicationKind
  order: number
  theme: UseCaseTheme
  icon: ObservatoryApplicationIcon
  useCaseId?: string
  externalOrigin?: typeof READINESS_RECOVERY_ORIGIN
}

const SYSTEM_APPLICATIONS: readonly ObservatoryApplication[] = [
  { id: 'decision-challenge', route: '/challenges', kind: 'challenge', order: 10, theme: 'cyan', icon: 'scale' },
  { id: 'model-doctor', route: '/model-doctor', kind: 'tool', order: 25, theme: 'violet', icon: 'stethoscope' },
  {
    // Owner-approved shortcut to the existing operator UI; not a Core publication record.
    id: 'readiness-recovery',
    route: '/readiness-recovery',
    externalOrigin: READINESS_RECOVERY_ORIGIN,
    kind: 'tool',
    order: 28,
    theme: 'amber',
    icon: 'wrench',
  },
]

const USE_CASE_ICONS: Record<string, ObservatoryApplicationIcon> = {
  'resource-allocation': 'heart',
  'supply-network-optimization': 'network',
  'contractor-allocation': 'network',
  'gtm-lab': 'sparkles',
}

export const observableApplications = (visibleUseCaseIds?: readonly string[]): ObservatoryApplication[] =>
  [
    ...SYSTEM_APPLICATIONS.filter(({ id }) => MODEL_DOCTOR_ENABLED || id !== 'model-doctor'),
    ...observableUseCases()
      .filter((item) => visibleUseCaseIds === undefined || visibleUseCaseIds.includes(item.id))
      .map((item) => ({
        id: item.id,
        route: item.route,
        kind: 'use-case' as const,
        order: item.navigation.order + 20,
        theme: item.presentation.theme,
        icon: USE_CASE_ICONS[item.id] ?? 'sparkles',
        useCaseId: item.id,
      })),
  ].sort((a, b) => a.order - b.order)

export const findObservatoryApplicationByRoute = (route: string) =>
  observableApplications().find(
    (item) => !item.externalOrigin && (route === item.route || route.startsWith(`${item.route}/`))
  )

export const observatoryApplicationHref = (application: ObservatoryApplication, locale: Locale) =>
  application.externalOrigin ? `${application.externalOrigin}/${locale}` : localizePath(application.route, locale)
