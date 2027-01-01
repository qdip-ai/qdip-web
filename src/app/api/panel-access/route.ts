import { type NextRequest, NextResponse } from 'next/server'
import { readerOf } from '@/lib/owner-panel-request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Asked by gez.qdip.ai before it opens the pages under /panel. Costs and statistics ask /api/owner-access instead. */
export function GET(request: NextRequest) {
  const person = readerOf(request)
  if (person instanceof NextResponse) return person
  return new NextResponse(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })
}
