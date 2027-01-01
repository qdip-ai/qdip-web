import 'server-only'

import { canAccessAccounting, canEditPublications, getQdipSession } from '@/lib/qdip-oidc'
import { isSurfaceHost } from '@/routing-config'

/** One rule for every owner-only page: the canonical site host and the verified qdip_pixel role. */
export function ownerAccess(host: string | null, signedSession: string | undefined): 'signin' | 'denied' | 'allowed' {
  if (!host || /[,\s@/?#]/.test(host) || !isSurfaceHost('site', host)) return 'denied'
  const session = getQdipSession(signedSession)
  if (!session) return 'signin'
  return canAccessAccounting(session) ? 'allowed' : 'denied'
}

/** Who works in the panel at gez.qdip.ai/panel: the owner, or a person who prepares posts and has the qdip_smm role. */
export type PanelPerson = { owner: boolean; name: string }

export function panelAccess(host: string | null, signedSession: string | undefined): 'signin' | 'denied' | PanelPerson {
  const access = ownerAccess(host, signedSession)
  if (access === 'allowed') return { owner: true, name: '' }
  const session = access === 'denied' && isSurfaceHost('site', host ?? '') ? getQdipSession(signedSession) : null
  if (session && canEditPublications(session)) return { owner: false, name: session.displayName ?? '' }
  return access
}
