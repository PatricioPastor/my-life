import { describe, expect, it } from "vitest"
import {
  SKY_UNIFORM_SLOTS, SKY_VERTEX, buildCellFragment, buildScreenFragment, buildSkyFragment, uniformName,
} from "./shaders"

const count = (haystack: string, needle: string) => haystack.split(needle).length - 1

describe("uniformName", () => {
  it("prefixes with u and capitalizes", () => {
    expect(uniformName("dotMin")).toBe("uDotMin")
    expect(uniformName("starColor")).toBe("uStarColor")
  })
})

describe("buildSkyFragment", () => {
  const src = buildSkyFragment(SKY_UNIFORM_SLOTS)

  it("is a GLSL ES 3.00 program with a main()", () => {
    expect(src.startsWith("#version 300 es")).toBe(true)
    expect(src).toContain("void main()")
    expect(SKY_VERTEX.startsWith("#version 300 es")).toBe(true)
  })

  it("declares every tunable uniform exactly once with the right type", () => {
    for (const [key, kind] of SKY_UNIFORM_SLOTS) {
      const decl = `uniform ${kind === "f" ? "float" : "vec3"} ${uniformName(key)};`
      expect(count(src, decl), decl).toBe(1)
    }
  })

  it("declares the fixed uniforms the renderer feeds", () => {
    const fixed = [
      "uRes",
      "uDpr",
      "uTime",
      "uPointer",
      "uStir",
      "uRing",
      "uGas",
      "uLook",
      "uSparkCount",
      "uSpark",
      "uSparkB",
      "uRipple",
      "uPlanet",
    ]
    for (const u of fixed) {
      expect(src, u).toMatch(new RegExp(`uniform \\w+ ${u}(\\[\\d+\\])?;`))
    }
  })

  it("keeps the ripple falloff free of pow() on a negative base", () => {
    expect(src).toContain("exp(-q * q)")
    expect(src).toContain("crossMask")
  })

  it("picks the sparkle tint by exact palette index, never by blending", () => {
    expect(src).toContain("vec3 starTint(float idx)")
    expect(src).toContain("vec3 tint = starTint(b.x);")
  })

  it("feeds the four star tints as their own uniform array, decoupled from the gas ramp", () => {
    expect(src).toContain("uniform vec3 uStarTints[4];")
    const body = src.slice(src.indexOf("vec3 starTint(float idx)"), src.indexOf("vec2 shift("))
    expect(body).toContain("uStarTints[")
    expect(body).not.toContain("mix(")
    expect(body).not.toContain("uFilm")
    expect(src).toContain("starTint(floor(h2 * 4.0))")
  })

  it("parts the film around each sparkle instead of brightening it", () => {
    const film = src.slice(src.indexOf("vec2 film("), src.indexOf("vec2 planetFilm("))
    expect(film).toContain("light *= 1.0 - min(exp(-(dist * dist) / (halo * halo))")
    expect(film).not.toContain("light +=")
  })

  it("draws the sparkle cores porcelain, with the facet tint on spikes and glow", () => {
    expect(src).toContain("col = mix(col, uStarColor, disc *")
    expect(src).not.toContain("col = mix(col, tint, disc);")
    expect(src).toContain("col += tint * glow")
  })

  it("takes the anchor count as a uniform instead of assuming the first four sparkles", () => {
    expect(src).toMatch(/uniform int uAnchorCount;/)
    expect(src).toContain("float anchor = i < uAnchorCount ? 1.0 : 0.0;")
    expect(src).not.toMatch(/i < 4/)
  })

  it("declares the focus uniforms", () => {
    expect(src).toMatch(/uniform int uFocusIndex;/)
    for (const u of ["uFocusAmount", "uFocusTime", "uFocusMotion"]) {
      expect(src, u).toMatch(new RegExp(`uniform float ${u};`))
    }
    expect(src).toMatch(/uniform vec4 uFocusFx;/)
    expect(src).toMatch(/uniform vec4 uFocusArms;/)
  })

  it("dims only the film with the focus amount, leaving stars and sparkles alone", () => {
    const film = src.slice(src.indexOf("vec2 film("), src.indexOf("vec2 planetFilm("))
    expect(film).toContain("light *= (1.0 - 0.4 * uFocusAmount)")
    expect(src.slice(src.indexOf("vec2 planetFilm("))).not.toContain("0.4 * uFocusAmount")
  })

  it("reveals only the focused anchor, with orbiting particles driven by the focus clock", () => {
    const main = src.slice(src.indexOf("void main()"))
    expect(main).toContain("i == uFocusIndex")
    expect(main).toContain("uFocusTime")
    expect(main).toContain("uFocusMotion")
    expect(main).toContain("focusParticles(")
  })

  it("declares the orb uniforms the renderer feeds", () => {
    expect(src).toMatch(/uniform vec4 uOrb;/)
    expect(src).toMatch(/uniform vec3 uOrbColor;/)
    expect(src).toMatch(/uniform float uOrbFringe;/)
  })

  it("paints the orb as a halftone glow: soft per-channel falloff, a chromatic rim, no hard disc", () => {
    const main = src.slice(src.indexOf("void main()"))
    const orb = main.slice(main.indexOf("uOrb.w"), main.indexOf("vec2 vu ="))
    expect(orb).toContain("dith")
    expect(orb).toContain("uDotMin")
    expect(orb).toContain("uOrbFringe")
    expect(orb).toContain("exp(")
    expect(orb).not.toContain("step(dist")
    // Drawn after the stars and sparkles, before the vignette, so it shares the sky's finish.
    expect(main.indexOf("uOrb.w")).toBeGreaterThan(main.indexOf("focusParticles(css"))
    expect(main.indexOf("uOrb.w")).toBeLessThan(main.indexOf("uVignette"))
  })

  it("declares the lens uniform: peek, lens radius, shield radius and shield amount", () => {
    expect(src).toMatch(/uniform vec4 uOrbLens;/)
  })

  it("holds the hand and the film back around a peeking orb, so nothing bright behind it dulls it", () => {
    const film = src.slice(src.indexOf("vec2 film("), src.indexOf("vec2 planetFilm("))
    expect(film).toContain("float shield = uOrbLens.w *")
    expect(film).toContain("pushed(pos, shield)")
    expect(film).toMatch(/float near = .*\(1\.0 - shield\)/)
    expect(film).toContain("(1.0 - 0.8 * shield)")
  })

  it("draws the lens as a smooth sphere of its own: void, round motes, two tiny orbs, a fresnel rim and a specular", () => {
    const main = src.slice(src.indexOf("void main()"))
    const lens = main.slice(main.indexOf("uOrbLens.x"), main.indexOf("vec2 vu ="))
    for (const part of ["fresnel", "specular", "motes", "tiny orbs", "uOrbFringe", "uOrbColor"]) {
      expect(lens, part).toContain(part)
    }
    // The preview is blended by the peek and clipped to the lens disc.
    expect(lens).toContain("uOrbLens.y")
    expect(lens).toMatch(/mix\(col, lensCol/)
    // The dimension inside is not halftoned: no ordered dither or dot mask in the lens block.
    const inside = lens.slice(lens.indexOf("lensCol"))
    expect(inside).not.toContain("dith")
    expect(inside).not.toContain("dotMask")
  })

  it("costs nothing when the orb is hidden", () => {
    expect(src).toMatch(/if \(uOrb\.w > 0\.001\)/)
  })

  it("has no duplicate slot names", () => {
    const names = SKY_UNIFORM_SLOTS.map(([k]) => k)
    expect(new Set(names).size).toBe(names.length)
  })
})

describe("the two-pass sky", () => {
  const cells = buildCellFragment()
  const screen = buildScreenFragment()
  const single = buildSkyFragment()

  it("works the film out only in the cell pass, never per screen pixel", () => {
    expect(count(cells, ": film(cellC, resCss)")).toBe(1)
    for (const costly of ["film(", "vnoise(", "swell("]) expect(screen, costly).not.toContain(costly)
    expect(screen).toContain("texelFetch(uCells")
  })

  it("carries the cells in an integer format, exact enough and core in WebGL2", () => {
    expect(screen).toContain("uniform highp usampler2D uCells;")
    expect(cells).toContain("out uvec2 frag;")
    expect(cells).toContain("look.phase * 2048.0")
    expect(screen).toContain("float(t & 65535u) / 2048.0")
  })

  it("shares its code with the single pass, so the fallback cannot drift from it", () => {
    const body = (src: string, from: string, to: string) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)))
    expect(body(cells, "vec2 film(", "uvec2 writeCell(").trim()).toBe(body(single, "vec2 film(", "// What the film leaves in the dark").trim())
    expect(body(screen, "vec3 veil(", "// Erratic pixel motes")).toBe(body(single, "vec3 veil(", "// Erratic pixel motes"))
    expect(body(screen, "vec3 starAcc", "frag =")).toBe(body(single, "vec3 starAcc", "frag ="))
  })

  it("leaves most pixels with one read: only where a band crosses it reads the three cells beside, and only dust looks for dust", () => {
    const main = screen.slice(screen.indexOf("void main()"))
    expect(count(main, "readCell(")).toBe(1)
    expect(count(main, "readFilm(")).toBe(3)
    expect(main.indexOf("if (look.band && look.light > 0.0) {")).toBeLessThan(main.indexOf("readFilm("))
    expect(main).toContain("if (look.dust) for (int l = 0; l < 3; l++) {")
    expect(cells).toContain("dusty(a, l) || dusty(b, l) ||")
  })

  it("works out per cell which sparkles reach it, always counting the focused one", () => {
    const near = cells.slice(cells.indexOf("uint sparksNear("), cells.indexOf("Cell cellLook("))
    expect(near).toContain("i == uFocusIndex ||")
    expect(near).toContain("onRay ||")
    expect(screen).not.toContain("sparksNear(")
  })

  it("draws at a pixel only the sparkles that reach its cell", () => {
    const loop = screen.slice(screen.indexOf("if (look.sparks != 0u)"), screen.indexOf("float age"))
    expect(loop).toContain("(look.sparks & (1u << uint(i))) == 0u) continue;")
  })

  it("skips a star's clearing in the film once it is far", () => {
    expect(cells).toMatch(/if \(dist > [\d.]+ \* halo\) continue;/)
  })
})

describe("the pan in the shaders", () => {
  const cells = buildCellFragment()
  const screen = buildScreenFragment()
  const single = buildSkyFragment()

  it("moves the whole picture as one: grid, gas, stars, sparkles and orb share one moved position", () => {
    for (const src of [screen, single]) expect(src).toContain("vec2 css = gl_FragCoord.xy / uDpr - uPan;")
    // Nothing after it goes back to the screen's own position but the vignette, which belongs to the screen.
    const main = screen.slice(screen.indexOf("vec2 css ="))
    expect(main.split("gl_FragCoord").length - 1).toBe(2)
    expect(main).toContain("vec2 vu = gl_FragCoord.xy / uRes - 0.5;")
  })

  it("reads the cell the first pass drew for that place of the sky", () => {
    expect(cells).toContain("cellLook(floor(gl_FragCoord.xy) + uCellFrom, uRes / uDpr)")
    expect(screen).toContain("Cell look = readCell(cell);")
    expect(screen).toContain("texelFetch(uCells, ivec2(cell - uCellFrom), 0)")
    expect(single).toContain("cellLook(cell, resCss)")
  })
})

describe("the bands of the film", () => {
  const cells = buildCellFragment()
  const screen = buildScreenFragment()

  it("go from white to light blue, green and pink, always in that order", () => {
    expect(screen).toContain("uStarTints[s < 0.36 ? 0 : s < 0.62 ? 1 : 2]")
    expect(screen).toContain("mix(uStarTints[0], uStarTints[3],")
  })

  it("are only ever moved, by the hand, a ring or a shot: none of them adds a contour of its own", () => {
    const film = cells.slice(cells.indexOf("vec2 film("), cells.indexOf("vec2 planetFilm("))
    const counted = film.slice(film.indexOf("float level ="))
    expect(film).toContain("vec2 uv = (pos - push.xy - 0.5 * resCss) / minSide;")
    for (const touch of ["push", "near", "uStir", "uRing", "uRipple"]) expect(counted, touch).not.toContain(touch)
  })

  it("part around the planet, which is drawn with the same ones", () => {
    expect(cells).toContain("light *= smoothstep(planet.z + PLANET_ROOM,")
    expect(count(screen, "veil(phase, lit, steep, at,")).toBe(2)
  })
})
