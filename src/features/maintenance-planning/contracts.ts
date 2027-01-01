import { z } from 'zod'

export const MAINTENANCE_SCENARIOS = ['base', 'second-bearing', 'electrician-late'] as const
export type MaintenanceScenarioId = (typeof MAINTENANCE_SCENARIOS)[number]

const RULES = [
  'highest_downtime_cost_first',
  'highest_downtime_cost_per_work_slot_first',
  'earliest_deadline_first',
] as const
const ruleSchema = z.enum(RULES)
export type MaintenanceRule = z.infer<typeof ruleSchema>

const costSchema = z.string().regex(/^\d+$/)
const assignmentSchema = z.object({
  job_id: z.string(),
  technician_id: z.string(),
  start_slot: z.number().int().nonnegative(),
  finish_slot: z.number().int().positive(),
})
const planSchema = z.object({
  expected_downtime_cost: costSchema,
  scheduled_jobs: assignmentSchema.array(),
  unscheduled_job_ids: z.string().array(),
})
export type ApiPlan = z.infer<typeof planSchema>

const comparisonSchema = z.object({
  execution_id: z.string(),
  schema_version: z.literal('readiness-recovery.downtime-comparison.v1'),
  optimized: planSchema,
  rules: z.record(ruleSchema, planSchema),
  best_rule: ruleSchema,
})

const executionSchema = z.object({
  result: z.object({
    workflow: z.object({
      execution_id: z.string(),
      ingestion: z.object({
        source: z.strictObject({
          source_system: z.string(),
          snapshot_id: z.string(),
          source_version: z.string(),
          captured_at: z.string(),
        }),
        payload: z.record(z.string(), z.unknown()),
      }),
    }),
    runtime: z.object({
      operator_outcome: z.object({ kind: z.string(), authoritative: z.boolean(), actionable: z.boolean() }),
    }),
  }),
})

/** One recorded example: both API responses for the same execution. */
export const responseSchema = z.strictObject({ execution: executionSchema, comparison: comparisonSchema })

export type UnscheduledReason = 'part_used' | 'not_selected'
export type MaintenancePlanView = {
  downtimeCost: string
  assignments: { jobId: string; technicianId: string; startSlot: number; finishSlot: number }[]
  unscheduled: { jobId: string; reason: UnscheduledReason }[]
}

/** The only data the page receives. */
export type MaintenanceView = {
  scenario: MaintenanceScenarioId
  jobs: {
    id: string
    durationSlots: number
    deadlineSlot: number
    downtimeCostPerSlot: number
    skills: string[]
    needsScarcePart: boolean
  }[]
  technicians: { id: string; skills: string[]; firstSlot: number }[]
  scarcePartQuantity: number
  rule: MaintenanceRule
  current: MaintenancePlanView
  optimized: MaintenancePlanView
  ruleCosts: { rule: MaintenanceRule; downtimeCost: string }[]
}
