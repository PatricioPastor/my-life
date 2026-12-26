/** Owner-level roles the runtime must never connect as (they have BYPASSRLS on Neon). */
const FORBIDDEN_ROLES: ReadonlySet<string> = new Set(["neondb_owner", "postgres"])

/** The only role Better Auth may connect as (created by the auth_accounts migration). */
const AUTH_ROLE = "auth_user"

function usernameOf(connectionString: string | undefined): string | undefined {
  if (!connectionString) return undefined
  try {
    return decodeURIComponent(new URL(connectionString).username)
  } catch {
    return undefined
  }
}

/**
 * Pure guard: row-level security is only a boundary if the runtime connects as a restricted
 * role. Throws when DATABASE_URL uses an owner role or the same role as DIRECT_URL (the
 * migration owner). Error messages never include the connection string.
 */
export function assertRuntimeRole(databaseUrl: string, directUrl?: string): void {
  const runtimeUser = usernameOf(databaseUrl)
  if (!runtimeUser) {
    throw new Error("DATABASE_URL is not a valid connection URL with a username.")
  }
  if (FORBIDDEN_ROLES.has(runtimeUser)) {
    throw new Error(
      `DATABASE_URL must use the restricted app_user role, not the owner role "${runtimeUser}": the owner bypasses row-level security.`,
    )
  }
  if (runtimeUser === usernameOf(directUrl)) {
    throw new Error(
      "DATABASE_URL and DIRECT_URL use the same role: the runtime must not connect as the migration owner.",
    )
  }
}

/**
 * Pure guard for Better Auth's connection (AUTH_DATABASE_URL): the restricted `auth_user` role, never an owner role,
 * never the migration owner (DIRECT_URL) and never the app role (DATABASE_URL), so the memory code and the auth code
 * keep separate privileges. Error messages never include a connection string.
 */
export function assertAuthRole(authUrl: string, roles: { directUrl?: string; appUrl?: string }): void {
  const authUser = usernameOf(authUrl)
  if (!authUser) {
    throw new Error("AUTH_DATABASE_URL is not a valid connection URL with a username.")
  }
  if (FORBIDDEN_ROLES.has(authUser)) {
    throw new Error(
      `AUTH_DATABASE_URL must use the restricted auth_user role, not the owner role "${authUser}": the owner bypasses row-level security.`,
    )
  }
  if (authUser === usernameOf(roles.directUrl)) {
    throw new Error("AUTH_DATABASE_URL and DIRECT_URL use the same role: auth must not connect as the migration owner.")
  }
  if (authUser === usernameOf(roles.appUrl)) {
    throw new Error("AUTH_DATABASE_URL and DATABASE_URL use the same role: auth needs its own auth_user role.")
  }
  // The grants and policies are written for this one role: any other could have more privileges.
  if (authUser !== AUTH_ROLE) {
    throw new Error(`AUTH_DATABASE_URL must use the ${AUTH_ROLE} role.`)
  }
}
