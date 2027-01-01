import 'server-only'

import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import {
  MAINTENANCE_SCENARIOS,
  responseSchema,
  type ApiPlan,
  type MaintenancePlanView,
  type MaintenanceRule,
  type MaintenanceScenarioId,
  type MaintenanceView,
} from './contracts'
import recorded from './archive.json'
import scenarios from './scenarios.json'

type ScenarioPayload = (typeof scenarios)['base']['payload']
type ScenarioSource = (typeof scenarios)['base']['source']

type Archive = { sha256: Record<string, string>; responses: Record<string, unknown> }

/** The archive is not the recorded, optimal result of the predefined scenario. Thrown at build time, so it never ships. */
export class MaintenanceArchiveInvalid extends Error {
  constructor(readonly category: string) {
    super(`maintenance planning archive: ${category}`)
    this.name = 'MaintenanceArchiveInvalid'
  }
}

/** The stored input must be the predefined one plus exactly these API defaults; any other field or value is refused. */
function withApiDefaults(payload: ScenarioPayload) {
  return {
    donors: [],
    operator_directives: { excluded_job_ids: [], required_job_ids: [] },
    risk_aversion_multiplier: 1,
    ...payload,
    jobs: payload.jobs.map((job) => ({
      dependencies: [],
      parts: [],
      workshop_units: 1,
      execution_cost_units: 0,
      failure_penalty_units: 0,
      success_probability_bps: 10_000,
      ...job,
    })),
  }
}

/** The API writes the same moment as `Z` where the scenario file has `+00:00`. */
const sameSource = (actual: ScenarioSource, expected: ScenarioSource) =>
  isDeepStrictEqual(
    { ...actual, captured_at: Date.parse(actual.captured_at) },
    { ...expected, captured_at: Date.parse(expected.captured_at) }
  )

const partsNeeded = (job: ScenarioPayload['jobs'][number]) =>
  (job.parts ?? []).reduce((total, part) => total + part.quantity, 0)

/** Costs and assignments are copied from the recorded response; only the reason is derived, from the same stock data. */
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
    throw new MaintenanceArchiveInvalid('unexpected_plan')
  // Every repair here succeeds with certainty, so it costs downtime until its finish, or until the end if left out.
  const cost =
    plan.scheduled_jobs.reduce(
      (sum, item) => sum + jobs.get(item.job_id)!.downtime_cost_per_slot * item.finish_slot,
      0
    ) +
    plan.unscheduled_job_ids.reduce((sum, id) => sum + jobs.get(id)!.downtime_cost_per_slot * payload.horizon_slots, 0)
  if (String(cost) !== plan.expected_downtime_cost) throw new MaintenanceArchiveInvalid('cost_mismatch')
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

function readPlan(scenario: MaintenanceScenarioId, archive: Archive): MaintenanceView {
  const {
    execution_id: id,
    payload,
    source,
  } = scenarios[scenario] as {
    execution_id: string
    payload: ScenarioPayload
    source: ScenarioSource
  }
  const response = archive.responses[scenario]
  const digest = createHash('sha256')
    .update(JSON.stringify(response) ?? '')
    .digest('hex')
  if (digest !== archive.sha256[scenario]) throw new MaintenanceArchiveInvalid('checksum')
  const parsed = responseSchema.safeParse(response)
  if (!parsed.success) throw new MaintenanceArchiveInvalid('unexpected_response')
  const { execution, comparison } = parsed.data
  const { workflow, runtime } = execution.result
  if (
    workflow.execution_id !== id ||
    comparison.execution_id !== id ||
    !sameSource(workflow.ingestion.source, source) ||
    !isDeepStrictEqual(workflow.ingestion.payload, withApiDefaults(payload))
  )
    throw new MaintenanceArchiveInvalid('scenario_mismatch')
  const outcome = runtime.operator_outcome
  if (outcome.kind !== 'OPTIMAL_DECISION' || !outcome.authoritative || !outcome.actionable)
    throw new MaintenanceArchiveInvalid('not_optimal')
  const best = BigInt(comparison.rules[comparison.best_rule].expected_downtime_cost)
  if (
    Object.values(comparison.rules).some((plan) => BigInt(plan.expected_downtime_cost) < best) ||
    BigInt(comparison.optimized.expected_downtime_cost) > best
  )
    throw new MaintenanceArchiveInvalid('comparison_mismatch')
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

/** The three recorded examples. No network, no credentials: the page is built from files in this folder. */
export const readMaintenancePlans = (archive: Archive = recorded): MaintenanceView[] =>
  MAINTENANCE_SCENARIOS.map((scenario) => readPlan(scenario, archive))

export const maintenanceProvenance = {
  capturedOn: recorded.captured_on,
  coreRevision: recorded.core_revision.slice(0, 7),
  rrRevision: recorded.rr_revision.slice(0, 7),
}
export type MaintenanceProvenance = typeof maintenanceProvenance
