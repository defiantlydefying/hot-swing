import { dateKey, ROUND_LENGTH } from './swingModel'

// Saved progress for the daily Higher or lower round, on this device.
const SAVE_KEY = 'hot-swing:higher-or-lower'

export function loadDays() {
  try {
    return JSON.parse(localStorage.getItem(SAVE_KEY) ?? '{}')
  } catch {
    return {}
  }
}

export function saveDay(day, answers) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ ...loadDays(), [day]: answers }))
  } catch {
    // Storage blocked: the round still plays, it just won't be remembered.
  }
}

// Days in a row with a finished round, counting back from today.
export function dayStreak(days, today) {
  let streak = 0
  const date = new Date(`${today}T12:00:00`)
  for (;;) {
    const key = dateKey(date)
    if ((days[key]?.length ?? 0) < ROUND_LENGTH) {
      if (key === today) {
        date.setDate(date.getDate() - 1)
        continue
      }
      break
    }
    streak++
    date.setDate(date.getDate() - 1)
  }
  return streak
}
