import { describe, expect, it } from "vitest"
import {
  BUILD_SECONDS,
  BUILD_TIMING,
  buildPhase,
  buildProgress,
  createParticles,
  createPortalBuild,
  portalBuildFrame,
} from "./portal-build"

const particles = createParticles(7, 120)
const times = (step = 0.01) => Array.from({ length: Math.ceil(BUILD_SECONDS / step) }, (_, i) => i * step)
const meanRadius = (t: number) => {
  const frame = portalBuildFrame(t, particles)!
  if (!frame.particles.length) return 0
  return frame.particles.reduce((sum, p) => sum + Math.hypot(p.x, p.y), 0) / frame.particles.length
}

describe("portal build timeline", () => {
  it("lasts between 2.4 and 3 seconds", () => {
    expect(BUILD_SECONDS).toBeGreaterThanOrEqual(2.4)
    expect(BUILD_SECONDS).toBeLessThanOrEqual(3)
  })

  it("goes through gather, hold and open, in that order, then lives", () => {
    const seen: string[] = []
    for (const t of [...times(), BUILD_SECONDS, BUILD_SECONDS + 5]) {
      const phase = buildPhase(t)
      if (seen.at(-1) !== phase) seen.push(phase)
    }
    expect(seen).toEqual(["gather", "hold", "open", "live"])
  })

  it("only ever moves forward: progress, reveal and tunnel never step back", () => {
    let prev = { progress: -1, reveal: -1, tunnel: -1 }
    for (const t of times()) {
      const frame = portalBuildFrame(t, particles)!
      const now = { progress: buildProgress(t), reveal: frame.reveal, tunnel: frame.tunnel }
      expect(now.progress).toBeGreaterThanOrEqual(prev.progress)
      expect(now.reveal).toBeGreaterThanOrEqual(prev.reveal)
      expect(now.tunnel).toBeGreaterThanOrEqual(prev.tunnel)
      prev = now
    }
    expect(buildProgress(0)).toBe(0)
    expect(buildProgress(BUILD_SECONDS)).toBe(1)
  })

  it("gathers the scattered particles into the point before any ring opens", () => {
    expect(meanRadius(0)).toBeGreaterThan(0.4)
    expect(meanRadius(BUILD_TIMING.gatherEnd * 0.6)).toBeLessThan(meanRadius(0))
    expect(portalBuildFrame(BUILD_TIMING.gatherEnd, particles)!.particles.length).toBe(0)
    const gathering = portalBuildFrame(BUILD_TIMING.gatherEnd * 0.5, particles)!
    expect(gathering.reveal).toBe(0)
    expect(gathering.tunnel).toBe(0)
    expect(gathering.waves.every((w) => w.gain === 0)).toBe(true)
  })

  it("holds its breath: the point is brightest and smallest just before it opens", () => {
    const gathered = portalBuildFrame(BUILD_TIMING.gatherEnd, particles)!
    const held = portalBuildFrame(BUILD_TIMING.holdEnd - 0.01, particles)!
    expect(held.core).toBeGreaterThan(gathered.core)
    expect(held.coreSize).toBeLessThan(gathered.coreSize)
    expect(held.core).toBeGreaterThan(0.95)
  })

  it("opens the rings one by one, outward from the point", () => {
    const released = (t: number) => portalBuildFrame(t, particles)!.waves.filter((w) => w.gain > 0).length
    let prev = 0
    let max = 0
    for (const t of times(0.005)) {
      if (t > BUILD_TIMING.ringStart + BUILD_TIMING.ringGap * (BUILD_TIMING.rings - 1) + 0.05) break
      const n = released(t)
      expect(n - prev).toBeLessThanOrEqual(1)
      prev = n
      max = Math.max(max, n)
    }
    expect(max).toBe(BUILD_TIMING.rings)
    const first = portalBuildFrame(BUILD_TIMING.ringStart + 0.1, particles)!.waves[0].center
    const later = portalBuildFrame(BUILD_TIMING.ringStart + 0.4, particles)!.waves[0].center
    expect(later).toBeGreaterThan(first)
  })

  it("ends exactly on the living portal: full tunnel, no core, no wave, no particle", () => {
    const end = portalBuildFrame(BUILD_SECONDS - 1e-6, particles)!
    expect(end.tunnel).toBeCloseTo(1, 3)
    expect(end.core).toBeCloseTo(0, 3)
    expect(end.rush).toBeCloseTo(0, 3)
    expect(end.particles).toHaveLength(0)
    for (const w of end.waves) expect(w.gain).toBeCloseTo(0, 3)
    expect(end.reveal).toBeGreaterThan(1.3)
    expect(portalBuildFrame(BUILD_SECONDS, particles)).toBeNull()
  })

  it("scatters particles deterministically from a seed", () => {
    expect(createParticles(3, 10)).toEqual(createParticles(3, 10))
    expect(createParticles(3, 10)).not.toEqual(createParticles(4, 10))
  })
})

describe("createPortalBuild", () => {
  it("advances by the time it is given, so a paused tab pauses the build", () => {
    const step = createPortalBuild(1)
    expect(step(0)).not.toBeNull()
    expect(step(BUILD_SECONDS / 2)).not.toBeNull()
    expect(step(BUILD_SECONDS / 2 - 0.01)).not.toBeNull()
    expect(step(0.02)).toBeNull()
    // Once built it stays built.
    expect(step(0)).toBeNull()
  })
})
