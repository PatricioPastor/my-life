import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { readFileSync } from "node:fs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { AuthResult } from "../client/visitor-store"

const signIn = vi.fn<(input: { username: string; password: string }) => Promise<AuthResult>>()
const signUp = vi.fn<(input: { username: string; password: string }) => Promise<AuthResult>>()
vi.mock("../client/visitor-store", () => ({
  signIn: (input: { username: string; password: string }) => signIn(input),
  signUp: (input: { username: string; password: string }) => signUp(input),
}))
const track = vi.fn()
vi.mock("@/shared/analytics", () => ({ track: (...a: unknown[]) => track(...a) }))

import { SignInPanel, type SignInPanelProps } from "./sign-in-panel"

afterEach(() => {
  cleanup()
  signIn.mockReset()
  signUp.mockReset()
  track.mockReset()
})

function setup(over: Partial<SignInPanelProps> = {}) {
  const props: SignInPanelProps = { open: true, source: "portal", onClose: vi.fn(), onSignedIn: vi.fn(), ...over }
  const view = render(<SignInPanel {...props} />)
  return { props, view }
}

const dialog = () => screen.getByRole("dialog")
const username = () => screen.getByLabelText("Usuario") as HTMLInputElement
const password = () => screen.getByLabelText("Contraseña") as HTMLInputElement
const type = (el: HTMLInputElement, value: string) => fireEvent.change(el, { target: { value } })
const flush = () => act(async () => {})

describe("SignInPanel form", () => {
  it("is one named, modal dialog with a real form: two labelled fields, autocomplete and no autocapitalize", () => {
    setup()
    expect(dialog().getAttribute("aria-modal")).toBe("true")
    expect(screen.getByRole("heading", { name: "Iniciar sesión" })).toBeTruthy()
    expect(dialog().querySelector("form")).not.toBeNull()
    expect(username().getAttribute("autocomplete")).toBe("username")
    expect(username().getAttribute("autocapitalize")).toBe("none")
    expect(username().getAttribute("spellcheck")).toBe("false")
    expect(password().getAttribute("type")).toBe("password")
    expect(password().getAttribute("autocomplete")).toBe("current-password")
    // Only the two fields: no email.
    expect(dialog().querySelectorAll("input")).toHaveLength(2)
    // 16 px or more, so a phone never zooms into the field.
    for (const input of dialog().querySelectorAll("input")) expect(input.className).toContain("text-base")
  })

  it("focuses the username when it opens, and has a visible close button and Escape, both calling onClose", () => {
    const { props } = setup()
    expect(document.activeElement).toBe(username())
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    expect(props.onClose).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    expect(props.onClose).toHaveBeenCalledTimes(2)
  })

  it("gives the focus back to what had it once it closes", async () => {
    const opener = document.createElement("button")
    document.body.appendChild(opener)
    opener.focus()
    const { view, props } = setup()
    expect(document.activeElement).toBe(username())
    view.rerender(<SignInPanel {...props} open={false} />)
    // The focus scope hands the focus back on the next task.
    await act(() => new Promise((r) => setTimeout(r, 0)))
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })

  it("shows and hides the password with a toggle that says its state", () => {
    setup()
    const toggle = screen.getByRole("button", { name: "Mostrar contraseña" })
    expect(toggle.getAttribute("aria-pressed")).toBe("false")
    fireEvent.click(toggle)
    expect(password().getAttribute("type")).toBe("text")
    expect(screen.getByRole("button", { name: "Mostrar contraseña" }).getAttribute("aria-pressed")).toBe("true")
  })

  it("switches to Crear cuenta keeping the username, with a new-password field and the approval notice", () => {
    setup()
    type(username(), "ana")
    type(password(), "secreto1")
    expect(screen.queryByText(/Apruebo cada cuenta/)).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Crear cuenta" }))
    expect(screen.getByRole("heading", { name: "Crear cuenta" })).toBeTruthy()
    expect(username().value).toBe("ana")
    expect(password().getAttribute("autocomplete")).toBe("new-password")
    const notice = screen.getByText(/Apruebo cada cuenta/)
    expect(notice.textContent).toContain("recuerdos")
    expect(notice.textContent).toContain("Instagram")
    fireEvent.click(screen.getByRole("button", { name: "Ya tengo cuenta" }))
    expect(screen.getByRole("heading", { name: "Iniciar sesión" })).toBeTruthy()
    expect(username().value).toBe("ana")
  })
})

describe("SignInPanel submit", () => {
  it("signs in on Enter (a real submit) and hands over the visitor once", async () => {
    signIn.mockResolvedValue({ ok: true, visitor: { status: "approved", username: "ana" } })
    const { props } = setup()
    type(username(), "ana")
    type(password(), "secreto1")
    fireEvent.submit(password().form!)
    await flush()
    expect(signIn).toHaveBeenCalledWith({ username: "ana", password: "secreto1" })
    expect(props.onSignedIn).toHaveBeenCalledWith({ status: "approved", username: "ana" })
    expect(signUp).not.toHaveBeenCalled()
  })

  it("creates the account in Crear cuenta mode", async () => {
    signUp.mockResolvedValue({ ok: true, visitor: { status: "pending", username: "ana" } })
    const { props } = setup()
    fireEvent.click(screen.getByRole("button", { name: "Crear cuenta" }))
    type(username(), "ana")
    type(password(), "secreto12")
    fireEvent.submit(password().form!)
    await flush()
    expect(signUp).toHaveBeenCalledWith({ username: "ana", password: "secreto12" })
    expect(props.onSignedIn).toHaveBeenCalledWith({ status: "pending", username: "ana" })
  })

  it("refuses a second submit while the first is in flight", async () => {
    let resolve!: (r: AuthResult) => void
    signIn.mockReturnValue(new Promise((r) => (resolve = r)))
    setup()
    type(username(), "ana")
    type(password(), "secreto1")
    fireEvent.submit(password().form!)
    fireEvent.submit(password().form!)
    expect(signIn).toHaveBeenCalledTimes(1)
    expect((screen.getByRole("button", { name: "Entrando…" }) as HTMLButtonElement).disabled).toBe(true)
    await act(async () => resolve({ ok: false, error: "invalid_credentials" }))
    expect((screen.getByRole("button", { name: "Entrar" }) as HTMLButtonElement).disabled).toBe(false)
  })

  it.each([
    ["invalid_credentials", "Usuario o contraseña incorrectos."],
    ["username_taken", "Ese usuario ya existe. Prueba con otro o inicia sesión."],
    ["invalid_username", "El usuario lleva de 3 a 30 letras, números, puntos o guiones bajos, con al menos una letra o un número."],
    ["weak_password", "La contraseña necesita al menos 8 caracteres."],
    ["rate_limited", "Demasiados intentos. Espera un momento y vuelve a probar."],
    ["unavailable", "Las cuentas no están disponibles ahora. Prueba más tarde."],
  ] as const)("says %s in plain Spanish, keeps what was typed and stays open", async (error, copy) => {
    signIn.mockResolvedValue({ ok: false, error })
    const { props } = setup()
    type(username(), "ana")
    type(password(), "secreto1")
    fireEvent.submit(password().form!)
    await flush()
    expect(screen.getByRole("alert").textContent).toBe(copy)
    expect(username().value).toBe("ana")
    expect(password().value).toBe("secreto1")
    expect(props.onSignedIn).not.toHaveBeenCalled()
    expect(dialog()).toBeTruthy()
  })
})

describe("SignInPanel analytics", () => {
  beforeEach(() => {
    signIn.mockResolvedValue({ ok: false, error: "invalid_credentials" })
    signUp.mockResolvedValue({ ok: true, visitor: { status: "pending", username: "ana" } })
  })

  it("reports the opening with its source, and outcomes by code, never the username", async () => {
    setup({ source: "star" })
    expect(track.mock.calls).toEqual([["sign_in_opened", { source: "star" }]])
    type(username(), "ana")
    type(password(), "secreto1")
    fireEvent.submit(password().form!)
    await flush()
    fireEvent.click(screen.getByRole("button", { name: "Crear cuenta" }))
    fireEvent.submit(password().form!)
    await flush()
    expect(track.mock.calls).toEqual([
      ["sign_in_opened", { source: "star" }],
      ["sign_in_failed", { error: "invalid_credentials" }],
      ["sign_up_succeeded"],
    ])
    expect(JSON.stringify(track.mock.calls)).not.toContain("ana")
  })

  it("reports nothing while closed", () => {
    setup({ open: false })
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(track).not.toHaveBeenCalled()
  })
})

describe("SignInPanel over the portal", () => {
  const css = readFileSync("src/app/globals.css", "utf8")
  const rule = (selector: string) => {
    const from = css.indexOf(`${selector} {`)
    expect(from, selector).toBeGreaterThan(-1)
    return css.slice(from, css.indexOf("\n  }", from))
  }
  type Rgb = [number, number, number]
  const rgba = (text: string) => {
    const m = /rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/.exec(text)!
    return { rgb: [Number(m[1]), Number(m[2]), Number(m[3])] as Rgb, alpha: Number(m[4]) }
  }
  const over = (top: { rgb: Rgb; alpha: number }, under: Rgb) => top.rgb.map((c, i) => c * top.alpha + under[i]! * (1 - top.alpha)) as Rgb
  const luminance = (rgb: Rgb) => {
    const [r, g, b] = rgb.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
  }
  const contrast = (a: Rgb, b: Rgb) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (hi! + 0.05) / (lo! + 0.05)
  }

  it("lets the portal show through its scrim, lighter than over the sky", () => {
    setup({ source: "portal" })
    const scrim = document.querySelector(".signin-scrim") as HTMLElement
    expect(scrim.dataset.source).toBe("portal")
    const portal = rgba(rule('.signin-scrim[data-source="portal"]')).alpha
    expect(portal).toBeLessThanOrEqual(0.5)
    expect(rgba(rule(".signin-scrim")).alpha).toBeGreaterThan(portal)
  })

  it("keeps every text of the panel at AA over the brightest thing the portal can draw behind it", () => {
    const panel = rule(".signin-panel")
    // The first layer is on top: its glows, then the ground that nearly closes it.
    const layers = [...panel.matchAll(/rgba\([^)]*\)/g)].map((m) => rgba(m[0]))
    const base = layers.findIndex((layer) => layer.alpha > 0.9)
    expect(base).toBeGreaterThan(0)
    const behind = over(rgba(rule('.signin-scrim[data-source="portal"]')), [255, 255, 255])
    const ground = layers.slice(0, base + 1).reduceRight((under, layer) => over(layer, under), behind)
    const tokens = rule(".signin")
    const muted = over(rgba(/--ink-muted: (rgba[^;]*)/.exec(tokens)![1]!), ground)
    for (const [name, ink] of [["ink", [251, 254, 249]], ["muted", muted], ["signal", [255, 198, 0]]] as [string, Rgb][]) {
      expect(contrast(ink, ground), name).toBeGreaterThanOrEqual(4.5)
    }
  })
})
