// Client-safe port of the accounts feature. Server code lives in ./server and ./session (server-only).
export { signIn, signOut, signUp, useVisitor } from "./client/visitor-store"
export type { AuthError, AuthResult, Visitor } from "./client/visitor-store"
export { isValidUsername, normalizeUsername, USERNAME_MAX, USERNAME_MIN } from "./username"
export { buildAccessRequest, copyToClipboard, OWNER_HANDLE } from "./access-request"
export { SignInPanel } from "./ui/sign-in-panel"
export type { SignInPanelProps, SignInSource } from "./ui/sign-in-panel"
