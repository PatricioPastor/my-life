import Link from "next/link"
import { BAR_BOTTOM, BAR_CONTROL, BAR_LEFT } from "@/shared/lib/top-bar"

/** Bottom-left way out of the work galaxy into the whole story at "/", on the bar's margin. */
export function StoryLink() {
  return (
    <div className={`rise absolute ${BAR_BOTTOM} ${BAR_LEFT}`}>
      <Link href="/" data-magnetic="light" data-cursor-label="Ver mi historia" className={BAR_CONTROL}>
        <span className="name-ground">Mi historia</span>
      </Link>
    </div>
  )
}
