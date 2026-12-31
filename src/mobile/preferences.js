export const PREFERENCES_KEY = 'hot-swing:preferences:v1'
export const DEFAULT_PREFERENCES = { animations: true, sound: false }

export function readPreferences(storage) {
  try {
    const saved = JSON.parse((storage ?? globalThis.localStorage).getItem(PREFERENCES_KEY))
    return {
      animations: typeof saved?.animations === 'boolean' ? saved.animations : true,
      sound: typeof saved?.sound === 'boolean' ? saved.sound : false,
    }
  } catch {
    return { ...DEFAULT_PREFERENCES }
  }
}

export function writePreferences(preferences, storage) {
  try {
    ;(storage ?? globalThis.localStorage).setItem(PREFERENCES_KEY, JSON.stringify({
      animations: preferences.animations === true,
      sound: preferences.sound === true,
    }))
    return true
  } catch {
    return false
  }
}
