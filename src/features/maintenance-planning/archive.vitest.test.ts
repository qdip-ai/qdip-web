// @vitest-environment node
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import recorded from './archive.json'
import { maintenanceProvenance, readMaintenancePlans } from './archive'

type Recorded = typeof recorded
type Response = Recorded['responses']['base']

/** Changes one recorded response and signs it again, so the checks behind the checksum are the ones tested. */
function changed(change: (data: Response) => unknown) {
  const archive = structuredClone(recorded)
  change(archive.responses.base)
  archive.sha256.base = createHash('sha256').update(JSON.stringify(archive.responses.base)).digest('hex')
  return archive
}
/** Changes the stored input in ways the recorded type does not allow. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const input = (change: (payload: any) => unknown) => (data: Response) =>
  change(data.execution.result.workflow.ingestion.payload)

describe('maintenance planning archive', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('holds exactly the three examples with their recorded costs, without a network call', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const plans = readMaintenancePlans()
    expect(
      plans.map((view) => [view.scenario, view.rule, view.current.downtimeCost, view.optimized.downtimeCost])
    ).toEqual([
      ['base', 'highest_downtime_cost_per_work_slot_first', '1500', '1340'],
      ['second-bearing', 'highest_downtime_cost_per_work_slot_first', '1080', '1080'],
      ['electrician-late', 'highest_downtime_cost_per_work_slot_first', '1960', '1660'],
    ])
    expect(Object.keys(recorded.responses)).toEqual(plans.map((view) => view.scenario))
    expect(plans[0].optimized.unscheduled).toEqual([
      { jobId: 'conveyor', reason: 'part_used' },
      { jobId: 'lighting', reason: 'part_used' },
    ])
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('names exact revisions and uses no address, key or environment variable', () => {
    expect(recorded.core_revision).toMatch(/^[0-9a-f]{40}$/)
    expect(recorded.rr_revision).toMatch(/^[0-9a-f]{40}$/)
    expect(maintenanceProvenance).toEqual({ capturedOn: '2026-12-28', coreRevision: '6f47771', rrRevision: '895214f' })
    for (const file of readdirSync(__dirname).filter((name) => !name.includes('.test.')))
      expect(readFileSync(`${__dirname}/${file}`, 'utf8'), file).not.toMatch(
        /process\.env|fetch\(|https?:\/\/|api[-_]key|organization_id|actor/i
      )
  })

  it('refuses a response that does not match its checksum', () => {
    const archive = structuredClone(recorded)
    archive.responses.base.comparison.optimized.expected_downtime_cost = '1339'
    expect(() => readMaintenancePlans(archive)).toThrow('checksum')
    expect(() => readMaintenancePlans({ ...recorded, responses: {} })).toThrow('checksum')
  })

  it.each<[string, string, (data: Response) => unknown]>([
    ['other input data', 'scenario_mismatch', input((payload) => (payload.jobs[0].downtime_cost_per_slot = 11))],
    ['an operator directive', 'scenario_mismatch', input((p) => (p.operator_directives.excluded_job_ids = ['pump']))],
    ['a donor', 'scenario_mismatch', input((payload) => (payload.donors = [{ id: 'donor' }]))],
    ['a job dependency', 'scenario_mismatch', input((payload) => (payload.jobs[0].dependencies = ['pump']))],
    ['a changed default', 'scenario_mismatch', input((p) => (p.jobs[2].success_probability_bps = 9_000))],
    ['an unknown input field', 'scenario_mismatch', input((payload) => (payload.new_constraint = 1))],
    ['an unknown job field', 'scenario_mismatch', input((payload) => (payload.jobs[0].new_constraint = 1))],
    ['a missing default', 'scenario_mismatch', input((payload) => delete payload.donors)],
    ['another decision', 'scenario_mismatch', input((payload) => (payload.decision_id = 'other'))],
    [
      'non-synthetic data',
      'scenario_mismatch',
      (data) => (data.execution.result.workflow.ingestion.source.source_system = 'cmms'),
    ],
    [
      'another snapshot',
      'scenario_mismatch',
      (data) => (data.execution.result.workflow.ingestion.source.snapshot_id = 'other'),
    ],
    [
      'another capture time',
      'scenario_mismatch',
      (data) => (data.execution.result.workflow.ingestion.source.captured_at = '2026-01-01T00:00:00Z'),
    ],
    [
      'an unknown source field',
      'unexpected_response',
      (data) => Object.assign(data.execution.result.workflow.ingestion.source, { tenant: 'x' }),
    ],
    ['another execution', 'scenario_mismatch', (data) => (data.comparison.execution_id = 'other')],
    ['another schema', 'unexpected_response', (data) => (data.comparison.schema_version = 'v2')],
    [
      'a result that is not optimal',
      'not_optimal',
      (data) => (data.execution.result.runtime.operator_outcome.kind = 'FEASIBLE_DECISION'),
    ],
    [
      'a rule that is not the best',
      'comparison_mismatch',
      (data) => (data.comparison.best_rule = 'earliest_deadline_first'),
    ],
    [
      'an optimized plan worse than the rule',
      'comparison_mismatch',
      (data) => (data.comparison.optimized.expected_downtime_cost = '1501'),
    ],
    [
      'a cost that does not follow from the plan',
      'cost_mismatch',
      (data) => (data.comparison.optimized.expected_downtime_cost = '1341'),
    ],
    ['a missing cost', 'unexpected_response', (data) => (data.comparison.optimized.expected_downtime_cost = '')],
    ['an unknown repair', 'unexpected_plan', (data) => (data.comparison.optimized.unscheduled_job_ids[0] = 'other')],
    [
      'an unknown technician',
      'unexpected_plan',
      (data) => (data.comparison.optimized.scheduled_jobs[0].technician_id = 'other'),
    ],
  ])('refuses %s even with a valid checksum', (_name, category, change) => {
    expect(() => readMaintenancePlans(changed(change))).toThrow(category)
  })
})
