import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type MaintenanceView } from './contracts'
import { maintenancePlanningCopy } from './i18n'
import { MaintenancePlanningWorkspace } from './workspace'

const plan = (downtimeCost: string) => ({
  downtimeCost,
  assignments: [{ jobId: 'pump', technicianId: 'tech-b', startSlot: 3, finishSlot: 5 }],
  unscheduled: [{ jobId: 'conveyor', reason: 'part_used' as const }],
})
const view: MaintenanceView = {
  scenario: 'base',
  jobs: [],
  technicians: [],
  scarcePartQuantity: 1,
  rule: 'earliest_deadline_first',
  current: plan('1500'),
  optimized: plan('1340'),
  ruleCosts: [],
}

describe('Maintenance planning page', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each(['en', 'uk', 'pl'] as const)('shows both plans, the rule and the synthetic label in %s', async (locale) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(view)))
    render(<MaintenancePlanningWorkspace locale={locale} />)
    const t = maintenancePlanningCopy(locale)
    const current = await screen.findByTestId('current-plan')
    expect(within(current).getByText('1500')).toBeTruthy()
    expect(current.textContent).toContain(t.rules.earliest_deadline_first)
    expect(current.textContent).toContain(t.reasons.part_used)
    expect(within(screen.getByTestId('optimized-plan')).getByText('1340')).toBeTruthy()
    expect(screen.getByText(t.synthetic)).toBeTruthy()
  })

  it.each([
    [503, 'unavailable'],
    [429, 'rateLimited'],
  ] as const)('shows a message and no plan on %s, then recovers', async (status, message) => {
    const fetchSpy = vi.fn().mockResolvedValue(new Response('{}', { status }))
    vi.stubGlobal('fetch', fetchSpy)
    render(<MaintenancePlanningWorkspace locale="en" />)
    const t = maintenancePlanningCopy('en')
    expect(await screen.findByText(t[message])).toBeTruthy()
    expect(screen.queryByTestId('optimized-plan')).toBeNull()
    fetchSpy.mockResolvedValue(Response.json(view))
    fireEvent.click(screen.getByText(t.retry))
    expect(await screen.findByTestId('optimized-plan')).toBeTruthy()
  })

  it('removes the previous plan while another scenario loads', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(Response.json(view))
    vi.stubGlobal('fetch', fetchSpy)
    render(<MaintenancePlanningWorkspace locale="en" />)
    await screen.findByTestId('optimized-plan')
    fetchSpy.mockResolvedValue(new Response('{}', { status: 503 }))
    fireEvent.click(screen.getByText(maintenancePlanningCopy('en').scenarios['second-bearing']))
    expect(screen.queryByTestId('optimized-plan')).toBeNull()
    await waitFor(() =>
      expect(fetchSpy).toHaveBeenLastCalledWith(expect.stringContaining('second-bearing'), expect.anything())
    )
  })
})
