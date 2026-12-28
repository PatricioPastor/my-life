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
      "uPointerOn",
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

  it("carves a dark halo around each sparkle instead of brightening the gas under it", () => {
    const field = src.slice(src.indexOf("vec3 field("), src.indexOf("void main()"))
    expect(field).not.toContain("d += exp(-dist")
    expect(field).toContain("float clear = exp(-(dist * dist)")
    expect(field).toContain("d -= clear;")
    expect(field).toContain("clamp(d, 0.0, 1.0)")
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

  it("dims only the gas with the focus amount, leaving stars and sparkles alone", () => {
    const field = src.slice(src.indexOf("vec3 field("), src.indexOf("void main()"))
    expect(field).toContain("1.0 - 0.4 * uFocusAmount")
    expect(field.indexOf("gasDim")).toBeLessThan(field.indexOf("d -= clear;"))
    const main = src.slice(src.indexOf("void main()"))
    expect(main).not.toContain("gasDim")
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

  it("holds the cursor light and the gas back around a peeking orb, so no bright backdrop dulls it", () => {
    const field = src.slice(src.indexOf("vec3 field("), src.indexOf("void main()"))
    // The lamp is attenuated by the orb's shield before it lights or pushes the gas.
    expect(field).toContain("uOrbLens.w")
    expect(field.indexOf("uOrbLens.w")).toBeLessThan(field.indexOf("float lamp"))
    expect(field).toMatch(/lamp \*= 1\.0 - /)
    // The shield never touches the star halos or the focus dim: those are added separately.
    expect(field.indexOf("lamp *=")).toBeLessThan(field.indexOf("gasDim"))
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

  it("runs the field only in the cell pass, never per screen pixel", () => {
    expect(count(cells, "= field(")).toBe(1)
    expect(screen).not.toContain("field(")
    expect(screen).not.toContain("fbm(")
    expect(screen).toContain("texelFetch(uCells")
  })

  it("carries the cells in an integer format, exact enough and core in WebGL2", () => {
    expect(screen).toContain("uniform highp usampler2D uCells;")
    expect(cells).toContain("out uvec4 frag;")
    expect(cells).toContain("packHalf2x16(")
    expect(screen).toContain("unpackHalf2x16(")
  })

  it("shares its code with the single pass, so the fallback cannot drift from it", () => {
    const body = (src: string, from: string, to: string) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)))
    expect(body(cells, "vec3 field(", "uvec4 writeCell(").trim()).toBe(body(single, "vec3 field(", "// One stroke of a character").trim())
    expect(body(screen, "vec3 starAcc", "frag =")).toBe(body(single, "vec3 starAcc", "frag ="))
  })

  it("works out per cell which sparkles reach it, always counting the focused one", () => {
    const near = cells.slice(cells.indexOf("uint sparksNear("), cells.indexOf("CellLook cellLook("))
    expect(near).toContain("i == uFocusIndex ||")
    expect(near).toContain("onRay ||")
    expect(screen).not.toContain("sparksNear(")
  })

  it("draws at a pixel only the sparkles that reach its cell", () => {
    const loop = screen.slice(screen.indexOf("if (look.sparks != 0u)"), screen.indexOf("float age"))
    expect(loop).toContain("(look.sparks & (1u << uint(i))) == 0u) continue;")
  })

  it("skips a star's clearing in the gas once it is far", () => {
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
    expect(screen).toContain(": cell) - uCellFrom))")
    expect(single).toContain("cellLook(cell, resCss)")
  })
})

describe("the film in the shaders", () => {
  const cells = buildCellFragment()
  const screen = buildScreenFragment()

  it("splits the light in OKLab, and only in the cell pass", () => {
    expect(count(cells, "vec3 filmLab(")).toBe(1)
    expect(count(cells, "vec3 srgbOf(")).toBe(1)
    expect(screen).not.toContain("filmLab(")
    expect(screen).not.toContain("srgbOf(")
  })

  it("costs the screen pass no texture read, and the field no octave", () => {
    expect(count(screen, "texelFetch(")).toBe(1)
    expect(count(cells, "texelFetch(")).toBe(0)
    // Its declaration, the two of the warp, the gas, the zone's tone and the planet's surface.
    expect(count(cells, "fbm(")).toBe(6)
  })

  it("takes the hue from the gas itself, not from its dithered level, so neighbours never jump", () => {
    const look = cells.slice(cells.indexOf("CellLook cellLook("), cells.indexOf("uvec4 writeCell("))
    expect(look).toContain("float thick = g.x / uBody;")
    expect(look).toContain("filmLab(thick,")
    expect(cells).toContain("uniform float uBody;")
    expect(look).not.toMatch(/filmLab\([^)]*level/)
  })

  it("sends its colours already in OKLab", () => {
    for (const key of ["filmSkyColor", "filmLeafColor", "filmRoseColor", "filmPearlColor"]) {
      expect(SKY_UNIFORM_SLOTS.find(([k]) => k === key)?.[1], key).toBe("k")
    }
  })
})

describe("the textures of the gas", () => {
  it("carry the code of one texture only, chosen when the sky is built: the published one unless told otherwise", () => {
    for (const build of [buildCellFragment, buildScreenFragment, buildSkyFragment]) {
      expect(build()).toContain("const float TEXTURE = 0.0;")
      expect(build(undefined, 2)).toContain("const float TEXTURE = 2.0;")
      expect(build()).not.toContain("uniform float uTexture")
    }
  })

  it("take no light from the hand: it only moves the gas, and shows it for as long as it stirs", () => {
    const cells = buildCellFragment(undefined, 1)
    const hand = cells.slice(cells.indexOf("if (TEXTURE > 0.5) {"), cells.indexOf("float ring = 0.0;"))
    expect(hand).toContain("lamp = 0.0;")
    expect(hand).toContain("gNear = uStir.z * exp(")
  })

  it("read one texel a pixel and add no pass, like the halftone", () => {
    for (const texture of [1, 2, 3]) {
      expect(count(buildScreenFragment(undefined, texture), "texelFetch(")).toBe(1)
      expect(buildScreenFragment(undefined, texture)).not.toContain("vnoise(")
    }
  })
})
