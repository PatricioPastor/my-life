/**
 * How much what touches the film can move it, in CSS px and seconds. The film is only ever moved, never added to: while a
 * push grows slower across the sky than the sky itself (its slope stays under 1, see film-push.test.ts) every contour
 * keeps its neighbours, so it bends and cannot break, close into a loop or knot.
 */
export const FILM = {
  /** The hand: how far around it the film follows, how far it is dragged at most, and how much it swells under it. */
  reach: 150,
  drag: 58,
  bulge: 0.2,
  /** The light under it, and how far that goes. */
  glow: 0.36,
  glowReach: 145,
  /** The rings it leaves, no more than these at once: how fast they go, how long they last, how wide and how strong. */
  rings: 2,
  ringSpeed: 210,
  ringLasts: 1.8,
  ringWide: 56,
  ringPush: 29,
  /** A shot opens a way: the film moves aside by under half of `partPush`, and that reaches this far. */
  partPush: 24,
  partWide: 38,
} as const
