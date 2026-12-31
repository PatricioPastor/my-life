/** What the tutorial asks for, one after another. Each one is passed by doing it. */
export const STEPS = ["fly", "boost", "drift", "shoot", "enter"] as const
export type Step = (typeof STEPS)[number]

export interface Lesson {
  at: Step | "end"
  done: readonly Step[]
  /** What it asks for has just been done: it says so for a moment before it goes on. */
  well: boolean
}

export const FIRST_LESSON: Lesson = { at: "fly", done: [], well: false }

/** These are never done by chance: before their turn they count too. */
const ANY_TIME: readonly Step[] = ["shoot", "enter"]

/** The visitor has done something. */
export function pass(lesson: Lesson, step: Step): Lesson {
  const asked = lesson.at === step
  if (lesson.done.includes(step) || !(asked || ANY_TIME.includes(step))) return lesson
  return { ...lesson, done: [...lesson.done, step], well: lesson.well || asked }
}

/** On to what has not been done yet, whether this was or not. */
export function next(lesson: Lesson): Lesson {
  if (lesson.at === "end") return lesson
  const at = STEPS.slice(STEPS.indexOf(lesson.at) + 1).find((step) => !lesson.done.includes(step)) ?? "end"
  return { ...lesson, at, well: false }
}

export const stepNumber = ({ at }: Lesson) => (at === "end" ? STEPS.length : STEPS.indexOf(at) + 1)
