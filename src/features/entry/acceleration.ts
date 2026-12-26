// The onboarding's hardware check, reused as is (its modules are not exported through onboarding/index.ts).
import { classifyRenderer, instructionsFor } from "@/features/onboarding/gpu"
import { probeRenderer } from "@/features/onboarding/gpu-probe"

/** "full" plays the whole portal build; "light" plays a cheaper one with a notice. */
export type Acceleration = "full" | "light"

/**
 * Whether the browser accelerates graphics, with the hardware step's reading: only a software renderer (or no
 * WebGL2) counts as off, a masked renderer is trusted, and Safari, which has no toggle to suggest, always passes.
 * Synchronous and cached after the first call: one throwaway WebGL2 context, no shader compiled.
 */
export function detectAcceleration(): Acceleration {
  if (instructionsFor(navigator.userAgent).browser === "safari") return "full"
  return classifyRenderer(probeRenderer()) === "software" ? "light" : "full"
}
