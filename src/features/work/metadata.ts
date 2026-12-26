import type { Metadata } from "next"

const SITE = "patriciopastor"

// The site's preview card, drawn by app/opengraph-image.tsx (resolved against metadataBase). Next merges that file's
// image only where it lives, so a page that sets its own preview loses it and has to name it again.
const PREVIEW_CARD = { url: "/opengraph-image", width: 1200, height: 630, alt: SITE, type: "image/png" }

/** /trabajo as a link preview shows it. */
export const WORK_TITLE = "Trabajo"
export const WORK_DESCRIPTION = "Proyectos de Patricio Pastor: qué construí, cómo y por qué."

/**
 * A page with its own title (under the site's name) and description, in the link preview too, at its canonical URL
 * (`path`, resolved against the layout's metadataBase). Metadata merges shallowly, so the preview is spelled out whole,
 * card included; otherwise it would keep the home's description. Out of search engines, like the root layout says.
 */
export function pageMetadata(title: string, description: string, path: string): Metadata {
  const full = `${title} · ${SITE}`
  return {
    title: full,
    description,
    alternates: { canonical: path },
    openGraph: { title: full, description, type: "website", locale: "es_AR", siteName: SITE, images: [PREVIEW_CARD] },
    twitter: { card: "summary_large_image", title: full, description, images: [PREVIEW_CARD] },
  }
}

/** A page of the public work galaxy: the one part of the site open to search engines. */
export function workMetadata(title: string, description: string, path: string): Metadata {
  return { ...pageMetadata(title, description, path), robots: { index: true, follow: true } }
}
