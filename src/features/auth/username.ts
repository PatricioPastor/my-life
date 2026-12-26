/**
 * Account usernames keep the visitor handle format (src/features/gate/handle.ts): lowercase `[a-z0-9._]`, no `@`, here
 * 3 to 30 characters. The username is the `app.handle` of the visitor's memories. Client-safe.
 */
export const USERNAME_MIN = 3
export const USERNAME_MAX = 30
/** Shared by the server (Better Auth) and the client check before asking. */
export const MIN_PASSWORD_LENGTH = 8
const USERNAME_PATTERN = /^[a-z0-9._]+$/

/** Like `normalizeHandle`, without capping: a too-long username is refused, never silently cut. */
export function normalizeUsername(raw: unknown): string {
  return String(raw ?? "")
    .replace(/\s+/g, "")
    .replace(/^@+/, "")
    .toLowerCase()
}

/** True for an already normalized, valid username. */
export function isValidUsername(username: string): boolean {
  return username.length >= USERNAME_MIN && username.length <= USERNAME_MAX && USERNAME_PATTERN.test(username)
}
