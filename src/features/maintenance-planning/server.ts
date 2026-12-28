import 'server-only'

import { z } from 'zod'
import {
  comparisonSchema,
  executionSchema,
  type ApiPlan,
  type MaintenancePlanView,
  type MaintenanceRule,
  type MaintenanceScenarioId,
  type MaintenanceView,
} from './contracts'
import scenarios from './scenarios.json'

type ScenarioPayload = (typeof scenarios)['base']['payload']

/** The API is unreachable, not configured, or returned something other than the predefined scenario. */
export class MaintenancePlanUnavailable extends Error {
  constructor(readonly category: string) {
    super(category)
    this.name = 'MaintenancePlanUnavailable'
  }
}

function connection() {
  const base = process.env.RR_DEMO_API_BASE_URL?.trim().replace(/\/+$/, '')
  const key = process.env.RR_DEMO_API_KEY?.trim()
  if (!base || !key) throw new MaintenancePlanUnavailable('not_configured')
  if (!base.startsWith('https://')) throw new MaintenancePlanUnavailable('https_required')
  return { base, key }
}

async function read<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  const { base, key } = connection()
  let response: Response
  try {
    response = await fetch(`${base}/api/v1/readiness-recovery${path}`, {
      headers: { 'x-api-key': key, accept: 'application/json' },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(12_000),
    })
  } catch {
    throw new MaintenancePlanUnavailable('network')
  }
  if (!response.ok) throw new MaintenancePlanUnavailable(`http_${response.status}`)
  const parsed = schema.safeParse(await response.json().catch(() => null))
  if (!parsed.success) throw new MaintenancePlanUnavailable('unexpected_response')
  return parsed.data
}

/** The API adds default fields, so every predefined field must be present and equal, extras are allowed. */
function contains(actual: unknown, expected: unknown): boolean {
  if (Array.isArray(expected))
    return (
      Array.isArray(actual) &&
      actual.length === expected.length &&
      expected.every((item, index) => contains(actual[index], item))
    )
  if (expected && typeof expected === 'object')
    return (
      !!actual &&
      typeof actual === 'object' &&
      Object.entries(expected).every(([key, value]) => contains((actual as Record<string, unknown>)[key], value))
    )
  return actual === expected
}

const partsNeeded = (job: ScenarioPayload['jobs'][number]) =>
  (job.parts ?? []).reduce((total, part) => total + part.quantity, 0)

/** Costs and assignments are copied from the API; only the reason is derived, from the same stock data. */
function planView(plan: ApiPlan, payload: ScenarioPayload): MaintenancePlanView {
  const jobs = new Map(payload.jobs.map((job) => [job.id, job]))
  const technicians = new Set(payload.technicians.map((technician) => technician.id))
  const placed = plan.scheduled_jobs.map((item) => item.job_id)
  const all = [...placed, ...plan.unscheduled_job_ids]
  if (
    all.length !== jobs.size ||
    new Set(all).size !== jobs.size ||
    !all.every((id) => jobs.has(id)) ||
    !plan.scheduled_jobs.every((item) => technicians.has(item.technician_id))
  )
    throw new MaintenancePlanUnavailable('unexpected_plan')
  const used = placed.reduce((total, id) => total + partsNeeded(jobs.get(id)!), 0)
  const stock = payload.inventory[0].quantity
  return {
    downtimeCost: plan.expected_downtime_cost,
    assignments: plan.scheduled_jobs.map((item) => ({
      jobId: item.job_id,
      technicianId: item.technician_id,
      startSlot: item.start_slot,
      finishSlot: item.finish_slot,
    })),
    unscheduled: plan.unscheduled_job_ids.map((jobId) => {
      const needed = partsNeeded(jobs.get(jobId)!)
      return { jobId, reason: needed > 0 && used + needed > stock ? 'part_used' : 'not_selected' }
    }),
  }
}

export async function readMaintenancePlan(scenario: MaintenanceScenarioId): Promise<MaintenanceView> {
  const { execution_id: id, payload } = scenarios[scenario] as { execution_id: string; payload: ScenarioPayload }
  const [execution, comparison] = await Promise.all([
    read(`/executions/${id}`, executionSchema),
    read(`/executions/${id}/downtime-comparison`, comparisonSchema),
  ])
  const { workflow, runtime } = execution.result
  if (
    workflow.execution_id !== id ||
    comparison.execution_id !== id ||
    workflow.ingestion.source.source_system !== 'synthetic' ||
    !contains(workflow.ingestion.payload, payload)
  )
    throw new MaintenancePlanUnavailable('scenario_mismatch')
  const outcome = runtime.operator_outcome
  if (outcome.kind !== 'OPTIMAL_DECISION' || !outcome.authoritative || !outcome.actionable)
    throw new MaintenancePlanUnavailable('not_optimal')
  return {
    scenario,
    jobs: payload.jobs.map((job) => ({
      id: job.id,
      durationSlots: job.duration_slots,
      deadlineSlot: job.deadline_slot,
      downtimeCostPerSlot: job.downtime_cost_per_slot,
      skills: job.required_skills,
      needsScarcePart: partsNeeded(job) > 0,
    })),
    technicians: payload.technicians.map((technician) => ({
      id: technician.id,
      skills: technician.skills,
      firstSlot: technician.available_slots[0],
    })),
    scarcePartQuantity: payload.inventory[0].quantity,
    rule: comparison.best_rule,
    current: planView(comparison.rules[comparison.best_rule], payload),
    optimized: planView(comparison.optimized, payload),
    ruleCosts: Object.entries(comparison.rules).map(([rule, plan]) => ({
      rule: rule as MaintenanceRule,
      downtimeCost: plan.expected_downtime_cost,
    })),
  }
}

const WINDOW_MS = 60_000
const WINDOW_LIMIT = 20
const MAX_CLIENTS = 5_000
const windows = new Map<string, { count: number; reset: number }>()

/** Per server instance: bounds one client's requests to the API, and the memory used to count them. */
export function allowMaintenanceRequest(client: string, now = Date.now()): boolean {
  const current = windows.get(client)
  if (current && current.reset > now) {
    if (current.count >= WINDOW_LIMIT) return false
    current.count++
    return true
  }
  if (windows.size >= MAX_CLIENTS) {
    for (const [key, entry] of windows) if (entry.reset <= now) windows.delete(key)
    if (windows.size >= MAX_CLIENTS) return false
  }
  windows.set(client, { count: 1, reset: now + WINDOW_MS })
  return true
}
