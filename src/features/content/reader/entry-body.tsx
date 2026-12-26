"use client"

import { Fragment, useCallback, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react"
import { cn } from "@/shared/lib/utils"
import type { ContentBlock, ContentDocument, InlineRun } from "../document"
import type { EntryLink } from "../entry"
import type { DeliveredAsset } from "../media/delivered"
import type { CarriedHandle } from "./audio-player"
import { announce, carriedBy, GLYPHS, segmentsOf, type Carried } from "./carried"
import { entryPath } from "./entry-path"
import { COLUMN } from "./margin-layout"
import { CarriedCard, followEntry, Media } from "./media"
import type { MarginLayout } from "./use-margin"

/** How the text around the phrases is set: an entry's own, or a case study's. */
export interface BodyLook {
  heading2: string
  heading3: string
  quote: string
  separator: string
  strong: string
}

export const ENTRY_LOOK: BodyLook = {
  heading2: "mt-4 text-[length:var(--type-3)] leading-[1.2]",
  heading3: "mt-2 text-[length:var(--type-2)] leading-[1.3]",
  quote: "border-l border-ink-faint pl-5 text-ink-muted",
  separator: "my-4 h-px border-0 bg-ink-faint",
  strong: "font-bold",
}

interface EntryBodyProps {
  body: ContentDocument
  assets: readonly DeliveredAsset[]
  links: Readonly<Record<string, EntryLink>>
  look: BodyLook
  /** Where the cards go beside the text; null when phrases open in the text. */
  margin?: MarginLayout | null
  /** Ids for the headings an index jumps to, by block. */
  anchors?: ReadonlyMap<number, string>
  onOpenEntry?: (id: string) => void
}

const IN_TEXT = "(min-width: 688px) 640px, calc(100vw - 48px)"
const IN_MARGIN = "300px"

/** What happens to the phrases of a block. Handed only to the blocks it concerns, so a hover redraws one of them. */
interface PhraseState {
  id: (annotation: string) => string
  carried: ReadonlyMap<string, Carried>
  wide: boolean
  /** Lit in the margin, or open in the text. */
  current: string | null
  onPress: (annotation: string) => void
  onLight: (annotation: string | null) => void
  onOpenEntry?: (id: string) => void
}

/**
 * The text of an entry, as the children of whatever column holds it. Each marked phrase's card comes right after its own
 * block in the document, in the margin or not, so the keyboard and a screen reader reach it from the phrase.
 */
export function EntryBody({ body, assets, links, look, margin = null, anchors, onOpenEntry }: EntryBodyProps) {
  const prefix = useId()
  const [open, setOpen] = useState<string | null>(null)
  const [lit, setLit] = useState<string | null>(null)
  const cards = useRef(new Map<string, CarriedHandle>())
  const carried = carriedBy(body, assets, links)
  const files = new Map(assets.map((asset) => [asset.id, asset]))
  const wide = margin !== null
  const tops = new Map(margin?.cards.map((card) => [card.id, card.top]))
  const current = wide ? lit : open

  const register = useCallback((id: string, handle: CarriedHandle | null) => {
    if (handle) cards.current.set(id, handle)
    else cards.current.delete(id)
  }, [])
  const state: PhraseState = {
    id: (annotation) => `${prefix}-${annotation}`,
    carried,
    wide,
    current: null,
    onPress: (annotation) => (wide ? cards.current.get(annotation)?.activate() : setOpen((now) => (now === annotation ? null : annotation))),
    onLight: setLit,
    onOpenEntry,
  }

  return (
    <>
      {body.blocks.map((block, i) => {
        const phrases = phrasesOf(block).filter((id) => carried.has(id))
        const mine = current !== null && phrases.includes(current) ? { ...state, current } : state
        return (
          <Fragment key={i}>
            <Block block={block} look={look} files={files} anchor={anchors?.get(i)} phrases={mine} />
            {phrases
              .filter((id) => wide || id === open)
              .map((id) => (
                <PhraseCard key={id} id={id} carried={carried.get(id)!} phrases={mine} margin={margin} top={tops.get(id) ?? 0} register={register} />
              ))}
          </Fragment>
        )
      })}
      {margin && <Hairlines margin={margin} lit={lit} />}
    </>
  )
}

interface PhraseCardProps {
  id: string
  carried: Carried
  phrases: PhraseState
  margin: MarginLayout | null
  top: number
  register: (id: string, handle: CarriedHandle | null) => void
}

/** What a phrase carries: beside it in the margin, or under its paragraph. */
function PhraseCard({ id, carried, phrases, margin, top, register }: PhraseCardProps) {
  const { onLight, onOpenEntry } = phrases
  return (
    <div
      id={phrases.id(id)}
      data-card={id}
      data-active={phrases.current === id ? "" : undefined}
      role="group"
      aria-label={announce(carried)}
      {...(margin
        ? {
            onMouseEnter: () => onLight(id),
            onMouseLeave: () => onLight(null),
            onFocus: () => onLight(id),
            onBlur: () => onLight(null),
            className: "absolute border-t border-ink-faint pt-3 transition-colors duration-200 data-active:border-signal",
            style: { top, left: COLUMN + margin.gap, width: margin.card },
          }
        : {
            className:
              "border-l border-signal py-1 pl-5 animate-in fade-in slide-in-from-top-1 duration-200 motion-reduce:animate-none",
          })}
    >
      <CarriedCard ref={(handle) => register(id, handle)} carried={carried} sizes={margin ? IN_MARGIN : IN_TEXT} onOpenEntry={onOpenEntry} />
    </div>
  )
}

const phrasesOf = (block: ContentBlock): string[] =>
  "content" in block ? segmentsOf(block.content).flatMap((s) => (s.annotation === undefined ? [] : [s.annotation])) : []

/** From the line of each phrase to its card, across the room between them, stepping down when the card had to. */
function Hairlines({ margin, lit }: { margin: MarginLayout; lit: string | null }) {
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute top-0 overflow-visible" style={{ left: COLUMN }} width={margin.gap} height={1} fill="none" shapeRendering="crispEdges">
      {margin.cards.map(({ id, phrase, top }, i) => {
        // Cards pushed down one after another step at different places, so their lines never run together.
        const step = margin.gap * (0.65 - 0.15 * (i % 3))
        return (
          <path
            key={id}
            data-hairline={id}
            data-active={lit === id ? "" : undefined}
            d={phrase === top ? `M0 ${phrase + 0.5}H${margin.gap}` : `M0 ${phrase + 0.5}H${step}V${top + 0.5}H${margin.gap}`}
            className="stroke-ink-faint transition-colors duration-200 data-active:stroke-signal"
          />
        )
      })}
    </svg>
  )
}

interface BlockProps {
  block: ContentBlock
  look: BodyLook
  files: ReadonlyMap<string, DeliveredAsset>
  anchor?: string
  phrases: PhraseState
}

function Block({ block, look, files, anchor, phrases }: BlockProps) {
  switch (block.type) {
    case "separator":
      return <hr className={look.separator} />
    case "image":
    case "video":
    case "audio": {
      const asset = files.get(block.assetId)
      return asset?.kind === block.type ? <Media type={block.type} asset={asset} caption={block.caption ?? asset.caption} sizes={IN_TEXT} /> : null
    }
    default: {
      // A blank line in the editor: the space between blocks already says it.
      if (block.content.length === 0) return null
      const text = <Runs runs={block.content} look={look} phrases={phrases} />
      if (block.type === "paragraph") return <p className="m-0 break-words whitespace-pre-line">{text}</p>
      if (block.type === "quote") return <blockquote className={cn("m-0 break-words whitespace-pre-line", look.quote)}>{text}</blockquote>
      const Heading = block.level === 2 ? "h2" : "h3"
      return (
        <Heading id={anchor} tabIndex={anchor ? -1 : undefined} className={cn("m-0 font-normal break-words", block.level === 2 ? look.heading2 : look.heading3)}>
          {text}
        </Heading>
      )
    }
  }
}

function Runs({ runs, look, phrases }: { runs: readonly InlineRun[]; look: BodyLook; phrases: PhraseState }): ReactNode {
  return segmentsOf(runs).map((segment, i) => {
    const text = segment.runs.map((run, j) => <Run key={j} run={run} look={look} />)
    const carried = segment.annotation === undefined ? undefined : phrases.carried.get(segment.annotation)
    if (!carried) return <Fragment key={i}>{text}</Fragment>
    return (
      <Phrase key={i} id={segment.annotation!} carried={carried} phrases={phrases}>
        {text}
      </Phrase>
    )
  })
}

function Run({ run, look }: { run: InlineRun; look: BodyLook }) {
  let node: ReactNode = run.text
  if (run.em) node = <em>{node}</em>
  if (run.strong) node = <strong className={look.strong}>{node}</strong>
  if (run.link === undefined) return node
  const apart = !/^mailto:/i.test(run.link)
  return (
    <a
      href={run.link}
      {...(apart && { target: "_blank", rel: "noopener noreferrer" })}
      className="text-ink underline decoration-ink-faint decoration-1 underline-offset-[5px] hover:decoration-ink focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-signal"
    >
      {node}
      {apart && <span className="sr-only"> (se abre en otra pestaña)</span>}
    </a>
  )
}

const PHRASE =
  "cursor-pointer text-ink underline decoration-signal decoration-1 underline-offset-[5px] transition-colors duration-160 hover:bg-ink/10 data-active:bg-ink/10 data-active:decoration-2 focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-signal"

/**
 * A marked phrase. It is an `a` even when it is a button: a `button` element is a box, and one inside a paragraph cannot
 * run over its lines as the words around it do. An entry beside the margin is a plain link, since its card already says
 * where it leads; in the text, the first press shows that.
 */
function Phrase({ id, carried, phrases, children }: { id: string; carried: Carried; phrases: PhraseState; children: ReactNode }) {
  const { wide, current } = phrases
  const active = current === id
  const card = phrases.id(id)
  const link = wide && carried.type === "entry" ? carried.link : null
  const press = (event: MouseEvent | KeyboardEvent) => {
    event.preventDefault()
    phrases.onPress(id)
  }
  return (
    <a
      data-phrase={id}
      data-active={active ? "" : undefined}
      className={PHRASE}
      {...(link
        ? { href: entryPath(link), "data-entry": link.id, onClick: (event: MouseEvent) => followEntry(event, link.id, phrases.onOpenEntry) }
        : {
            role: "button",
            href: `#${card}`,
            onClick: press,
            onKeyDown: (event: KeyboardEvent) => {
              if (event.key === " ") press(event)
            },
            "aria-controls": wide || active ? card : undefined,
            "aria-expanded": wide ? undefined : active,
          })}
      {...(wide && {
        onMouseEnter: () => phrases.onLight(id),
        onMouseLeave: () => phrases.onLight(null),
        onFocus: () => phrases.onLight(id),
        onBlur: () => phrases.onLight(null),
      })}
    >
      {children}
      <span className="sr-only">, {announce(carried)}</span>
      {/* Joined to the last word, so it never starts a line on its own. */}
      <span aria-hidden="true" className="ml-[3px] inline-block align-super font-mono text-[11px] leading-none text-signal no-underline">
        {"\u2060"}
        {GLYPHS[carried.type]}
      </span>
    </a>
  )
}
