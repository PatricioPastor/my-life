import Link from "next/link"
import { BAR_CONTROL, BAR_RIGHT, BAR_TOP } from "@/shared/lib/top-bar"

/** The owner's way into the studio, at the other end of the bar: "Escribir" in a star's place, "Editar" on an entry. */
export function OwnerLink({ href, children }: { href: string; children: string }) {
  return (
    <div className={`rise absolute ${BAR_TOP} ${BAR_RIGHT}`}>
      {/* The studio is heavy, and most visits of its owner's are to read. */}
      <Link href={href} prefetch={false} data-magnetic="light" data-cursor-label={children} className={BAR_CONTROL}>
        {children}
      </Link>
    </div>
  )
}
