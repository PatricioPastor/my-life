/**
 * Static rules for `schema.prisma`, enforced by `schema-lint.test.ts`: the database is
 * snake_case, TypeScript stays camelCase, so every model and enum needs `@@map`, every
 * camelCase scalar field needs `@map`, and every mapped name must be snake_case. The owning side of a relation (the one
 * with `fields:`) must also say what a delete does to its rows (`onDelete`), so cascading is always a decision.
 * An `approval` or `isOwner` field must be required with a DB-side default only (`dbgenerated`): the engine then never sends it in an
 * INSERT, so the runtime role needs no grant to write it.
 */

const SNAKE_CASE = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/
/** What only the owner role writes on an account. */
const OWNER_ONLY_FIELDS = ["approval", "isOwner"]

interface Block {
  kind: "model" | "enum"
  name: string
  lines: string[]
}

function parseBlocks(source: string): Block[] {
  const blocks: Block[] = []
  let current: Block | undefined
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.replace(/\/\/.*$/, "").trim()
    const open = /^(model|enum)\s+(\w+)\s*\{$/.exec(line)
    if (open) {
      current = { kind: open[1] as Block["kind"], name: open[2], lines: [] }
    } else if (line === "}" && current) {
      blocks.push(current)
      current = undefined
    } else if (current && line) {
      current.lines.push(line)
    }
  }
  return blocks
}

/** Returns the list of rule violations in a Prisma schema; empty means compliant. */
export function lintPrismaSchema(source: string): string[] {
  const problems: string[] = []
  const blocks = parseBlocks(source)
  const modelNames = new Set(blocks.filter((b) => b.kind === "model").map((b) => b.name))
  const enumNames = new Set(blocks.filter((b) => b.kind === "enum").map((b) => b.name))

  for (const block of blocks) {
    const blockMap = block.lines
      .map((l) => /^@@map\("([^"]*)"\)/.exec(l)?.[1])
      .find((v) => v !== undefined)
    if (blockMap === undefined) problems.push(`${block.kind} ${block.name} has no @@map`)
    else if (!SNAKE_CASE.test(blockMap)) {
      problems.push(`${block.kind} ${block.name}: @@map "${blockMap}" is not snake_case`)
    }

    for (const line of block.lines) {
      if (line.startsWith("@@")) continue
      const mapped = /@map\("([^"]*)"\)/.exec(line)?.[1]
      const name = /^(\w+)/.exec(line)?.[1]
      if (!name) continue

      if (block.kind === "enum") {
        if (mapped === undefined && !SNAKE_CASE.test(name)) {
          problems.push(`enum ${block.name}: value ${name} needs a snake_case @map`)
        }
      } else {
        const type = /^\w+\s+(\w+)/.exec(line)?.[1] ?? ""
        // A field typed as another model is a relation: it has no column of its own.
        if (modelNames.has(type) && !enumNames.has(type)) {
          if (/@relation\([^)]*\bfields:/.test(line) && !/\bonDelete:/.test(line)) {
            problems.push(`model ${block.name}: relation ${name} needs an explicit onDelete`)
          }
          continue
        }
        if (mapped === undefined && !SNAKE_CASE.test(name)) {
          problems.push(`model ${block.name}: field ${name} needs a snake_case @map`)
        }
        if (OWNER_ONLY_FIELDS.includes(name) && !/^\w+\s+\w+\s.*@default\(dbgenerated\(/.test(line)) {
          problems.push(`model ${block.name}: ${name} needs a required type and @default(dbgenerated(...)), never a value the engine sends`)
        }
      }
      if (mapped !== undefined && !SNAKE_CASE.test(mapped)) {
        problems.push(`${block.kind} ${block.name}: @map "${mapped}" is not snake_case`)
      }
    }
  }

  return problems
}
