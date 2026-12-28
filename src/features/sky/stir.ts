/** Most drops the hand leaves behind at once, and how far it goes between two (CSS px). */
export const DROPS = 5
const DROP_EVERY_PX = 105
/** How long a drop spreads (the shader's own 1.5 s). */
const DROP_S = 1.5
/** A speed (CSS px a second) that stirs all it can. */
const FULL_SPEED = 520
/** How fast the stirring comes, and goes once the hand is still: a twentieth is left after a second. */
const RISE_S = 0.09
const FALL_S = 0.33
/** The drag is a spring: how far it pulls at full speed, how stiff it is and how soon it settles. */
const PULL_PX = 150
const STIFF = 90
const DAMP = 11
const TURN = 2.4

/**
 * The hand on the gas. It only counts while it moves: still, everything here goes back to nothing within about a second,
 * however long it had been moving. Positions are the sky's own, in CSS px with y up.
 */
export function createStir() {
  const at = { x: 0, y: 0 }
  const drag = { x: 0, y: 0 }
  const pull = { x: 0, y: 0 }
  const drops = new Float32Array(DROPS * 4)
  let next = 0
  let last = -Infinity
  let gone = 0
  let known = false
  let heading = 0
  const stir = {
    at,
    drag,
    drops,
    energy: 0,
    /** How many of `drops` to look at: none once the last has spread. */
    left: (now: number) => (now - last < DROP_S ? DROPS : 0),
    turn: 0,
    step(dt: number, now: number, x: number, y: number, active: boolean) {
      if (dt <= 0) return
      if (!active || !known) {
        known = active
        if (active) [at.x, at.y] = [x, y]
      }
      const [dx, dy] = active ? [x - at.x, y - at.y] : [0, 0]
      const went = Math.hypot(dx, dy)
      at.x += dx
      at.y += dy
      const speed = Math.min(went / dt / FULL_SPEED, 1)
      const rate = speed > stir.energy ? RISE_S : FALL_S
      stir.energy += (speed - stir.energy) * (1 - Math.exp(-dt / rate))
      if (stir.energy < 0.004 && speed === 0) stir.energy = 0

      // In small steps, so the spring stays a spring on a slow device.
      const [wantX, wantY] = went > 0 ? [(dx / went) * speed * PULL_PX, (dy / went) * speed * PULL_PX] : [0, 0]
      for (let left = dt; left > 0; left -= 1 / 120) {
        const h = Math.min(left, 1 / 120)
        pull.x += ((wantX - drag.x) * STIFF - pull.x * DAMP) * h
        pull.y += ((wantY - drag.y) * STIFF - pull.y * DAMP) * h
        drag.x += pull.x * h
        drag.y += pull.y * h
      }

      // Round and round one way turns the gas that way; a straight line turns it as it last went.
      if (went > 0.5) {
        const angle = Math.atan2(dy, dx)
        const bend = Math.atan2(Math.sin(angle - heading), Math.cos(angle - heading))
        heading = angle
        const side = Math.abs(bend) > 0.004 && Math.abs(bend) < 1.5 ? Math.sign(bend) : Math.sign(stir.turn) || 1
        stir.turn += (side * speed * TURN - stir.turn) * (1 - Math.exp(-dt / 0.18))
      } else stir.turn *= Math.exp(-dt / FALL_S)

      gone += went
      if (gone >= DROP_EVERY_PX) {
        gone = 0
        drops.set([at.x, at.y, now, 0.35 + 0.65 * speed], next * 4)
        next = (next + 1) % DROPS
        last = now
      }
    },
  }
  return stir
}
export type Stir = ReturnType<typeof createStir>
