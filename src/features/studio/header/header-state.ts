/**
 * When the editor's bar is there. It moves away while writing and on the way down, and returns on the way up, when the
 * pointer nears the top or when it is asked for (its dot, or Tab: the CSS keeps it while the focus is in it). While there
 * is something to say (a failed save, a conflict) it does not leave.
 */
export interface HeaderState {
  away: boolean
  alert: boolean
  y: number
}

export type HeaderEvent =
  | { type: "typed" }
  | { type: "scroll"; y: number }
  | { type: "pointer"; y: number }
  | { type: "asked" }
  | { type: "alert"; on: boolean }

export const HEADER_AT_REST: HeaderState = { away: false, alert: false, y: 0 }

/** How near the top the pointer has to be, in pixels. */
const NEAR_PX = 90
/** From here down there is text under the bar. */
const TOP_PX = 16
/** Less than this is a tremor, not a direction. */
const TREMOR_PX = 4

export function headerReducer(state: HeaderState, event: HeaderEvent): HeaderState {
  const put = (away: boolean) => (away && state.alert ? state : away === state.away ? state : { ...state, away })
  switch (event.type) {
    case "typed":
      return put(true)
    case "pointer":
      return event.y < NEAR_PX ? put(false) : state
    case "asked":
      return put(false)
    case "alert":
      return event.on === state.alert ? state : { ...state, alert: event.on, away: event.on ? false : state.away }
    case "scroll": {
      if (event.y <= TOP_PX) return { ...put(false), y: event.y }
      if (Math.abs(event.y - state.y) < TREMOR_PX) return state
      return { ...put(event.y > state.y), y: event.y }
    }
  }
}
