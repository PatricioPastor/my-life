/**
 * Whether the ship is the visitor's without asking. It is until they let go of it or open its cabin: from then on, and for
 * as long as the page lives, it is only theirs when they choose to pilot it.
 */
let asks = false

export const mustAsk = (): boolean => asks
export function setMustAsk(now: boolean): void {
  asks = now
}

export function forgetBoardingForTests(): void {
  asks = false
}
