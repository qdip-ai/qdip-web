import { type NextRequest, NextResponse } from 'next/server'
import { readPlan, savePlan, saveSchema } from '@/lib/marketing-plan'
import { readerOf, reply, writerOf } from '@/lib/owner-panel-request'
import { hiddenFrom } from '@/lib/panel-rights'
import { unavailable } from '@/lib/publishing-queue'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** The marketing plan of the owner's panel: gez.qdip.ai/panel/plan. */
export async function GET(request: NextRequest) {
  const person = readerOf(request)
  if (person instanceof NextResponse) return person
  try {
    const hidden = (await hiddenFrom(person)).directions
    const { status, ...body } = await readPlan(hidden)
    return reply(status, { ...body, owner: person.owner, hidden })
  } catch (error) {
    return reply(...unavailable(error))
  }
}

export async function POST(request: NextRequest) {
  const person = writerOf(request)
  if (person instanceof NextResponse) return person
  const parsed = saveSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return reply(422, { reason: 'План заповнено з помилкою.' })
  // Only the owner starts a new plan.
  if (!person.owner && parsed.data.revision === null) return reply(403)
  try {
    const hidden = (await hiddenFrom(person)).directions
    const { status, ...body } = await savePlan(parsed.data, hidden)
    return reply(status, { ...body, owner: person.owner, hidden })
  } catch (error) {
    return reply(...unavailable(error))
  }
}
