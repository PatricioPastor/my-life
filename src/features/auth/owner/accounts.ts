/**
 * The owner's account commands (scripts/accounts/cli.ts runs them over DIRECT_URL, the owner role, which bypasses
 * row-level security). Kept apart from the thin CLI so they run against PGlite in tests.
 *
 * Runs under Node's type stripping too: erasable TypeScript only, and no relative imports (Node needs file
 * extensions, the app's TypeScript setup refuses them), so the username normalization is passed in.
 */
import { randomBytes } from "node:crypto"
import { hashPassword } from "better-auth/crypto"

export interface OwnerQueries {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>
}

export interface OwnerDb extends OwnerQueries {
  transaction<T>(fn: (tx: OwnerQueries) => Promise<T>): Promise<T>
}

export interface AccountsCommandDeps {
  db: OwnerDb
  out: (line: string) => void
  err: (line: string) => void
  /** normalizeUsername (src/features/auth/username.ts): a username is looked up as it is typed at sign-in. */
  normalize: (raw: string) => string
}

const USAGE = "Usage: accounts <list | approve <username> | reject <username> | reset-password <username> | make-owner <username> [--transfer]>"

/** 18 random bytes: a 24-character base64url password. */
function generatePassword(): string {
  return randomBytes(18).toString("base64url")
}

async function setApproval(db: OwnerDb, username: string, approval: "approved" | "rejected"): Promise<boolean> {
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `UPDATE users SET approval = $2::account_approval, updated_at = now() WHERE username = $1 RETURNING id`,
      [username, approval],
    )
    if (rows.length === 0) return false
    // A rejected account loses its sessions at once (currentVisitor would refuse it anyway).
    if (approval === "rejected") await tx.query(`DELETE FROM sessions WHERE user_id = $1`, [rows[0].id])
    return true
  })
}

async function resetPassword(db: OwnerDb, username: string): Promise<string | null> {
  const password = generatePassword()
  // Better Auth's own hash format (scrypt), the one sign-in verifies.
  const hash = await hashPassword(password)
  const done = await db.transaction(async (tx) => {
    const { rows } = await tx.query<{ user_id: string }>(
      `UPDATE accounts SET password = $2, updated_at = now()
       WHERE provider_id = 'credential' AND user_id = (SELECT id FROM users WHERE username = $1)
       RETURNING user_id`,
      [username, hash],
    )
    if (rows.length === 0) return false
    await tx.query(`DELETE FROM sessions WHERE user_id = $1`, [rows[0].user_id])
    return true
  })
  return done ? password : null
}

/**
 * Makes an approved account the owner, the one that may write the site's content. There is one owner at a time (a partial
 * unique index holds it too), and it only moves from one account to another with `--transfer`, in one transaction.
 */
async function makeOwner(deps: AccountsCommandDeps, username: string, transfer: boolean): Promise<number> {
  const change = await moveOwnership(deps.db, username, transfer).catch((error: unknown) => {
    // 23505, the unique index: somebody else became the owner while this one waited for the rows it had seen.
    if ((error as { code?: unknown } | null)?.code === "23505") return null
    throw error
  })
  if (!change) {
    deps.err("The owner changed while this was running. Nothing changed here: check with accounts:list, and try again if you still want to.")
    return 1
  }
  const { current, refused, done } = change
  // Said only once the transaction is committed.
  deps.out(`Current owner: ${current ?? "none"}.`)
  if (refused !== undefined) {
    deps.err(`${refused} Nothing changed.`)
    return 1
  }
  deps.out(done!)
  return 0
}

function moveOwnership(db: OwnerDb, username: string, transfer: boolean): Promise<{ current?: string; refused?: string; done?: string }> {
  return db.transaction(async (tx) => {
    // Both rows are locked, so a rejection or another transfer at the same time waits for this one.
    const { rows } = await tx.query<{ username: string; approval: string; is_owner: boolean }>(
      `SELECT username, approval::text AS approval, is_owner FROM users WHERE is_owner OR username = $1 FOR UPDATE`,
      [username],
    )
    const account = rows.find((row) => row.username === username)
    const current = rows.find((row) => row.is_owner)?.username
    if (!account) return { current, refused: `No account "${username}".` }
    if (account.approval !== "approved") {
      return { current, refused: `${username} is ${account.approval}: only an approved account can be the owner.` }
    }
    if (current === username) return { current, done: `${username} is already the owner. Nothing changed.` }
    if (current && !transfer) return { current, refused: "Ownership moves only with --transfer." }
    if (current) await tx.query(`UPDATE users SET is_owner = false, updated_at = now() WHERE username = $1`, [current])
    await tx.query(`UPDATE users SET is_owner = true, updated_at = now() WHERE username = $1`, [username])
    return { current, done: `${username} is now the owner.${current ? ` ${current} no longer is.` : ""}` }
  })
}

/** Runs one command; returns the exit code. An unknown username exits 1 and changes nothing. */
export async function runAccountsCommand(argv: readonly string[], deps: AccountsCommandDeps): Promise<number> {
  const [command, rawUsername, ...extra] = argv
  if (command === "list" && rawUsername === undefined) {
    const { rows } = await deps.db.query<{ username: string; approval: string; is_owner: boolean; created_at: Date | string }>(
      `SELECT username, approval::text AS approval, is_owner, created_at FROM users
       ORDER BY (approval = 'pending') DESC, created_at ASC, username ASC`,
    )
    for (const row of rows) {
      deps.out(`${row.username.padEnd(30)} ${row.approval.padEnd(8)} ${new Date(row.created_at).toISOString().slice(0, 10)}${row.is_owner ? " owner" : ""}`)
    }
    if (rows.length === 0) deps.out("No accounts yet.")
    return 0
  }

  if (command === "make-owner") {
    const args = argv.slice(1)
    const names = args.filter((arg) => arg !== "--transfer")
    if (names.length === 1 && !names[0].startsWith("-") && args.length - names.length <= 1) {
      return makeOwner(deps, deps.normalize(names[0]), names.length < args.length)
    }
  }

  const known = command === "approve" || command === "reject" || command === "reset-password"
  if (!known || rawUsername === undefined || extra.length > 0) {
    deps.err(USAGE)
    return 1
  }
  const username = deps.normalize(rawUsername)
  const notFound = () => {
    deps.err(`No account "${username}". Nothing changed.`)
    return 1
  }

  if (command === "reset-password") {
    const password = await resetPassword(deps.db, username)
    if (password === null) return notFound()
    deps.out(`New password for ${username} (shown once; their sessions were signed out): password: ${password}`)
    return 0
  }

  const approval = command === "approve" ? "approved" : "rejected"
  if (!(await setApproval(deps.db, username, approval))) return notFound()
  deps.out(`${username} is now ${approval}${approval === "rejected" ? " (sessions signed out)" : ""}.`)
  return 0
}
