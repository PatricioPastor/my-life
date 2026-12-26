import { useSyncExternalStore } from "react"

/** One value React can follow, changed from outside it. */
export interface Store<T> {
  subscribe: (listener: () => void) => () => void
  getSnapshot: () => T
}

export class Cell<T> implements Store<T> {
  private readonly listeners = new Set<() => void>()
  constructor(private value: T) {}
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  readonly getSnapshot = () => this.value
  set(value: T) {
    this.value = value
    for (const listener of this.listeners) listener()
  }
}

export const useStore = <T>(store: Store<T>): T => useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
