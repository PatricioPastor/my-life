import { describe, expect, it } from "vitest"
import { FACETS } from "@/features/facets"
import { EVENT_NAMES, FACET_IDS, sanitizeProps } from "./events"

describe("sanitizeProps", () => {
  it("keeps only the allow-listed keys of an event", () => {
    expect(sanitizeProps("entry_opened", { facet: "now", index: 2, handle: "ana", note: "hi" })).toEqual({
      facet: "now",
      index: 2,
    })
  })

  it("drops every prop from events that carry none", () => {
    for (const name of ["incognito_entered", "sign_in_succeeded", "sign_up_succeeded", "access_requested", "onboarding_completed", "onboarding_skipped", "intro_replayed", "story_completed", "memory_orb_opened", "memory_orb_summoned", "memory_submitted", "memory_audio_recorded"] as const) {
      expect(sanitizeProps(name, { handle: "ana", facet: "now" })).toEqual({})
    }
  })

  it("records the orb being opened with no props at all", () => {
    expect(sanitizeProps("memory_orb_opened", {})).toEqual({})
    expect(sanitizeProps("memory_orb_opened", { handle: "ana", x: 0.4, facet: "now" })).toEqual({})
  })

  it("records the orb being summoned with no props at all", () => {
    expect(sanitizeProps("memory_orb_summoned", {})).toEqual({})
    expect(sanitizeProps("memory_orb_summoned", { x: 120, y: 300, key: "r", handle: "ana" })).toEqual({})
  })

  it("records a submitted memory with no props: never the caption, the date or the handle", () => {
    expect(sanitizeProps("memory_submitted", {})).toEqual({})
    expect(sanitizeProps("memory_submitted", { caption: "Una tarde", handle: "ana", date: "2024-03-12" })).toEqual({})
  })

  it("never lets a handle or free text through the facet slot", () => {
    expect(sanitizeProps("facet_opened", { facet: "ana.b" })).toEqual({})
    expect(sanitizeProps("facet_opened", { facet: "@ana" })).toEqual({})
    expect(sanitizeProps("entry_opened", { facet: "now", index: "ana" })).toEqual({ facet: "now" })
  })

  it("accepts only whole, small entry indexes", () => {
    expect(sanitizeProps("entry_opened", { facet: "now", index: 1.5 })).toEqual({ facet: "now" })
    expect(sanitizeProps("entry_opened", { facet: "now", index: -1 })).toEqual({ facet: "now" })
  })

  it("knows exactly the facets the site has", () => {
    expect([...FACET_IDS].sort()).toEqual(FACETS.map((f) => f.id).sort())
  })
})

describe("entry events", () => {
  it("has no event left from the Instagram gate, the fork or the hardware step", () => {
    for (const gone of ["gate_submitted", "gate_granted", "gate_denied", "path_chosen", "hw_accel_suggested"]) {
      expect(EVENT_NAMES).not.toContain(gone)
    }
  })

  it("records where the sign-in panel was opened from, and nothing else", () => {
    for (const source of ["portal", "star", "sky", "memories"]) {
      expect(sanitizeProps("sign_in_opened", { source, username: "ana" })).toEqual({ source })
    }
    expect(sanitizeProps("sign_in_opened", { source: "ana" })).toEqual({})
    expect(sanitizeProps("sign_in_opened", {})).toEqual({})
  })

  it.each(["sign_in_failed", "sign_up_failed"] as const)("records %s by error code only, never the username", (name) => {
    for (const error of ["invalid_credentials", "username_taken", "invalid_username", "weak_password", "rate_limited", "unavailable"]) {
      expect(sanitizeProps(name, { error, username: "ana", password: "x" })).toEqual({ error })
    }
    expect(sanitizeProps(name, { error: "ana" })).toEqual({})
  })

  it.each(["incognito_entered", "sign_in_succeeded", "sign_up_succeeded"] as const)("records %s with no props", (name) => {
    expect(sanitizeProps(name, { username: "ana", approval: "approved" })).toEqual({})
  })
})

describe("memory_audio_recorded", () => {
  it("is recorded with no props: never the audio, its length or the handle", () => {
    expect(sanitizeProps("memory_audio_recorded", {})).toEqual({})
    expect(sanitizeProps("memory_audio_recorded", { durationMs: 4200, handle: "ana", url: "blob:x" })).toEqual({})
  })
})

describe("sharing events", () => {
  it.each(["memory_shared", "shared_memory_opened"] as const)("records %s with no props: never the token, the memory or the url", (name) => {
    expect(sanitizeProps(name, {})).toEqual({})
    expect(sanitizeProps(name, { token: "abc.def", id: "11111111-1111-4111-8111-111111111111", url: "https://x/m/abc", handle: "ana" })).toEqual({})
  })
})

describe("sky_explored", () => {
  it("is recorded with no props: never where, how far or how", () => {
    expect(EVENT_NAMES).toContain("sky_explored")
    expect(sanitizeProps("sky_explored", { x: 120, y: -30, region: "far-left", pointerType: "touch", username: "ana" })).toEqual({})
  })
})

describe("ship events", () => {
  it("records taking the controls with no props", () => {
    expect(EVENT_NAMES).toContain("ship_boarded")
    expect(sanitizeProps("ship_boarded", { ship: "aro", x: 3, username: "ana" })).toEqual({})
  })

  it("records what kind of thing was entered, never which one", () => {
    for (const kind of ["star", "memories", "entry", "memory", "portal"]) {
      expect(sanitizeProps("ship_entered", { kind, id: "la-carta", facet: "now", username: "ana" })).toEqual({ kind })
    }
    expect(sanitizeProps("ship_entered", { kind: "la-carta" })).toEqual({})
  })
})
