import { createShip } from "../create-ship"
import { soundOn, subscribeSoundOn } from "../remembered"
import { createShipSound } from "../sound/ship-sound"
import { createAround } from "./around"
import type { Gesture } from "./gesture"
import { createPilot, type Pilot, type PilotOptions } from "./pilot"

/**
 * The ship on the site: the engine, who flies it and what floats round it, one chunk that comes after the first view.
 * Whoever was given the controls has pressed nothing for them: the sound waits for the first thing they press.
 */
export function launch({ gesture, ...options }: Omit<PilotOptions, "create" | "around" | "sound"> & { gesture: Gesture }): Pilot {
  const sound = createShipSound({
    enabled: () => soundOn() && gesture.made(),
    subscribe(heard) {
      const both = [subscribeSoundOn(heard), gesture.subscribe(heard)]
      return () => both.forEach((stop) => stop())
    },
  })
  return createPilot({ ...options, sound, create: createShip, around: createAround })
}
