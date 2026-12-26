// Client-safe port of the accounts feature. Server code lives in ./server (server-only).
export { signIn, signOut, signUp, useVisitor } from "./client/visitor-store"
export type { AuthError, AuthResult, Visitor } from "./client/visitor-store"
export { isValidUsername, normalizeUsername, USERNAME_MAX, USERNAME_MIN } from "./username"
