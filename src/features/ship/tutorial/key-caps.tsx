import type { ReactNode } from "react"
import type { Step } from "./lesson"

/** One key: what is written on it, and the codes of the keys that light it. The first one is its name. */
interface Cap {
  codes: readonly string[]
  face: ReactNode
}
const arrow = (turn: number) => (
  <svg width="8" height="8" viewBox="0 0 8 8" fill="currentColor" style={{ rotate: `${turn}deg` }}>
    <path d="M1 0h2v2h2v1h2v2h-2v1h-2v2h-2z" />
  </svg>
)
const letter = (face: string): Cap => ({ codes: [`Key${face}`], face })
const CAPS: Record<Step, readonly (readonly Cap[])[]> = {
  fly: [
    [letter("W"), letter("A"), letter("S"), letter("D")],
    [
      { codes: ["ArrowUp"], face: arrow(-90) }, { codes: ["ArrowLeft"], face: arrow(180) },
      { codes: ["ArrowDown"], face: arrow(90) }, { codes: ["ArrowRight"], face: arrow(0) },
    ],
  ],
  boost: [[{ codes: ["ControlLeft", "ControlRight"], face: "Ctrl" }]],
  drift: [[{ codes: ["ShiftLeft", "ShiftRight"], face: "Shift" }], [letter("A"), letter("D")]],
  shoot: [[{ codes: ["Space"], face: "Espacio" }]],
  enter: [[{ codes: ["Enter"], face: "Enter" }]],
}

/** The keys a step is about, drawn as keys: those that are down are lit. For the eyes only, the sentence names them. */
export function KeyCaps({ step, held }: { step: Step; held: readonly string[] }) {
  return (
    <p aria-hidden="true" className="lesson-keys">
      {CAPS[step].map((group, i) => (
        <span key={i}>
          {group.map(({ codes, face }) => (
            <kbd key={codes[0]} data-key={codes[0]} data-down={codes.some((code) => held.includes(code)) ? "" : undefined}>
              {face}
            </kbd>
          ))}
        </span>
      ))}
    </p>
  )
}
