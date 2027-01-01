import type { Locale } from '../i18n/config'

export const READINESS_RECOVERY_ORIGIN = 'https://rr.qdip.ai'
export const readinessRecoveryHref = (locale: Locale) => `${READINESS_RECOVERY_ORIGIN}/${locale}`
