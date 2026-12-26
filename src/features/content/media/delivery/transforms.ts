/**
 * Every size and format an asset is delivered in, and there are no others: the route takes nothing from the address but
 * a width in this list. Client-safe. The upload asks Cloudinary for `EAGER_TRANSFORMS` in advance, with these exact
 * strings: a long audio or video made on the first play would answer "too large" or "pending" instead of playing.
 */

/** Widths an image can be asked for. `c_limit` never enlarges, so a small picture comes at its own width. */
export const IMAGE_WIDTHS = [320, 640, 960, 1280, 1920] as const
export type ImageWidth = (typeof IMAGE_WIDTHS)[number]
export type ImageFormat = "webp" | "jpg"

export const imageTransform = (width: ImageWidth, format: ImageFormat) => `f_${format},q_auto,c_limit,w_${width}`
/** Plays everywhere, Safari and iOS included. The same as the memories' audio. */
export const AUDIO_TRANSFORM = "f_mp3"
/** H.264 with AAC in an MP4, the one pair every browser plays, up to 1280 px on its longer side. */
export const VIDEO_TRANSFORM = "f_mp4,vc_h264,ac_aac,q_auto,c_limit,w_1280,h_1280"
/** The first frame of a video. */
export const POSTER_TRANSFORM = "so_0,f_jpg,q_auto,c_limit,w_1280,h_1280"

/** What to ask for at upload, by kind. Images are made on their first view, which is quick. */
export const EAGER_TRANSFORMS = {
  image: [],
  audio: [AUDIO_TRANSFORM],
  video: [VIDEO_TRANSFORM, POSTER_TRANSFORM],
} as const satisfies Record<"image" | "audio" | "video", readonly string[]>
