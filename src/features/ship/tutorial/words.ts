import type { By } from "./hands"
import { stepNumber, STEPS, type Lesson, type Step } from "./lesson"

/** What each step asks for, in the words of whoever flies: with the keys, or with a finger. */
const ASKS: Record<By, Record<Step, string>> = {
  keys: {
    fly: "Vuela y gira con W, A, S y D, o con las flechas.",
    boost: "Acelera: mantén Ctrl, o pulsa W dos veces y no la sueltes.",
    drift: "Derrapa: mantén Shift mientras giras.",
    shoot: "Rompe una roca: apúntale con la nave y dispara con Espacio.",
    enter: "Entra en una estrella: quédate encima, o pulsa Enter.",
  },
  touch: {
    fly: "Arrastra el dedo para volar.",
    boost: "Estira más el dedo para acelerar.",
    drift: "Con el dedo estirado, cambia de rumbo de golpe y derrapa.",
    shoot: "Rompe una roca: tócala hasta que se abra.",
    enter: "Entra en una estrella: quédate encima.",
  },
}
/** What it answers when that is done. */
export const WELL: Record<Step, string> = { fly: "Eso es.", boost: "¡Qué rápida!", drift: "¡Buen derrape!", shoot: "¡Rota!", enter: "¡Dentro!" }
export const END = "Toca la nave para soltarla, y otra vez para cambiarla o repetir el tutorial."

export const asks = ({ at }: Lesson, by: By) => (at === "end" ? END : ASKS[by][at])
export const howFar = (lesson: Lesson) => `${stepNumber(lesson)} de ${STEPS.length}`
/** The same for who hears it: one message for each step. */
export const lessonSays = (lesson: Lesson, by: By) => (lesson.at === "end" ? END : `Tutorial, ${howFar(lesson)}. ${asks(lesson, by)}`)
