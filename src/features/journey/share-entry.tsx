import { useState } from "react"
import { copyToClipboard } from "@/features/auth"

/** Copies an entry's address. Where the clipboard cannot be used, it shows the address to copy by hand. */
export function ShareEntry({ path, restricted }: { path: string; restricted: boolean }) {
  const [copied, setCopied] = useState<boolean | null>(null)
  const address = `${window.location.origin}${path}`
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-ink-faint pt-4 font-serif text-base leading-snug text-ink-muted">
      <button
        type="button"
        onClick={() => void copyToClipboard(address).then(setCopied)}
        data-magnetic="light"
        data-cursor-label="Copiar enlace"
        className="press flex h-12 items-center font-sans text-xs tracking-[0.08em] text-ink-muted hover:text-ink"
      >
        Copiar enlace
      </button>
      <span role="status" className="min-w-0 break-all">
        {copied === true && (restricted ? "Copiado. Solo lo abre quien tiene una cuenta aprobada." : "Copiado.")}
        {copied === false && address}
      </span>
    </div>
  )
}
