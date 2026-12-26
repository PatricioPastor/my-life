/**
 * Static rules for SQL migrations, enforced by `migration-lint.test.ts`:
 *  - every created table has ENABLE and FORCE ROW LEVEL SECURITY and at least one policy;
 *  - every created identifier (table, column, type, index) is snake_case, including columns added or renamed later
 *    and renamed constraints;
 *  - row-level security is never turned off or un-forced, and a policy is never dropped (replace it in one step with
 *    ALTER POLICY: a table left without its policy is default-deny, which breaks the code that is live);
 *  - nothing is granted to PUBLIC, app_user never gets DELETE or ALL, UPDATE only per column (never on an identity
 *    column, never on memories), and no INSERT grant covers a column the database fills itself (id, status, created_at);
 *  - a SECURITY DEFINER function pins its search_path and has EXECUTE revoked from PUBLIC;
 *  - the auth tables (Better Auth's, reached only by auth_user) have a narrow, named allowance: auth_user may insert
 *    the id and created_at Better Auth generates, and DELETE sessions, verifications and rate limits. Nothing on them
 *    is ever granted to app_user, their policies are (and stay, through ALTER POLICY) TO auth_user only, and `approval`
 *    and `is_owner` are never granted for write;
 *  - auth_user gets nothing on the memory and content tables, and no role is ever made a member of another;
 *  - the content tables' policies are TO app_user only, and every policy that writes, and every one on the drafts, has
 *    exactly the owner setting as its condition; app_user may update the status of an entry (publish, archive);
 *  - no grant covers every table at once (`ON ALL TABLES IN SCHEMA`, `ALTER DEFAULT PRIVILEGES`).
 * `_prisma_migrations` is created by Prisma itself and is exempt from the table rules.
 */

export const SNAKE_CASE = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/

/** Columns the runtime role must never write: the database fills them. */
const DB_FILLED_COLUMNS = ["id", "status", "created_at"]
const FORBIDDEN_PRIVILEGES = /\b(DELETE|ALL|TRUNCATE|REFERENCES|TRIGGER)\b/i
/** Columns that say which row it is or who owns it: a column-level UPDATE never covers them. */
const IMMUTABLE_COLUMNS = ["id", "handle", "memory_id", "entry_id", "facet", "status", "created_at"]
/** The one table whose status the app itself changes, behind an owner-only policy: publishing and archiving. */
const STATUS_UPDATE_TABLES = ["content_entries"]
/** Tables app_user can never update, not even one column. */
const NEVER_UPDATED_TABLES = ["memories"]

/** Better Auth's tables. Only auth_user reaches them. */
const AUTH_TABLES = ["users", "sessions", "accounts", "verifications", "rate_limits"]
const AUTH_ROLE = "auth_user"
/** What the owner writes. Drafts are the owner's alone, to read too. */
const CONTENT_TABLES = ["content_entries", "content_drafts", "content_assets"]
const DRAFTS_TABLE = "content_drafts"
const APP_ROLE = "app_user"
/** The only condition a content policy that writes, or that reads a draft, may have (compared without spaces). */
const OWNER_CONDITION = "current_setting('app.owner',true)='on'"
/** The memory and content tables. Only app_user reaches them. */
const APP_TABLES = ["memories", "memory_views", ...CONTENT_TABLES]
/** The allowance for the auth tables: Better Auth generates these itself, so auth_user inserts them. */
const AUTH_GENERATED_COLUMNS = ["id", "created_at"]
/** Auth tables whose rows Better Auth removes (sign-out, consumed tokens, pruned counters). */
const AUTH_DELETE_TABLES = ["sessions", "verifications", "rate_limits"]
/** Only the owner changes whether an account is let in, and which one is the owner's. */
const OWNER_ONLY_COLUMNS = ["approval", "is_owner"]
const OWNER_ONLY_TABLE = "users"

/** `CREATE FUNCTION name(...) ... $tag$ body $tag$ ...;`: the name, what comes before the body, the tag, what follows it. */
const FUNCTION =
  /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:"?public"?\s*\.\s*)?"?([A-Za-z_]\w*)"?([^$]*)\$([A-Za-z_]*)\$[\s\S]*?\$\3\$([^;]*);/gi

const PRISMA_TABLE = "_prisma_migrations"
/** The schema in front of a name, quoted or not: `public.users`, `"public"."users"`. */
const SCHEMA = String.raw`(?:"?public"?\s*\.\s*)?`
const IDENT = String.raw`${SCHEMA}"?([A-Za-z_][A-Za-z0-9_]*)"?`
/** A policy's name and the table it is on, then the rest of the statement. */
const POLICY = new RegExp(String.raw`\b(CREATE|ALTER)\s+POLICY\s+(?:"[^"]+"|\w+)\s+ON\s+((?:"?\w+"?\s*\.\s*)?"?\w+"?)([\s\S]*)$`, "i")

function stripComments(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, "")
}

/** The table a reference names, as PostgreSQL resolves it: without its schema, and lowercase unless quoted. */
function tableName(reference: string): string {
  const last = reference.replace(/^\s*TABLE\s+/i, "").split(".").at(-1)!.trim()
  return last.startsWith('"') ? last.replace(/"/g, "") : last.toLowerCase()
}

/** The roles of a `TO a, b` list, without the options that may follow it. */
function roleNames(list: string): string[] {
  return list
    .replace(/\s+(WITH\s+(GRANT|ADMIN|INHERIT|SET)\b|GRANTED\s+BY\b)[\s\S]*$/i, "")
    .split(",")
    .map((r) => r.trim().replace(/^GROUP\s+/i, "").replace(/"/g, "").toLowerCase())
}

/** Body of a `CREATE TABLE name ( ... );` block: the text between the outer parentheses. */
function tableBody(sql: string, from: number): string {
  const open = sql.indexOf("(", from)
  let depth = 0
  for (let i = open; i < sql.length; i++) {
    if (sql[i] === "(") depth++
    else if (sql[i] === ")" && --depth === 0) return sql.slice(open + 1, i)
  }
  return sql.slice(open + 1)
}

/** Splits a table body on top-level commas. */
function splitDefinitions(body: string): string[] {
  const parts: string[] = []
  let depth = 0
  let current = ""
  for (const ch of body) {
    if (ch === "(") depth++
    if (ch === ")") depth--
    if (ch === "," && depth === 0) {
      parts.push(current)
      current = ""
    } else current += ch
  }
  parts.push(current)
  return parts.map((p) => p.trim()).filter(Boolean)
}

function checkSnake(kind: string, name: string, problems: string[]) {
  if (!SNAKE_CASE.test(name)) problems.push(`${kind} "${name}" is not snake_case`)
}

/** The column names of a grant's list, as PostgreSQL reads them: an unquoted name is folded to lower case. */
function columnsOf(list: string): string[] {
  return list.split(",").map((c) => {
    const name = c.trim()
    return name.startsWith('"') ? name.replace(/"/g, "") : name.toLowerCase()
  })
}

/** The conditions of a policy: the text inside the parentheses of each USING and WITH CHECK, without spaces. */
function policyConditions(rest: string): string[] {
  return [...rest.matchAll(/\b(?:USING|WITH\s+CHECK)\s*(?=\()/gi)].map((m) => {
    let inside = tableBody(rest, m.index + m[0].length).replace(/\s+/g, "")
    // One more pair of parentheses around the whole condition changes nothing.
    while (inside.startsWith("(") && tableBody(inside, 0) === inside.slice(1, -1)) inside = inside.slice(1, -1)
    return inside
  })
}

/** Returns the list of rule violations in a migration; empty means compliant. */
export function lintMigration(rawSql: string): string[] {
  const sql = stripComments(rawSql)
  const problems: string[] = []

  for (const m of sql.matchAll(new RegExp(String.raw`CREATE\s+TYPE\s+${IDENT}`, "gi"))) {
    checkSnake("type", m[1], problems)
  }

  for (const m of sql.matchAll(
    new RegExp(String.raw`CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?${IDENT}`, "gi"),
  )) {
    checkSnake("index", m[1], problems)
  }

  for (const m of sql.matchAll(
    new RegExp(String.raw`CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?${IDENT}`, "gi"),
  )) {
    const table = m[1]
    if (table === PRISMA_TABLE) continue

    checkSnake("table", table, problems)

    for (const def of splitDefinitions(tableBody(sql, m.index + m[0].length - 1))) {
      if (/^(CONSTRAINT|PRIMARY|UNIQUE|FOREIGN|CHECK)\b/i.test(def)) continue
      const column = /^"?([A-Za-z_][A-Za-z0-9_]*)"?/.exec(def)?.[1]
      if (column) checkSnake(`column of ${table}`, column, problems)
    }

    const on = String.raw`ALTER\s+TABLE\s+(?:ONLY\s+)?${SCHEMA}"?${table}"?\s+`
    for (const action of ["ENABLE", "FORCE"]) {
      if (!new RegExp(`${on}${action}\\s+ROW\\s+LEVEL\\s+SECURITY`, "i").test(sql)) {
        problems.push(`table "${table}" is missing ${action} ROW LEVEL SECURITY`)
      }
    }
    if (!new RegExp(String.raw`CREATE\s+POLICY\s+\S+\s+ON\s+${SCHEMA}"?${table}"?\s`, "i").test(sql)) {
      problems.push(`table "${table}" has no CREATE POLICY`)
    }
  }

  for (const statement of sql.split(";")) {
    const policy = POLICY.exec(statement)
    if (!policy) continue
    const table = tableName(policy[2])
    const role = AUTH_TABLES.includes(table) ? AUTH_ROLE : CONTENT_TABLES.includes(table) ? APP_ROLE : null
    if (role === null || /^\s*RENAME\b/i.test(policy[3])) continue
    if (role === APP_ROLE) {
      const command = /\bFOR\s+(\w+)/i.exec(policy[3].split(/\bUSING\b|\bWITH\s+CHECK\b/i)[0])?.[1].toUpperCase()
      // ALTER POLICY does not say its command: only a policy named *_select counts as one that reads.
      const reads = policy[1].toUpperCase() === "CREATE" ? command === "SELECT" : /\bPOLICY\s+"?\w+_select\b/i.test(statement)
      const ownerOnly = table === DRAFTS_TABLE || !reads
      const conditions = policyConditions(policy[3])
      if (ownerOnly && !(conditions.length > 0 && conditions.every((c) => c === OWNER_CONDITION))) {
        problems.push(`a policy that writes "${table}", or reads a draft, must have only current_setting('app.owner', true) = 'on' as its condition`)
      }
    }
    // The role list comes before the conditions; a TO inside a condition is not it.
    const roles = /\bTO\s+([\s\S]+)$/i.exec(policy[3].split(/\bUSING\b|\bWITH\s+CHECK\b/i)[0])?.[1]
    // ALTER POLICY without TO keeps the roles it had; CREATE POLICY without TO means PUBLIC.
    if (roles === undefined && policy[1].toUpperCase() === "ALTER") continue
    const list = roles === undefined ? [] : roleNames(roles)
    if (list.length !== 1 || list[0] !== role) {
      problems.push(`a policy on the ${role === AUTH_ROLE ? "auth" : "content"} table "${table}" must be TO ${role} only`)
    }
  }

  for (const m of sql.matchAll(/ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?"?([A-Za-z_][A-Za-z0-9_]*)"?/gi)) {
    checkSnake("added column", m[1], problems)
  }

  for (const m of sql.matchAll(/RENAME\s+COLUMN\s+"?[A-Za-z_][A-Za-z0-9_]*"?\s+TO\s+"?([A-Za-z_][A-Za-z0-9_]*)"?/gi)) {
    checkSnake("renamed column", m[1], problems)
  }

  for (const m of sql.matchAll(/RENAME\s+CONSTRAINT\s+"?[A-Za-z_][A-Za-z0-9_]*"?\s+TO\s+"?([A-Za-z_][A-Za-z0-9_]*)"?/gi)) {
    checkSnake("renamed constraint", m[1], problems)
  }

  for (const m of sql.matchAll(/ALTER\s+TABLE\s+[^;]*?\b(DISABLE|NO\s+FORCE)\s+ROW\s+LEVEL\s+SECURITY/gi)) {
    problems.push(`${m[1].toUpperCase().replace(/\s+/g, " ")} ROW LEVEL SECURITY is not allowed`)
  }

  // A grant on every table (now or by default) would reach the auth tables and memories at once: grant per table.
  if (/\bON\s+ALL\s+(TABLES|SEQUENCES|FUNCTIONS)\s+IN\s+SCHEMA\b/i.test(sql)) {
    problems.push("GRANT ... ON ALL TABLES IN SCHEMA is not allowed: grant per table")
  }
  if (/\bALTER\s+DEFAULT\s+PRIVILEGES\b/i.test(sql)) {
    problems.push("ALTER DEFAULT PRIVILEGES is not allowed: grant per table")
  }

  if (/\bDROP\s+POLICY\b/i.test(sql)) {
    problems.push("DROP POLICY is not allowed: replace the policy with ALTER POLICY so the table is never left without it")
  }

  for (const statement of sql.split(";")) {
    // Anywhere in the statement, so a grant inside a DO block counts; REVOKE (even of a grant option) takes away.
    if (/\bREVOKE\b/i.test(statement)) continue
    if (
      /\bALTER\s+GROUP\s+\S+\s+ADD\s+USER\b/i.test(statement) ||
      /\bCREATE\s+(?:ROLE|USER|GROUP)\s+\S+[\s\S]*\b(?:ROLE|GROUP|ADMIN|USER)\b/i.test(statement) ||
      /\bGRANT\s+(?:(?!\bON\b)[\s\S])+?\s+TO\s/i.test(statement)
    ) {
      problems.push("role membership is not allowed: a member inherits everything the other role can do")
      continue
    }
    const grant = /\bGRANT\s+([\s\S]+?)\s+ON\s+([\s\S]+?)\s+TO\s+([\s\S]+)$/i.exec(statement)
    if (!grant) continue
    const privileges = grant[1]
    const roles = roleNames(grant[3])
    if (roles.includes("public")) problems.push("a GRANT to PUBLIC is not allowed")
    // Every table in `ON a, b`, so a second table cannot slip past the checks.
    const tables = grant[2].split(",").map(tableName)
    const authTables = tables.filter((t) => AUTH_TABLES.includes(t))
    const onlyAuthRole = roles.length > 0 && roles.every((r) => r === AUTH_ROLE)
    for (const authTable of authTables) {
      if (!onlyAuthRole) problems.push(`the auth table "${authTable}" is granted only to ${AUTH_ROLE}, never to app_user or PUBLIC`)
    }
    for (const table of tables) {
      if (APP_TABLES.includes(table) && roles.includes(AUTH_ROLE)) problems.push(`${AUTH_ROLE} must not get anything on "${table}"`)
    }
    const tableWide = privileges.replace(/\([^)]*\)/g, "")
    // The named allowance: auth_user may DELETE rows Better Auth removes, on those tables only.
    const deleteAllowed =
      onlyAuthRole && tables.every((t) => AUTH_DELETE_TABLES.includes(t)) && !/\b(ALL|TRUNCATE|REFERENCES|TRIGGER)\b/i.test(tableWide)
    if (FORBIDDEN_PRIVILEGES.test(tableWide) && !deleteAllowed) {
      problems.push(`app_user must not get ${privileges.replace(/\s+/g, " ").trim()}`)
    }
    for (const write of privileges.matchAll(/\b(INSERT|UPDATE|ALL)\b(?:\s*\(([^)]*)\))?/gi)) {
      const columns = write[2] === undefined ? undefined : columnsOf(write[2])
      for (const column of OWNER_ONLY_COLUMNS) {
        if (columns ? columns.includes(column) : tables.includes(OWNER_ONLY_TABLE)) {
          problems.push(`${write[1].toUpperCase()} must never cover "${column}": only the owner changes it`)
        }
      }
    }
    const generatedAllowed = onlyAuthRole && authTables.length > 0 && authTables.length === tables.length
    for (const update of privileges.matchAll(/\bUPDATE\b(?:\s*\(([^)]*)\))?/gi)) {
      if (update[1] === undefined) {
        problems.push(`app_user must not get table-wide UPDATE on ${tables.join(", ")}: grant it per column`)
        continue
      }
      for (const table of tables) {
        if (NEVER_UPDATED_TABLES.includes(table)) problems.push(`app_user must not get UPDATE on ${table}`)
      }
      for (const column of columnsOf(update[1])) {
        if (column === "status" && tables.every((t) => STATUS_UPDATE_TABLES.includes(t))) continue
        if (IMMUTABLE_COLUMNS.includes(column)) problems.push(`UPDATE grant includes "${column}", which never changes`)
      }
    }
    const insertColumns = /INSERT\s*\(([^)]*)\)/i.exec(privileges)?.[1] ?? ""
    for (const column of columnsOf(insertColumns)) {
      if (generatedAllowed && AUTH_GENERATED_COLUMNS.includes(column)) continue
      if (DB_FILLED_COLUMNS.includes(column)) problems.push(`INSERT grant includes "${column}", which the database fills`)
    }
  }

  for (const m of sql.matchAll(FUNCTION)) {
    const [, name, head, , tail] = m
    // The attributes sit before the body (`LANGUAGE ... SECURITY DEFINER AS $$`) or after it.
    const attributes = `${head} ${tail}`
    if (!/\bSECURITY\s+DEFINER\b/i.test(attributes)) continue
    if (!/\bSET\s+search_path\s*(?:=|TO)\s*\S/i.test(attributes)) {
      problems.push(`SECURITY DEFINER function "${name}" must SET search_path`)
    }
    const revoke = new RegExp(
      String.raw`REVOKE\s+(?:ALL|EXECUTE)(?:\s+PRIVILEGES)?\s+ON\s+FUNCTION\s+${SCHEMA}"?${name}"?[^;]*\bFROM\s+PUBLIC\b`,
      "i",
    )
    if (!revoke.test(sql)) problems.push(`SECURITY DEFINER function "${name}" needs REVOKE EXECUTE ... FROM PUBLIC`)
  }

  return problems
}
