/** The date and the title an entry opens on: the same while its text is on its way, so nothing moves when it arrives. */
export function EntryHeader({ id, title, dateLabel }: { id?: string; title: string; dateLabel: string }) {
  return (
    <header className="mb-8 md:mb-10">
      {dateLabel && <p className="m-0 mb-4 font-sans text-xs tracking-[0.06em] text-ink-muted">{dateLabel}</p>}
      <h1 id={id} tabIndex={-1} className="m-0 font-display text-[clamp(36px,5vw,64px)] leading-none font-black tracking-[-0.01em] break-words text-ink outline-none">
        {title}
      </h1>
    </header>
  )
}
