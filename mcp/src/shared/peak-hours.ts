// The hours in which a provider charges more, as the list of a model's providers has them (`pricing.peak_pricing`), in words.

interface Hours { start_minute_utc: number; end_minute_utc: number; /** 0 is Sunday. None: every day. */ days_of_week?: number[] }

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const isHours = (one: Hours | null): one is Hours => Number.isFinite(one?.start_minute_utc) && Number.isFinite(one?.end_minute_utc)
const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`

/** Mon-Fri for days in a row, Mon, Wed for others, nothing for all seven. */
function daysText(days: number[] = []): string {
  const all = [...new Set(days)].sort((a, b) => a - b)
  if (!all.length || all.length === 7) return ''
  const first = all.find((day) => !all.includes((day + 6) % 7)) as number
  const row = all.map((_, i) => (first + i) % 7)
  return all.length > 2 && row.every((day) => all.includes(day)) ? `${DAYS[first]}-${DAYS[row[row.length - 1]]}` : all.map((day) => DAYS[day]).join(', ')
}

export interface PeakHours { /** Every price of the provider, times this. */ times: number; when: string }

/** "Mon-Fri 01:00-04:00, 06:00-10:00 UTC, not on public holidays in China". Null without such hours, or when they can't be read: a wrong hour is worse than none. */
export function peakHours(pricing: unknown): PeakHours | null {
  const peak = (pricing as { peak_pricing?: { multiplier?: number; windows?: Hours[]; holiday_calendar?: string } } | null | undefined)?.peak_pricing
  const windows = peak?.windows
  if (!peak || !(Number(peak.multiplier) > 1) || !Array.isArray(windows) || !windows.length || !windows.every(isHours)) return null
  const byDays = new Map<string, string[]>()
  for (const one of windows) { const days = daysText(one.days_of_week); byDays.set(days, [...(byDays.get(days) ?? []), `${clock(one.start_minute_utc)}-${clock(one.end_minute_utc)}`]) }
  const hours = [...byDays].map(([days, times]) => [days, times.join(', ')].filter(Boolean).join(' ')).join('; ')
  const country = /^[a-z]{2}$/i.test(peak.holiday_calendar ?? '') ? new Intl.DisplayNames('en', { type: 'region' }).of((peak.holiday_calendar as string).toUpperCase()) : undefined
  return { times: Number(peak.multiplier), when: `${hours} UTC${country ? `, not on public holidays in ${country}` : ''}` }
}
