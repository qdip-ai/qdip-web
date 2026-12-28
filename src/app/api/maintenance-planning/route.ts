import { NextResponse, type NextRequest } from 'next/server'
import { isMaintenanceScenario } from '@/features/maintenance-planning'
import {
  allowMaintenanceRequest,
  MaintenancePlanUnavailable,
  readMaintenancePlan,
} from '@/features/maintenance-planning/server'

export const runtime = 'nodejs'

const reply = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'cache-control': 'no-store' } })

/** Public and read-only: the visitor selects one predefined scenario and can send nothing else. */
export async function GET(request: NextRequest) {
  const query = [...request.nextUrl.searchParams]
  const scenario = query[0]?.[1]
  if (query.length !== 1 || query[0][0] !== 'scenario' || !isMaintenanceScenario(scenario))
    return reply({ error: 'unknown_scenario' }, 400)
  const client = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  if (!allowMaintenanceRequest(client)) return reply({ error: 'rate_limited' }, 429)
  try {
    return reply(await readMaintenancePlan(scenario))
  } catch (error) {
    console.error('maintenance_planning', {
      scenario,
      category: error instanceof MaintenancePlanUnavailable ? error.category : 'unknown',
    })
    return reply({ error: 'unavailable' }, 503)
  }
}
