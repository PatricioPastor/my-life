/** The audio or video being heard, on the whole page: starting another pauses it. */
let current: HTMLMediaElement | null = null

export function takeTurn(media: HTMLMediaElement): void {
  if (current !== media) current?.pause()
  current = media
}

/** Pauses whatever is being heard: the reader is going somewhere else. */
export function hush(): void {
  current?.pause()
  current = null
}

/** For a player that goes away: an element out of the page would go on sounding with nothing to stop it. */
export function leaveTurn(media: HTMLMediaElement): void {
  if (current === media) hush()
}
