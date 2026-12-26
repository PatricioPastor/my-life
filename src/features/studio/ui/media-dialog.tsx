"use client"

import { useEffect, useId, useRef, useState, type FormEvent } from "react"
import { DOCUMENT_LIMITS, type AssetKind } from "@/features/content"
import { acceptOf, ALT_CHARS, checkFile } from "@/features/content/media/upload/limits"
import { AudioPlayer } from "@/features/content/reader/audio-player"
import { readAudioDuration } from "@/features/memories/ui/audio-duration"
import { formatClock, RECORDER_COPY, recordingNotice } from "@/features/memories/ui/audio-recorder-model"
import { useAudioRecorder } from "@/features/memories/ui/use-audio-recorder"
import { LIMITS_COPY, uploadProblem } from "../uploads/uploads"
import { Panel } from "./panel"

export interface MediaAnswer {
  /** Null when only the words change. */
  file: File | null
  alt: string
  caption: string
}

interface MediaDialogProps {
  kind: AssetKind
  /** For a phrase, or for the text itself. */
  forPhrase: boolean
  /** What it says now, when it is already there. */
  current?: { alt: string; caption: string; canReplace: boolean }
  /** One that was pasted or dropped. */
  picked?: File
  onAnswer: (answer: MediaAnswer) => void
  onClose: () => void
  returnTo?: () => void
}

const TITLES: Record<AssetKind, string> = { image: "Imagen", video: "Video", audio: "Audio" }

/**
 * Chooses a file (or records a voice) and what goes with it. It only gathers: the file goes up after it closes, while the
 * writing goes on.
 */
export function MediaDialog({ kind, forPhrase, current, picked, onAnswer, onClose, returnTo }: MediaDialogProps) {
  const ids = useId()
  const [file, setFile] = useState<File | null>(picked ?? null)
  const [alt, setAlt] = useState(current?.alt ?? "")
  const [caption, setCaption] = useState(current?.caption ?? "")
  const [problem, setProblem] = useState<{ at: "file" | "alt"; text: string } | null>(() => (picked ? fileProblem(kind, picked) : null))
  const input = useRef<HTMLInputElement>(null)
  const altField = useRef<HTMLInputElement>(null)
  const choosing = !current || current.canReplace

  const pick = (next: File | undefined) => {
    if (!next) return
    const wrong = fileProblem(kind, next)
    setProblem(wrong)
    if (!wrong) setFile(next)
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!current && !file) return setProblem({ at: "file", text: kind === "audio" ? "Elige un archivo o graba tu voz." : "Elige un archivo." })
    if (kind === "image" && alt.trim() === "") {
      setProblem({ at: "alt", text: "Falta decir qué se ve en la imagen." })
      return altField.current?.focus()
    }
    onAnswer({ file, alt: alt.trim(), caption: caption.trim() })
  }

  return (
    <Panel title={`${TITLES[kind]} ${forPhrase ? "para la frase" : "en el texto"}`} onClose={onClose} returnTo={returnTo}>
      <form onSubmit={submit} noValidate className="st-form">
        {choosing && (
          <div role="group" aria-label="Archivo" aria-describedby={`${ids}-limits`}>
            <input ref={input} type="file" accept={acceptOf(kind)} hidden onChange={(event) => pick(event.target.files?.[0])} />
            {file && <FilePreview kind={kind} file={file} />}
            <div className="st-row">
              <button type="button" data-first className="st-button" onClick={() => input.current?.click()} data-magnetic="light" data-cursor-label="Elegir archivo">
                {file ? "Elegir otro" : current ? "Reemplazar" : "Elegir archivo"}
              </button>
              {kind === "audio" && <Recorder onRecorded={pick} />}
            </div>
            <p id={`${ids}-limits`} className="st-hint">
              {LIMITS_COPY[kind]}
            </p>
            {problem?.at === "file" && (
              <p role="alert" className="st-problem">
                {problem.text}
              </p>
            )}
          </div>
        )}
        {kind === "image" && (
          <label className="st-field">
            Qué se ve
            <input
              ref={altField}
              value={alt}
              maxLength={ALT_CHARS}
              onChange={(event) => {
                setAlt(event.target.value)
                if (problem?.at === "alt") setProblem(null)
              }}
              aria-invalid={problem?.at === "alt" || undefined}
              aria-describedby={`${ids}-alt`}
            />
            <span id={`${ids}-alt`} className={problem?.at === "alt" ? "st-problem" : "st-hint"} role={problem?.at === "alt" ? "alert" : undefined}>
              {problem?.at === "alt" ? problem.text : "Se lee a quien no puede ver la imagen."}
            </span>
          </label>
        )}
        <label className="st-field">
          Pie, si quieres
          <input value={caption} maxLength={DOCUMENT_LIMITS.captionChars} onChange={(event) => setCaption(event.target.value)} />
        </label>
        <div className="st-row st-end">
          <button type="submit" className="st-button st-primary" data-magnetic="light" data-cursor-label="Listo">
            {current ? "Listo" : forPhrase ? "Sumar a la frase" : "Sumar al texto"}
          </button>
        </div>
      </form>
    </Panel>
  )
}

function fileProblem(kind: AssetKind, file: File): { at: "file"; text: string } | null {
  const checked = checkFile(kind, file)
  if (checked.ok) return null
  return { at: "file", text: checked.error === "type" ? `Ese archivo no sirve aquí. ${LIMITS_COPY[kind]}` : uploadProblem(kind, checked.error) }
}

function FilePreview({ kind, file }: { kind: AssetKind; file: File }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    const made = URL.createObjectURL(file)
    // The browser's own handle on the file: it can only be made, and given back, outside the render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [file])
  const [durationMs, setDurationMs] = useState<number | null>(null)
  useEffect(() => {
    if (kind !== "audio") return
    let gone = false
    void readAudioDuration(file).then((ms) => gone || setDurationMs(ms))
    return () => void (gone = true)
  }, [kind, file])
  const [plain, setPlain] = useState(false)
  return (
    <div className="st-preview">
      {/* A browser that cannot draw it (a HEIC) still sends it: Cloudinary can. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && !plain && kind === "image" && <img src={url} alt="" onError={() => setPlain(true)} />}
      {url && kind === "video" && <video src={url} controls playsInline preload="metadata" aria-label="El video elegido" />}
      {url && kind === "audio" && (
        <AudioPlayer key={url} name="el audio elegido" asset={{ id: "elegido", kind: "audio", width: null, height: null, durationMs, alt: "", caption: "", src: url }} />
      )}
      <p className="st-file">
        {file.name}, {file.size >= 1_000_000 ? `${(file.size / 1_000_000).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(file.size / 1000))} KB`}
      </p>
    </div>
  )
}

/** Records a voice with the memories' recorder, which stops by itself at its limits. */
function Recorder({ onRecorded }: { onRecorded: (file: File) => void }) {
  const { state, supported, clip, start, stop, discard } = useAudioRecorder()
  const given = useRef<Blob | null>(null)
  useEffect(() => {
    if (!clip || given.current === clip.blob) return
    given.current = clip.blob
    onRecorded(new File([clip.blob], clip.name.replace("recuerdo", "grabacion"), { type: clip.blob.type }))
  }, [clip, onRecorded])

  if (!supported) return null
  const recording = state.phase === "recording"
  const notice = recording ? recordingNotice(state.elapsedMs) : null
  return (
    <>
      {recording ? (
        <>
          <button type="button" className="st-button st-primary" onClick={stop} data-magnetic="light" data-cursor-label="Detener">
            Detener
          </button>
          <button type="button" className="st-quiet" onClick={discard} data-magnetic="light" data-cursor-label="Descartar">
            Descartar
          </button>
          <span role="timer" aria-label="Tiempo grabado" className="st-timer">
            {formatClock(state.elapsedMs)}
          </span>
        </>
      ) : (
        <button type="button" className="st-button" onClick={() => void start()} disabled={state.phase === "requesting"} data-magnetic="light" data-cursor-label="Grabar">
          {state.phase === "requesting" ? "Esperando el micrófono" : clip ? "Grabar otra vez" : "Grabar"}
        </button>
      )}
      {notice && (
        <p role="status" className="st-hint">
          {notice}
        </p>
      )}
      {state.error && (
        <p role="alert" className="st-problem">
          {RECORDER_COPY.errors[state.error]}
        </p>
      )}
    </>
  )
}
