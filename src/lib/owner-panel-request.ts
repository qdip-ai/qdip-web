import 'server-only'

import { type NextRequest, NextResponse } from 'next/server'
import { type PanelPerson, panelAccess } from '@/lib/owner-access'
import { QDIP_SESSION_COOKIE } from '@/lib/qdip-oidc'

/** Shared by the addresses that the owner's panel at gez.qdip.ai/panel uses. It passes the shared session on. */
const PANEL_ORIGIN = 'https://gez.qdip.ai'

export const reply = (status: number, body: object = {}) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

export function readerOf(request: NextRequest): PanelPerson | NextResponse {
  const access = panelAccess(request.headers.get('host'), request.cookies.get(QDIP_SESSION_COOKIE)?.value)
  return typeof access === 'object' ? access : reply(access === 'signin' ? 401 : 403)
}

/** Only the panel itself may write, not a page on another address that shares the session cookie. */
export function writerOf(request: NextRequest): PanelPerson | NextResponse {
  const person = readerOf(request)
  if (person instanceof NextResponse) return person
  if (request.headers.get('origin') !== PANEL_ORIGIN) return reply(403)
  if (request.headers.get('content-type') !== 'application/json' || request.headers.get('x-panel') !== '1')
    return reply(415)
  return person
}
