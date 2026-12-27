/** What this browser has already been shown once. With storage blocked it may show again another day, never twice in a visit. */
const shown = new Set<string>()

export function seen(key: string): boolean {
  if (shown.has(key)) return true
  try {
    return localStorage.getItem(key) !== null
  } catch {
    return false
  }
}

export function markSeen(key: string): void {
  shown.add(key)
  try {
    localStorage.setItem(key, "1")
  } catch {
    // Storage blocked: remembered until the page closes.
  }
}

export function forgetSeenForTests(): void {
  shown.clear()
}
