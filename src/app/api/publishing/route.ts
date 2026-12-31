import type { NextRequest } from 'next/server'
import { refused, refusedWrite, reply } from '@/lib/owner-panel-request'
import { decide, decisionSchema, readQueue } from '@/lib/publishing-queue'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Used by the owner's panel at gez.qdip.ai/panel, which passes the shared session on. */
export async function GET(request: NextRequest) {
  const no = refused(request)
  if (no) return no
  const queue = await readQueue()
  if (queue.status === 'ready') return reply(200, { posts: queue.posts })
  return reply(queue.status === 'off' ? 503 : 502)
}

export async function POST(request: NextRequest) {
  const no = refusedWrite(request)
  if (no) return no
  const parsed = decisionSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return reply(422, { reason: 'Перевірте дату й текст.' })
  const { status, ...body } = await decide(parsed.data)
  return reply(status, body)
}
