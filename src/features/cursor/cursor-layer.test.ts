import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { expect, it } from "vitest"

const root = join(process.cwd(), "src")

it("the reticle is drawn over every dialog, scrim and layer of the site", () => {
  const css = readFileSync(join(root, "app/globals.css"), "utf8")
  const reticle = Number(/^\.mc \{[^}]*z-index: (\d+)/m.exec(css)?.[1])
  const layers = readdirSync(join(root, "features"), { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".tsx") && !file.includes(".test."))
    .flatMap((file) => [...readFileSync(join(root, "features", file), "utf8").matchAll(/\bz-(?:\[(\d+)\]|(\d+)\b)/g)])
    .map((m) => Number(m[1] ?? m[2]))
  expect(layers.length).toBeGreaterThan(0)
  expect(reticle).toBeGreaterThan(Math.max(...layers))
})
