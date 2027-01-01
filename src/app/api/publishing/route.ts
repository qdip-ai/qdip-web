import { type NextRequest, NextResponse } from 'next/server'
import { readerOf, reply, writerOf } from '@/lib/owner-panel-request'
import { hiddenFrom, isPersonal } from '@/lib/panel-rights'
import { decide, decisionSchema, readQueue, unavailable } from '@/lib/publishing-queue'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Used by the owner's panel at gez.qdip.ai/panel, which passes the shared session on. */
export async function GET(request: NextRequest) {
  const person = readerOf(request)
  if (person instanceof NextResponse) return person
  try {
    const [hidden, queue] = await Promise.all([hiddenFrom(person), readQueue()])
    if (queue.status !== 'ready') return reply(queue.status === 'off' ? 503 : 502)
    const posts = hidden.posts ? queue.posts.filter((post) => !isPersonal(post.id)) : queue.posts
    return reply(200, { posts, owner: person.owner })
  } catch (error) {
    return reply(...unavailable(error))
  }
}

export async function POST(request: NextRequest) {
  const person = writerOf(request)
  if (person instanceof NextResponse) return person
  const parsed = decisionSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return reply(422, { reason: 'Перевірте дату й текст.' })
  try {
    if (isPersonal(parsed.data.id) && (await hiddenFrom(person)).posts)
      return reply(404, { reason: 'Допис у таблиці не знайдено.' })
    const { status, ...body } = await decide(parsed.data, person)
    return reply(status, body)
  } catch (error) {
    return reply(...unavailable(error))
  }
}
