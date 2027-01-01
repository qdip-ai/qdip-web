import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { maintenanceProvenance, readMaintenancePlans } from './archive'
import { maintenancePlanningCopy } from './i18n'
import { MaintenancePlanningWorkspace } from './workspace'

const show = (locale: 'en' | 'uk' | 'pl') =>
  render(
    <MaintenancePlanningWorkspace locale={locale} plans={readMaintenancePlans()} provenance={maintenanceProvenance} />
  )

describe('Maintenance planning page', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    ['en', 'Previously computed example with synthetic data, not a live calculation.'],
    ['uk', 'Раніше розрахований приклад на синтетичних даних, а не розрахунок у реальному часі.'],
    ['pl', 'Wcześniej obliczony przykład na danych syntetycznych, a nie obliczenie na żywo.'],
  ] as const)('shows both plans, the rule and that the result is saved in %s', (locale, label) => {
    const { container } = show(locale)
    const t = maintenancePlanningCopy(locale)
    const current = screen.getByTestId('current-plan')
    expect(within(current).getByText('1500')).toBeTruthy()
    expect(current.textContent).toContain(t.rules.highest_downtime_cost_per_work_slot_first)
    expect(within(screen.getByTestId('optimized-plan')).getByText('1340')).toBeTruthy()
    expect(screen.getByTestId('optimized-plan').textContent).toContain(t.reasons.part_used)
    expect(container.textContent).toContain(label)
    for (const value of ['2026-12-28', '6f47771', '895214f']) expect(container.textContent).toContain(value)
    expect(container.textContent).not.toMatch(/undefined|\{\w+\}/)
  })

  it('switches between the three examples without a request', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    show('en')
    const t = maintenancePlanningCopy('en')
    fireEvent.click(screen.getByText(t.scenarios['electrician-late']))
    expect(within(screen.getByTestId('current-plan')).getByText('1960')).toBeTruthy()
    expect(within(screen.getByTestId('optimized-plan')).getByText('1660')).toBeTruthy()
    expect(screen.getByText(t.scenarios['electrician-late']).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByText(t.scenarios['second-bearing']))
    expect(screen.getByText(t.noDifference)).toBeTruthy()
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
