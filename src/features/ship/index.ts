/**
 * The ship. Only words and the device's memory load with the page; the shapes, the flight, the trail and the sound come
 * with `loadShip`, and the ships to choose from with `loadHangar`.
 */
export { SHIP_IDS, SHIPS } from "./ships/catalog"
export type { ShipId, ShipInfo } from "./ships/catalog"
export { chooseShip, chosenShip, setSoundOn, soundOn, subscribeShip, subscribeSoundOn } from "./remembered"
export type { ShipEngine, ShipEvent, ShipFrame, ShipOptions } from "./create-ship"
export type { HangarProps } from "./hangar/hangar"

export const loadShip = () => import("./create-ship").then((m) => m.createShip)
export const loadHangar = () => import("./hangar/hangar").then((m) => m.Hangar)
