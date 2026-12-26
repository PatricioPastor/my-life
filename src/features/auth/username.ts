/**
 * Account usernames keep the Instagram handle format: lowercase `[a-z0-9._]`, no `@`, here 3 to 30 characters with at
 * least one letter or digit. The username is the `app.handle` of the visitor's memories. The `users_username_format`
 * CHECK in the auth migration enforces the same rule. Client-safe.
 */
export const USERNAME_MIN = 3
export const USERNAME_MAX = 30
/** Shared by the server (Better Auth) and the client check before asking. */
export const MIN_PASSWORD_LENGTH = 8
const USERNAME_PATTERN = /^[a-z0-9._]*[a-z0-9][a-z0-9._]*$/

/** Drops spaces and a leading `@` and lowercases, without capping: a too-long username is refused, never silently cut. */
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
