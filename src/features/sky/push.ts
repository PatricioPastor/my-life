/**
 * How much what touches the gas can move it, in CSS px and seconds. It is only ever moved, never added to: while a push
 * grows slower across the sky than the sky itself (its slope stays under 1, see push.test.ts) every arm keeps its
 * neighbours, so it bends and cannot break, close into a loop or knot.
 */
export const PUSH = {
  /** The hand: how far around it the gas follows, how far it is dragged at most, how much it opens and how far it turns there. */
  reach: 150,
  drag: 58,
  bulge: 0.2,
  twist: 0.5,
  /** How much larger its cells get there, and how far that goes. */
  glow: 0.3,
  glowReach: 145,
  /** The rings it leaves, no more than these at once: how fast they go, how long they last, how wide and how strong. */
  rings: 2,
  ringSpeed: 210,
  ringLasts: 1.8,
  ringWide: 56,
  ringPush: 29,
  /** A shot opens a way: the gas moves aside by under half of `partPush`, and that reaches this far. */
  partPush: 24,
  partWide: 38,
} as const
