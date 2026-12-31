import 'server-only'

import { type NextRequest, NextResponse } from 'next/server'
import { ownerAccess } from '@/lib/owner-access'
import { QDIP_SESSION_COOKIE } from '@/lib/qdip-oidc'

/** Shared by the addresses that the owner's panel at gez.qdip.ai/panel uses. It passes the shared session on. */
const PANEL_ORIGIN = 'https://gez.qdip.ai'

export const reply = (status: number, body: object = {}) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

export function refused(request: NextRequest) {
  const access = ownerAccess(request.headers.get('host'), request.cookies.get(QDIP_SESSION_COOKIE)?.value)
  return access === 'allowed' ? null : reply(access === 'signin' ? 401 : 403)
}

/** Only the panel itself may write, not a page on another address that shares the session cookie. */
export function refusedWrite(request: NextRequest) {
  const no = refused(request)
  if (no) return no
  if (request.headers.get('origin') !== PANEL_ORIGIN) return reply(403)
  if (request.headers.get('content-type') !== 'application/json' || request.headers.get('x-panel') !== '1')
    return reply(415)
  return null
}
