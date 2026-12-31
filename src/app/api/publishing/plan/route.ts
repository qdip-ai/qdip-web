import type { NextRequest } from 'next/server'
import { readPlan, savePlan, saveSchema } from '@/lib/marketing-plan'
import { refused, refusedWrite, reply } from '@/lib/owner-panel-request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** The marketing plan of the owner's panel: gez.qdip.ai/panel/plan. */
export async function GET(request: NextRequest) {
  const no = refused(request)
  if (no) return no
  const { status, ...body } = await readPlan()
  return reply(status, body)
}

export async function POST(request: NextRequest) {
  const no = refusedWrite(request)
  if (no) return no
  const parsed = saveSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return reply(422, { reason: 'План заповнено з помилкою.' })
  const { status, ...body } = await savePlan(parsed.data)
  return reply(status, body)
}
