// @vitest-environment node
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import fixture from '@/features/maintenance-planning/api-responses.fixture.json'
import scenarios from '@/features/maintenance-planning/scenarios.json'
import { MAINTENANCE_SCENARIOS } from '@/features/maintenance-planning/contracts'
import { allowMaintenanceRequest } from '@/features/maintenance-planning/server'
import { GET } from './route'

type Fixture = (typeof fixture)['base']
const KEY = 'server-only-demo-key'
let client = 0

const call = (query: string, ip = `10.0.0.${client++}`) =>
  GET(
    new NextRequest(`https://observatory.example/api/maintenance-planning${query}`, {
      headers: { 'x-forwarded-for': ip },
    })
  )

function serve(change?: (data: Fixture) => void) {
  const spy = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(async (input) => {
    const scenario = MAINTENANCE_SCENARIOS.find((id) => input.includes(scenarios[id].execution_id))!
    const data = structuredClone(fixture[scenario]) as Fixture
    change?.(data)
    return Response.json(input.endsWith('/downtime-comparison') ? data.comparison : data.execution)
  })
  vi.stubGlobal('fetch', spy)
  return spy
}

/** Changes the stored input in ways the fixture type does not allow. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const extra = (change: (payload: any) => unknown) => (data: Fixture) =>
  void change(data.execution.result.workflow.ingestion.payload)

describe('public maintenance planning endpoint', () => {
  beforeEach(() => {
    vi.stubEnv('VERCEL', '1')
    vi.stubEnv('RR_DEMO_API_BASE_URL', 'https://rr.example')
    vi.stubEnv('RR_DEMO_API_KEY', KEY)
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it.each([
    ['base', '1500', '1340'],
    ['second-bearing', '1080', '1080'],
    ['electrician-late', '1960', '1660'],
  ])('returns the API costs for %s and keeps the key on the server', async (scenario, current, optimized) => {
    const spy = serve()
    const response = await call(`?scenario=${scenario}`)
    const text = await response.text()
    const view = JSON.parse(text)
    expect(response.status).toBe(200)
    expect([view.current.downtimeCost, view.optimized.downtimeCost]).toEqual([current, optimized])
    expect(view.rule).toBe('highest_downtime_cost_per_work_slot_first')
    expect(text).not.toContain(KEY)
    for (const [url, init] of spy.mock.calls) {
      expect(url).toMatch(/^https:\/\/rr\.example\/api\/v1\/readiness-recovery\/executions\/public-maintenance-/)
      expect(init?.method).toBeUndefined()
      expect(new Headers(init?.headers).get('x-api-key')).toBe(KEY)
    }
  })

  it('gives the reason for every unscheduled repair', async () => {
    serve()
    const base = await (await call('?scenario=base')).json()
    expect(base.optimized.unscheduled).toEqual([
      { jobId: 'conveyor', reason: 'part_used' },
      { jobId: 'lighting', reason: 'part_used' },
    ])
    serve((data) => {
      data.comparison.optimized.scheduled_jobs = data.comparison.optimized.scheduled_jobs.filter(
        (job) => job.job_id !== 'pump'
      )
      data.comparison.optimized.unscheduled_job_ids = ['conveyor', 'lighting', 'pump']
    })
    const changed = await (await call('?scenario=base')).json()
    expect(changed.optimized.unscheduled).toContainEqual({ jobId: 'pump', reason: 'not_selected' })
  })

  it.each([
    '',
    '?scenario=',
    '?scenario=other',
    '?scenario=../executions',
    '?scenario=toString',
    '?scenario=base&scenario=base',
    '?scenario=base&payload=%7B%7D',
    '?execution_id=public-maintenance-base-v1',
  ])('rejects input %j without calling the API', async (query) => {
    const spy = serve()
    expect((await call(query)).status).toBe(400)
    expect(spy).not.toHaveBeenCalled()
  })

  it('limits one client and not another', async () => {
    const spy = serve()
    for (let index = 0; index < 20; index++) expect((await call('?scenario=base', '192.0.2.1')).status).toBe(200)
    const calls = spy.mock.calls.length
    expect((await call('?scenario=base', '192.0.2.1')).status).toBe(429)
    expect(spy).toHaveBeenCalledTimes(calls)
    expect((await call('?scenario=base', '192.0.2.2')).status).toBe(200)
  })

  it('ignores a client address the visitor wrote when the platform does not set it', async () => {
    vi.stubEnv('VERCEL', '')
    const spy = serve()
    for (let index = 0; index < 20; index++)
      expect((await call('?scenario=base', `198.51.100.${index}`)).status).toBe(200)
    const calls = spy.mock.calls.length
    expect((await call('?scenario=base', '198.51.100.200')).status).toBe(429)
    expect(spy).toHaveBeenCalledTimes(calls)
  })

  it('refuses new clients when the table is full and recovers after the window', () => {
    const start = Date.now() + 3_600_000
    let accepted = 0
    while (accepted < 6_000 && allowMaintenanceRequest(`full-${accepted}`, start)) accepted++
    expect(accepted).toBe(5_000)
    expect(allowMaintenanceRequest('full-0', start)).toBe(true)
    expect(allowMaintenanceRequest('late', start)).toBe(false)
    expect(allowMaintenanceRequest('late', start + 60_001)).toBe(true)
  })

  const unavailable = async () => {
    const response = await call('?scenario=base')
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'unavailable' })
  }

  it.each([401, 403, 404, 500])('shows no result when the API answers %s', async (status) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"detail":"internal"}', { status })))
    await unavailable()
  })

  it('shows no result when the API is unreachable, not JSON or not configured', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('connect rr.example')))
    await unavailable()
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async () => new Response('<html>'))
    )
    await unavailable()
    const spy = serve()
    vi.stubEnv('RR_DEMO_API_KEY', '')
    await unavailable()
    vi.stubEnv('RR_DEMO_API_KEY', KEY)
    vi.stubEnv('RR_DEMO_API_BASE_URL', 'http://rr.example')
    await unavailable()
    expect(spy).not.toHaveBeenCalled()
  })

  it.each<[string, (data: Fixture) => void]>([
    [
      'other input data',
      (data) => void (data.execution.result.workflow.ingestion.payload.jobs[0].downtime_cost_per_slot = 11),
    ],
    ['non-synthetic data', (data) => void (data.execution.result.workflow.ingestion.source.source_system = 'cmms')],
    ['another execution', (data) => void (data.comparison.execution_id = 'other')],
    [
      'a result that is not optimal',
      (data) => void (data.execution.result.runtime.operator_outcome.kind = 'FEASIBLE_DECISION'),
    ],
    ['an unknown repair', (data) => void (data.comparison.optimized.unscheduled_job_ids[0] = 'other')],
    ['an unknown technician', (data) => void (data.comparison.optimized.scheduled_jobs[0].technician_id = 'other')],
    ['a missing cost', (data) => void (data.comparison.optimized.expected_downtime_cost = '')],
    ['an operator directive', extra((payload) => (payload.operator_directives.excluded_job_ids = ['pump']))],
    ['a donor', extra((payload) => (payload.donors = [{ id: 'donor' }]))],
    ['a job dependency', extra((payload) => (payload.jobs[0].dependencies = ['pump']))],
    ['a changed default', extra((payload) => (payload.jobs[2].success_probability_bps = 9_000))],
    ['an unknown input field', extra((payload) => (payload.new_constraint = 1))],
    ['an unknown job field', extra((payload) => (payload.jobs[0].new_constraint = 1))],
    ['a missing default', extra((payload) => delete payload.donors)],
    ['another decision', extra((payload) => (payload.decision_id = 'other'))],
    ['another snapshot', (data) => void (data.execution.result.workflow.ingestion.source.snapshot_id = 'other')],
    [
      'another capture time',
      (data) => void (data.execution.result.workflow.ingestion.source.captured_at = '2026-01-01T00:00:00Z'),
    ],
    [
      'an unknown source field',
      (data) => void Object.assign(data.execution.result.workflow.ingestion.source, { tenant: 'x' }),
    ],
  ])('shows no result for %s', async (_name, change) => {
    serve(change)
    await unavailable()
  })
})
