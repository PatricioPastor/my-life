import { createShip } from "../create-ship"
import { createPilot, type Pilot, type PilotOptions } from "./pilot"

/** The ship on the site: the engine and who flies it, one chunk that comes after the first view. */
export const launch = (options: Omit<PilotOptions, "create">): Pilot => createPilot({ ...options, create: createShip })
