"use client"

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react"
import type { DeliveredAsset } from "../media/delivered"
import type { CarriedHandle } from "./audio-player"
import { leaveTurn, takeTurn } from "./now-playing"

/** A video with its first frame and the browser's own controls. Only that frame is fetched until it is played. */
export function VideoPlayer({ asset, name, ref }: { asset: DeliveredAsset; name: string; ref?: Ref<CarriedHandle> }) {
  const video = useRef<HTMLVideoElement>(null)
  const [failed, setFailed] = useState(false)
  const width = asset.width ?? 16
  const height = asset.height ?? 9

  useEffect(() => {
    const media = video.current
    return () => {
      if (media) leaveTurn(media)
    }
  }, [])

  const play = () => {
    setFailed(false)
    // The controls stay there, and onError says it when it failed.
    video.current?.play().catch(() => {})
  }
  useImperativeHandle(ref, () => ({
    activate: () => {
      video.current?.focus({ preventScroll: true })
      if (video.current?.paused) play()
      else video.current?.pause()
    },
  }))

  return (
    <div>
      <video
        ref={video}
        src={asset.src}
        poster={asset.poster}
        preload="none"
        controls
        playsInline
        aria-label={name}
        width={width}
        height={height}
        onPlay={(event) => takeTurn(event.currentTarget)}
        onError={() => setFailed(true)}
        className="block h-auto w-full bg-ink/5"
        style={{ aspectRatio: `${width} / ${height}`, maxWidth: `${((80 * width) / height).toFixed(2)}svh` }}
      />
      {failed && (
        <p role="alert" className="m-0 mt-2 font-serif text-base leading-snug text-ink">
          No se pudo cargar el video.{" "}
          <button
            type="button"
            onClick={() => {
              video.current?.load()
              play()
            }}
            className="press min-h-11 underline decoration-signal underline-offset-4"
          >
            Reintentar
          </button>
        </p>
      )}
    </div>
  )
}
