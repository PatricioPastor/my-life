/**
 * The ship. With the page load only words, the device's memory, and its button with the ring of actions. `Ship` brings the
 * rest by itself: the shapes, the flight, the trail and the sound after the first view, the hangar when it is opened.
 */
export { SHIP_IDS, SHIPS } from "./ships/catalog"
export type { ShipId, ShipInfo } from "./ships/catalog"
export { chooseShip, chosenShip, setSoundOn, soundOn, subscribeShip, subscribeSoundOn } from "./remembered"
export type { ShipEngine, ShipEvent, ShipFrame, ShipOptions } from "./create-ship"
export type { HangarProps } from "./hangar/hangar"
export { Ship, type ShipHandle } from "./aboard/ship"
export { GlyphPortal } from "./aboard/glyph-portal"
export type { ShipSky, ShipView } from "./aboard/pilot"
export type { Bell } from "./shots/shots"
export type { ShipTarget } from "./aboard/dwell"
export type { ShipAction } from "./aboard/ring"
