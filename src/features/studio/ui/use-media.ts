import { useCallback, useSyncExternalStore } from "react"

/** Whether a media query holds, live. */
export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (notify: () => void) => {
      const media = typeof window.matchMedia === "function" ? window.matchMedia(query) : null
      media?.addEventListener("change", notify)
      return () => media?.removeEventListener("change", notify)
    },
    [query],
  )
  return useSyncExternalStore(subscribe, () => typeof window.matchMedia === "function" && window.matchMedia(query).matches, () => false)
}

/** Room for a toolbar with every action in one line. */
export const ROOMY = "(min-width: 760px)"
export const TOUCH = "(pointer: coarse)"
