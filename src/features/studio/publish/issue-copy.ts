import type { ContentDocument, PublishIssue } from "@/features/content"

/** What stops an entry from being published, one line for each thing, saying what to do about it. */

const REQUIRED: Record<PublishIssue["field"], string> = {
  title: "Falta el título.",
  slug: "Falta la dirección: el título no da ninguna.",
  summary: "Falta el resumen.",
  role: "Falta el rol.",
  period: "Falta el período.",
  stack: "Faltan las tecnologías.",
  logo: "Falta el logo.",
  mark: "Falta el símbolo.",
  body: "Falta el texto.",
}
const INVALID: Partial<Record<PublishIssue["field"], string>> = {
  slug: "La dirección lleva minúsculas, números y guiones entre palabras.",
  stack: "Cada categoría lleva un nombre y al menos una tecnología, sin repetir ninguna.",
  logo: "El logo es la ruta a un SVG, como /projects/voltaicco/logo.svg.",
  mark: "El símbolo es la ruta a un SVG, como /projects/voltaicco/mark.svg.",
}
const KIND = { image: "Una imagen", video: "Un video", audio: "Un audio" } as const

/** The words of the phrase that carries this asset or entry. */
function phraseWith(body: ContentDocument, id: string): string | null {
  const annotation = Object.entries(body.annotations).find(([, a]) => (a.type === "entry" ? a.entryId : a.assetId) === id)?.[0]
  if (!annotation) return null
  return body.blocks
    .flatMap((block) => ("content" in block ? block.content : []))
    .filter((run) => run.annotation === annotation)
    .map((run) => run.text)
    .join("")
}

export function issueLine({ field, code, id = "" }: PublishIssue, body: ContentDocument): string {
  if (code === "required") return REQUIRED[field]
  if (code === "invalid") return INVALID[field] ?? REQUIRED[field]
  const block = body.blocks.find((item) => "assetId" in item && item.assetId === id)
  if (code !== "entry_missing" && block && "assetId" in block) return `${KIND[block.type]} del texto ya no existe. Quítalo o súbelo otra vez.`
  const phrase = phraseWith(body, id)
  return code === "entry_missing" ? `«${phrase ?? ""}» lleva a una entrada que ya no existe.` : `Lo que acompaña a «${phrase ?? ""}» ya no existe.`
}
