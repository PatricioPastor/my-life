import { DEFAULT_AURA, isAuraId, type AuraId } from "./looks/auras"
import { DEFAULT_PAINT, isPaintId, type PaintId } from "./looks/paints"
import { DEFAULT_TRAIL, isTrailId, type TrailId } from "./looks/trails"
import { DEFAULT_SHIP, isShipId, type ShipId } from "./ships/catalog"

/** What this device keeps of the ship. With storage blocked, the choice still lasts the visit. */

export const SHIP_KEY = "ship-style"
export const PAINT_KEY = "ship-paint"
export const AURA_KEY = "ship-aura"
export const TRAIL_KEY = "ship-trail"
export const SOUND_KEY = "ship-sound"
export const MOUSE_KEY = "ship-mouse"

interface Kept<T> {
  get(): T
  set(value: T): void
  subscribe(heard: () => void): () => void
  forget(): void
}

function keep<T>(key: string, parse: (raw: string | null) => T, write: (value: T) => string): Kept<T> {
  let known: { value: T } | null = null
  const listeners = new Set<() => void>()
  const read = () => {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  }
  const get = () => (known ??= { value: parse(read()) }).value
  return {
    get,
    set(value) {
      if (value === get()) return
      known = { value }
      try {
        localStorage.setItem(key, write(value))
      } catch {
        // Storage blocked: remembered until the page closes.
      }
      for (const heard of [...listeners]) heard()
    },
    subscribe(heard) {
      listeners.add(heard)
      return () => listeners.delete(heard)
    },
    forget() {
      known = null
      listeners.clear()
    },
  }
}

const ship = keep<ShipId>(SHIP_KEY, (raw) => (isShipId(raw) ? raw : DEFAULT_SHIP), (id) => id)
const paint = keep<PaintId>(PAINT_KEY, (raw) => (isPaintId(raw) ? raw : DEFAULT_PAINT), (id) => id)
const aura = keep<AuraId>(AURA_KEY, (raw) => (isAuraId(raw) ? raw : DEFAULT_AURA), (id) => id)
const trail = keep<TrailId>(TRAIL_KEY, (raw) => (isTrailId(raw) ? raw : DEFAULT_TRAIL), (id) => id)
const sound = keep<boolean>(SOUND_KEY, (raw) => raw !== "off", (on) => (on ? "on" : "off"))
/** Whether the mouse leads the ship. Off until it is asked for. */
const mouse = keep<boolean>(MOUSE_KEY, (raw) => raw === "on", (on) => (on ? "on" : "off"))

export const chosenShip = ship.get
export const chooseShip = ship.set
export const subscribeShip = ship.subscribe
export const chosenPaint = paint.get
export const choosePaint = paint.set
export const subscribePaint = paint.subscribe
export const chosenAura = aura.get
export const chooseAura = aura.set
export const subscribeAura = aura.subscribe
export const chosenTrail = trail.get
export const chooseTrail = trail.set
export const subscribeTrail = trail.subscribe
export const soundOn = sound.get
export const setSoundOn = sound.set
export const subscribeSoundOn = sound.subscribe
export const followsMouse = mouse.get
export const setFollowsMouse = mouse.set
export const subscribeFollowsMouse = mouse.subscribe

export function forgetForTests(): void {
  ship.forget()
  paint.forget()
  aura.forget()
  trail.forget()
  sound.forget()
  mouse.forget()
}
