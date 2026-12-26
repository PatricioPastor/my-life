/** Whether a video or an audio can be played yet: Cloudinary makes what the player asks for in the background. */
export type Readiness = "ready" | "processing" | "unavailable"

/** About ten minutes in all. After that, the page has to be opened again. */
const WAITS_MS = [5000, 10_000, 20_000, 30_000, ...Array<number>(18).fill(30_000)]

/** One cheap look: its first byte. */
export async function probeAsset(url: string, fetchFn: typeof fetch = fetch, signal?: AbortSignal): Promise<Readiness> {
  try {
    const response = await fetchFn(url, { headers: { Range: "bytes=0-0" }, cache: "no-store", signal })
    void response.body?.cancel().catch(() => {})
    if (response.ok) return "ready"
    return response.status === 503 && response.headers.get("x-asset-state") === "processing" ? "processing" : "unavailable"
  } catch {
    return "unavailable"
  }
}

/** Looks now, and again later while it is being made. Returns how to stop. */
export function watchAsset(url: string, onState: (state: Readiness) => void, fetchFn: typeof fetch = fetch): () => void {
  const abort = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const look = async (attempt: number) => {
    const state = await probeAsset(url, fetchFn, abort.signal)
    if (abort.signal.aborted) return
    const again = state === "processing" && attempt < WAITS_MS.length
    onState(state === "processing" && !again ? "unavailable" : state)
    if (again) timer = setTimeout(() => void look(attempt + 1), WAITS_MS[attempt])
  }
  void look(0)
  return () => {
    abort.abort()
    clearTimeout(timer)
  }
}
