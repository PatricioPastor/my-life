import { createShip } from "../create-ship"
import { createShipSound } from "../sound/ship-sound"
import { createAround } from "./around"
import { createPilot, type Pilot, type PilotOptions } from "./pilot"

/** The ship on the site: the engine, who flies it and what floats round it, one chunk that comes after the first view. */
export const launch = (options: Omit<PilotOptions, "create" | "around" | "sound">): Pilot =>
  createPilot({ ...options, sound: createShipSound(), create: createShip, around: createAround })
