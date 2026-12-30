const DATE = String.raw`\d{4}-\d{2}-\d{2}`
const RANGE = new RegExp(`^(${DATE})\\s*[-–—]\\s*(${DATE})$`)
const format = (date: string, options: Intl.DateTimeFormatOptions) => {
  const value = new Date(`${date}T00:00:00Z`)
  return Number.isNaN(value.getTime())
    ? date
    : new Intl.DateTimeFormat('uk-UA', { ...options, timeZone: 'UTC' }).format(value).replace(/\s+р\.$/, '')
}
const day = (date: string) => format(date, { day: 'numeric', month: 'short', year: 'numeric' })

/** The month or year a record belongs to: an invoice for a range counts where the range starts. Null when unknown. */
export function periodKey(period: string, by: 'month' | 'year'): string | null {
  const start = /^(\d{4})(?:-(0[1-9]|1[0-2]))?(?!\d)/.exec(period)
  if (!start) return null
  if (by === 'year') return start[1]
  return start[2] ? `${start[1]}-${start[2]}` : null
}

/** Ledger periods are free text: known date forms are made readable, anything else stays as written. */
export function readablePeriod(period: string): string {
  const range = RANGE.exec(period)
  if (range) {
    const [, from, to] = range
    const start = from.slice(0, 4) === to.slice(0, 4) ? format(from, { day: 'numeric', month: 'short' }) : day(from)
    return `${start} – ${day(to)}`
  }
  if (new RegExp(`^${DATE}$`).test(period)) return day(period)
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return format(`${period}-01`, { month: 'long', year: 'numeric' })
  return period
}
