import { GlyphPortal } from "@/features/ship"
import { BAR_CONTROL, BAR_LEFT, BAR_TOP } from "@/shared/lib/top-bar"

interface BackButtonProps {
  label: string
  /** Tooltip the magnetic cursor shows, for example "Volver al universo". */
  hint: string
  onClick: () => void
  /** The visitor is flying: the way back is also a portal to fly into. */
  portal?: boolean
}

export function BackButton({ label, hint, onClick, portal = false }: BackButtonProps) {
  return (
    <div data-ship-back className={`rise absolute flex items-center ${BAR_TOP} ${BAR_LEFT}`}>
      <button type="button" onClick={onClick} data-magnetic="light" data-cursor-label={hint} className={BAR_CONTROL}>
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <path d="M9 2L4 7l5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
        </svg>
        {/* The title of an entry can be long: it gives way before the bar's other end does. */}
        <span className="max-w-[min(28rem,40vw)] truncate md:max-w-[min(28rem,55vw)]">{label}</span>
      </button>
      {portal && <GlyphPortal />}
    </div>
  )
}
