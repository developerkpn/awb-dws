import { env } from '../config/env'

/** The plant runs on WIB (UTC+7) whatever the server's own time zone is. */
export const PLANT_UTC_OFFSET_MS = 7 * 60 * 60 * 1000

/** The moment shifted so its getUTC* fields read as the plant's wall clock. */
export const plantClock = (value: Date) => new Date(value.getTime() + PLANT_UTC_OFFSET_MS)

/** SITE_REPORT_DAY_START as hours and minutes. */
export function reportDayStart() {
  const [hour = 0, minute = 0] = env.SITE_REPORT_DAY_START.split(':').map(Number)

  return {
    hour,
    minute,
  }
}

/** YYYY-MM-DD report day of a moment: before the plant's day start it still belongs to the day before. */
export function reportDayOf(value: Date) {
  const { hour, minute } = reportDayStart()
  const wall = plantClock(value)

  if (wall.getUTCHours() * 60 + wall.getUTCMinutes() < hour * 60 + minute)
    wall.setUTCDate(wall.getUTCDate() - 1)

  return wall.toISOString().slice(0, 10)
}

/** The moment a report day begins; it ends where the next one begins. */
export function reportDayStartsAt(day: string) {
  const { hour, minute } = reportDayStart()
  const start = new Date(`${day}T00:00:00.000Z`)

  start.setUTCHours(hour, minute)

  return new Date(start.getTime() - PLANT_UTC_OFFSET_MS)
}
