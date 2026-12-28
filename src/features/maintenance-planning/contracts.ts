import { z } from 'zod'

export const MAINTENANCE_SCENARIOS = ['base', 'second-bearing', 'electrician-late'] as const
export type MaintenanceScenarioId = (typeof MAINTENANCE_SCENARIOS)[number]

export const isMaintenanceScenario = (value: unknown): value is MaintenanceScenarioId =>
  MAINTENANCE_SCENARIOS.some((id) => id === value)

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

export const comparisonSchema = z.object({
  execution_id: z.string(),
  schema_version: z.literal('readiness-recovery.downtime-comparison.v1'),
  optimized: planSchema,
  rules: z.record(ruleSchema, planSchema),
  best_rule: ruleSchema,
})

export const executionSchema = z.object({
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

export type UnscheduledReason = 'part_used' | 'not_selected'
const viewPlanSchema = z.object({
  downtimeCost: costSchema,
  assignments: z
    .object({ jobId: z.string(), technicianId: z.string(), startSlot: z.number(), finishSlot: z.number() })
    .array(),
  unscheduled: z.object({ jobId: z.string(), reason: z.enum(['part_used', 'not_selected']) }).array(),
})
export type MaintenancePlanView = z.infer<typeof viewPlanSchema>

/** The only shape the public endpoint returns. */
export const maintenanceViewSchema = z.object({
  scenario: z.enum(MAINTENANCE_SCENARIOS),
  jobs: z
    .object({
      id: z.string(),
      durationSlots: z.number(),
      deadlineSlot: z.number(),
      downtimeCostPerSlot: z.number(),
      skills: z.string().array(),
      needsScarcePart: z.boolean(),
    })
    .array(),
  technicians: z.object({ id: z.string(), skills: z.string().array(), firstSlot: z.number() }).array(),
  scarcePartQuantity: z.number(),
  rule: ruleSchema,
  current: viewPlanSchema,
  optimized: viewPlanSchema,
  ruleCosts: z.object({ rule: ruleSchema, downtimeCost: costSchema }).array(),
})
export type MaintenanceView = z.infer<typeof maintenanceViewSchema>
