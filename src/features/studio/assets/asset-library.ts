import type { DescribeAssetResult, LoadAssetsResult, ReaderAsset } from "@/features/content"
import type { DeliveredAsset } from "@/features/content/media/delivered"
import { deliverAssets } from "@/features/content/media/delivery/deliver-assets"

/** A file the editor can show. `fresh`: uploaded a moment ago, so Cloudinary may still be making what a player asks for. */
export interface KnownAsset {
  asset: DeliveredAsset
  fresh: boolean
}
export type AssetsView = ReadonlyMap<string, KnownAsset | "missing">

interface LibraryDeps {
  load: (ids: string[]) => Promise<LoadAssetsResult>
  describe: (id: string, alt: string) => Promise<DescribeAssetResult>
}

/** The files the open entry uses, and the ones a paste or another version brings in. */
export class AssetLibrary {
  private known: Map<string, KnownAsset | "missing">
  private readonly listeners = new Set<() => void>()
  private readonly asking = new Set<string>()
  private waiting: string[] = []

  constructor(assets: readonly ReaderAsset[], private readonly deps: LibraryDeps) {
    this.known = new Map(deliverAssets({ assets }).map((asset) => [asset.id, { asset, fresh: false }]))
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  readonly getSnapshot = (): AssetsView => this.known

  private put(entries: Iterable<[string, KnownAsset | "missing"]>) {
    this.known = new Map([...this.known, ...entries])
    for (const listener of this.listeners) listener()
  }

  add(asset: ReaderAsset) {
    this.put([[asset.id, { asset: deliverAssets({ assets: [asset] })[0]!, fresh: true }]])
  }

  /** Asks the server for a file nobody told it about. Those asked for at the same time go together. */
  ensure(id: string) {
    if (this.known.has(id) || this.asking.has(id)) return
    this.asking.add(id)
    this.waiting.push(id)
    if (this.waiting.length === 1) queueMicrotask(() => void this.fetch())
  }

  private async fetch() {
    const ids = this.waiting
    this.waiting = []
    const result = await this.deps.load(ids).catch(() => null)
    for (const id of ids) this.asking.delete(id)
    if (!result?.ok) return
    const found = new Map(deliverAssets({ assets: result.assets }).map((asset) => [asset.id, asset]))
    this.put(ids.map((id) => [id, found.has(id) ? { asset: found.get(id)!, fresh: false } : "missing"]))
  }

  /** What an image shows. False when the server did not take it. */
  async describe(id: string, alt: string): Promise<boolean> {
    const result = await this.deps.describe(id, alt).catch(() => null)
    const known = this.known.get(id)
    if (!result?.ok || !known || known === "missing") return false
    this.put([[id, { ...known, asset: { ...known.asset, alt: alt.trim() } }]])
    return true
  }
}
