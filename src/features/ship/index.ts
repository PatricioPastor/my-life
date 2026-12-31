/**
 * The ship. With the page load only words, the device's memory, and its button with the cabin it opens. `Ship` brings the
 * rest by itself, after the first view: the shapes, the flight, the trail, the sound, and the rocks and discs round it.
 */
export { SHIP_IDS, SHIPS } from "./ships/catalog"
export type { ShipId, ShipInfo } from "./ships/catalog"
export { chooseShip, chosenShip, setSoundOn, soundOn, subscribeShip, subscribeSoundOn } from "./remembered"
export type { ShipEngine, ShipEvent, ShipFrame, ShipOptions } from "./create-ship"
export { Ship, type ShipHandle, type SkyHelm } from "./aboard/ship"
export { GlyphPortal } from "./aboard/glyph-portal"
export type { ShipSky, ShipView } from "./aboard/pilot"
export type { Bell } from "./shots/shots"
export type { ShipTarget } from "./aboard/dwell"
export type { ShipAction } from "./cabin/cabin"
