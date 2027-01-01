import { type NextRequest, NextResponse } from 'next/server'
import { readerOf, reply, writerOf } from '@/lib/owner-panel-request'
import { readRights, rightsSchema, saveRights } from '@/lib/panel-rights'
import { unavailable } from '@/lib/publishing-queue'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** What the manager (qdip_smm) sees in the panel. Only the owner reads and changes it: gez.qdip.ai/panel/settings. */
export async function GET(request: NextRequest) {
  const person = readerOf(request)
  if (person instanceof NextResponse) return person
  if (!person.owner) return reply(403)
  try {
    return reply(200, { rights: await readRights() })
  } catch (error) {
    return reply(...unavailable(error))
  }
}

export async function POST(request: NextRequest) {
  const person = writerOf(request)
  if (person instanceof NextResponse) return person
  if (!person.owner) return reply(403)
  const parsed = rightsSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return reply(422, { reason: 'Налаштування заповнено з помилкою.' })
  try {
    return reply(200, { rights: await saveRights(parsed.data) })
  } catch (error) {
    return reply(...unavailable(error))
  }
}
