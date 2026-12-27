// The analytics vocabulary. Props are allow-listed per event so a username
// or any free text can never be attached, even through a cast.
export const FACET_IDS = ["stories", "writing", "projects", "now"] as const
export type FacetId = (typeof FACET_IDS)[number]
/** Where the sign-in panel was opened from: the portal, the memory star, the sky's account control or the memories. */
export const SIGN_IN_SOURCES = ["portal", "star", "sky", "memories"] as const
export type SignInSource = (typeof SIGN_IN_SOURCES)[number]
/** The accounts port's error codes (AuthError), the only detail a failed sign-in or sign-up carries. */
export const AUTH_ERROR_CODES = [
  "invalid_credentials",
  "username_taken",
  "invalid_username",
  "weak_password",
  "rate_limited",
  "unavailable",
] as const
export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[number]

const MAX_ENTRY_INDEX = 99

export interface EventProps {
  incognito_entered: Record<never, never>
  sign_in_opened: { source: SignInSource }
  sign_in_succeeded: Record<never, never>
  sign_in_failed: { error: AuthErrorCode }
  sign_up_succeeded: Record<never, never>
  sign_up_failed: { error: AuthErrorCode }
  access_requested: Record<never, never>
  onboarding_completed: Record<never, never>
  onboarding_skipped: Record<never, never>
  intro_replayed: Record<never, never>
  story_completed: Record<never, never>
  memory_orb_opened: Record<never, never>
  memory_orb_summoned: Record<never, never>
  memory_submitted: Record<never, never>
  memory_audio_recorded: Record<never, never>
  memory_shared: Record<never, never>
  shared_memory_opened: Record<never, never>
  /** The visitor moved the sky for the first time on this page: never where or how. */
  sky_explored: Record<never, never>
  facet_opened: { facet: FacetId }
  entry_opened: { facet: FacetId; index: number }
}

export type EventName = keyof EventProps

type Accepts = (value: unknown) => boolean

const isFacet: Accepts = (v) => typeof v === "string" && (FACET_IDS as readonly string[]).includes(v)
const isSource: Accepts = (v) => typeof v === "string" && (SIGN_IN_SOURCES as readonly string[]).includes(v)
const isAuthError: Accepts = (v) => typeof v === "string" && (AUTH_ERROR_CODES as readonly string[]).includes(v)
const isIndex: Accepts = (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_ENTRY_INDEX

const ALLOWED: Record<EventName, Record<string, Accepts>> = {
  incognito_entered: {},
  sign_in_opened: { source: isSource },
  sign_in_succeeded: {},
  sign_in_failed: { error: isAuthError },
  sign_up_succeeded: {},
  sign_up_failed: { error: isAuthError },
  access_requested: {},
  onboarding_completed: {},
  onboarding_skipped: {},
  intro_replayed: {},
  story_completed: {},
  memory_orb_opened: {},
  memory_orb_summoned: {},
  memory_submitted: {},
  memory_audio_recorded: {},
  memory_shared: {},
  shared_memory_opened: {},
  sky_explored: {},
  facet_opened: { facet: isFacet },
  entry_opened: { facet: isFacet, index: isIndex },
}

/** Every event the site can send. */
export const EVENT_NAMES = Object.keys(ALLOWED) as EventName[]

/** Keeps only allow-listed keys whose values pass their check; everything else is dropped. */
export function sanitizeProps(name: EventName, props: Record<string, unknown> = {}): Record<string, string | number> {
  const out: Record<string, string | number> = {}
  for (const [key, accepts] of Object.entries(ALLOWED[name])) {
    const value = props[key]
    if (accepts(value)) out[key] = value as string | number
  }
  return out
}
