"use client"

import { useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type Ref } from "react"
import { cn } from "@/shared/lib/utils"
import type { DeliveredAsset } from "../media/delivered"
import { timeLabel } from "./carried"
import { leaveTurn, takeTurn } from "./now-playing"

/** What a marked phrase can do with what it carries when it sits in the margin. */
export interface CarriedHandle {
  activate(): void
}

/**
 * The slider: a native range, 44 px tall to be pressed, drawn as a one-pixel line, yellow up to where the audio is, with
 * a square thumb.
 */
const SLIDER =
  "h-11 min-w-0 flex-1 cursor-pointer appearance-none bg-transparent focus-visible:outline-1 focus-visible:outline-signal " +
  "[&::-webkit-slider-runnable-track]:h-px [&::-webkit-slider-runnable-track]:bg-[linear-gradient(to_right,var(--signal)_var(--played),var(--ink-faint)_var(--played))] " +
  "[&::-webkit-slider-thumb]:-mt-[5px] [&::-webkit-slider-thumb]:size-[11px] [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-none [&::-webkit-slider-thumb]:bg-ink " +
  "[&::-moz-range-track]:h-px [&::-moz-range-track]:bg-ink-faint [&::-moz-range-progress]:h-px [&::-moz-range-progress]:bg-signal " +
  "[&::-moz-range-thumb]:size-[11px] [&::-moz-range-thumb]:rounded-none [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-ink"

interface AudioPlayerProps {
  asset: DeliveredAsset
  /** What it is, for its controls' names. */
  name: string
  ref?: Ref<CarriedHandle>
}

/** An audio, played in place. Nothing is fetched until it is asked for: its length comes with the entry. */
export function AudioPlayer({ asset, name, ref }: AudioPlayerProps) {
  const audio = useRef<HTMLAudioElement>(null)
  const [state, setState] = useState<"still" | "loading" | "playing" | "failed">("still")
  const [time, setTime] = useState(0)
  const length = (asset.durationMs ?? 0) / 1000
  const on = state === "playing" || state === "loading"

  useEffect(() => {
    const media = audio.current
    return () => {
      if (media) leaveTurn(media)
    }
  }, [])

  const play = () => {
    const media = audio.current
    if (!media) return
    if (state === "failed") media.load()
    setState("loading")
    // A pause before it starts rejects this too; a real failure also reaches onError.
    media.play().catch((error: unknown) => {
      setState((now) => (now === "failed" || (error as Error | null)?.name !== "AbortError" ? "failed" : "still"))
    })
  }
  const toggle = () => (on ? audio.current?.pause() : play())
  useImperativeHandle(ref, () => ({ activate: toggle }))

  return (
    <div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={toggle}
          aria-label={`${on ? "Pausar" : "Reproducir"} ${name}`}
          data-cursor-label={on ? "Pausar" : "Reproducir"}
          aria-busy={state === "loading"}
          data-magnetic="light"
          className="press flex size-12 shrink-0 items-center justify-center border border-ink-faint text-ink"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true" className={cn(state === "loading" && "opacity-50")}>
            <path d={on ? "M2 1h3v12H2zM9 1h3v12H9z" : "M3 1l9 6-9 6z"} />
          </svg>
        </button>
        <input
          type="range"
          min={0}
          max={Math.max(1, Math.floor(length))}
          step={1}
          value={Math.floor(time)}
          onChange={(event) => {
            const to = Number(event.target.value)
            if (audio.current) audio.current.currentTime = to
            setTime(to)
          }}
          aria-label={`Avance de ${name}`}
          aria-valuetext={`${timeLabel(time)} de ${timeLabel(length)}`}
          className={SLIDER}
          style={{ "--played": `${length > 0 ? Math.min(100, (time / length) * 100) : 0}%` } as CSSProperties}
        />
        <span aria-hidden="true" className="min-w-[2.75rem] shrink-0 text-right font-sans text-xs text-ink-muted">
          {timeLabel(time > 0 ? time : length)}
        </span>
      </div>
      {state === "failed" && (
        <p role="alert" className="m-0 mt-2 font-serif text-base leading-snug text-ink">
          No se pudo cargar el audio.{" "}
          <button type="button" onClick={play} className="press min-h-11 underline decoration-signal underline-offset-4">
            Reintentar
          </button>
        </p>
      )}
      <audio
        ref={audio}
        src={asset.src}
        preload="none"
        onPlay={(event) => takeTurn(event.currentTarget)}
        onPlaying={() => setState("playing")}
        onWaiting={() => setState("loading")}
        onPause={() => setState((now) => (now === "failed" ? now : "still"))}
        onEnded={() => {
          setState("still")
          setTime(0)
        }}
        onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
        onError={() => setState("failed")}
      />
    </div>
  )
}
