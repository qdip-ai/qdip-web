import { NextRequest, NextResponse } from 'next/server'
import { ownerAccess } from '@/lib/owner-access'
import { QDIP_SESSION_COOKIE } from '@/lib/qdip-oidc'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Asked by gez.qdip.ai before it hands out visit statistics: is this session the owner's? */
export function GET(request: NextRequest) {
  const access = ownerAccess(request.headers.get('host'), request.cookies.get(QDIP_SESSION_COOKIE)?.value)
  const status = { allowed: 204, signin: 401, denied: 403 }[access]
  return new NextResponse(null, { status, headers: { 'Cache-Control': 'no-store' } })
}
