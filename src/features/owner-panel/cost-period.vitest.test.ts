import { describe, expect, it } from 'vitest'
import { readablePeriod } from './cost-period'

describe('readablePeriod', () => {
  it('makes known dates readable and leaves other text alone', () => {
    expect(readablePeriod('2026-11-01 – 2026-12-01')).toBe('1 лист. – 1 груд. 2026')
    expect(readablePeriod('2026-12-01 - 2027-01-01')).toBe('1 груд. 2026 – 1 січ. 2027')
    expect(readablePeriod('2026-09-01 – 2026-10-01')).toBe('1 вер. – 1 жовт. 2026')
    expect(readablePeriod('2026-11-23')).toBe('23 лист. 2026')
    expect(readablePeriod('2026-11')).toBe('листопад 2026')
    expect(readablePeriod('щомісяця')).toBe('щомісяця')
    expect(readablePeriod('2026-13')).toBe('2026-13')
  })
})
