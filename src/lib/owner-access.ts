import 'server-only'

import { canAccessAccounting, getQdipSession } from '@/lib/qdip-oidc'
import { isSurfaceHost } from '@/routing-config'

/** One rule for every owner-only page: the canonical site host and the verified qdip_pixel role. */
export function ownerAccess(host: string | null, signedSession: string | undefined): 'signin' | 'denied' | 'allowed' {
  if (!host || /[,\s@/?#]/.test(host) || !isSurfaceHost('site', host)) return 'denied'
  const session = getQdipSession(signedSession)
  if (!session) return 'signin'
  return canAccessAccounting(session) ? 'allowed' : 'denied'
}
