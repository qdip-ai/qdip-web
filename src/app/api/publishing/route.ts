import { NextRequest, NextResponse } from 'next/server'
import { ownerAccess } from '@/lib/owner-access'
import { decide, decisionSchema, readQueue } from '@/lib/publishing-queue'
import { QDIP_SESSION_COOKIE } from '@/lib/qdip-oidc'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const reply = (status: number, body: object = {}) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

function refused(request: NextRequest) {
  const access = ownerAccess(request.headers.get('host'), request.cookies.get(QDIP_SESSION_COOKIE)?.value)
  return access === 'allowed' ? null : reply(access === 'signin' ? 401 : 403)
}

/** Used by the owner's panel at gez.qdip.ai/panel, which passes the shared session on. */
export async function GET(request: NextRequest) {
  const no = refused(request)
  if (no) return no
  const queue = await readQueue()
  if (queue.status === 'ready') return reply(200, { posts: queue.posts })
  return reply(queue.status === 'off' ? 503 : 502)
}

export async function POST(request: NextRequest) {
  const no = refused(request)
  if (no) return no
  // A form on another site can send neither this type nor this header.
  if (request.headers.get('content-type') !== 'application/json' || request.headers.get('x-panel') !== '1')
    return reply(415)
  const parsed = decisionSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return reply(422, { reason: 'Перевірте дату й текст.' })
  const { status, ...body } = await decide(parsed.data)
  return reply(status, body)
}
