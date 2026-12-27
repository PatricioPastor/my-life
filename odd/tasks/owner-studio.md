# Owner studio: write from the site

- **Locator:** `odd/tasks/owner-studio.md`, branch `feat/owner-studio`. Mirror: Engram `odd/owner-studio/tasks` (project `my-life`). Delivery: `ask-on-risk`; push and migrations need the user's approval.
- **Design:** `design/editor-escritos/`. Chosen: `02-margen-vivo.html` on wide screens and `01-sobre-la-pagina.html` behaviour on narrow ones. `03-constelacion.html` is an alternative.

## Specs

- **S1 Own account.** "yo quiero poder autenticar con mi cuenta y poder comenzar a desarrollar mis: Historias, Escritos, Proyectos, Ahora". Only the owner's account can write. No visitor can become owner from the app.
- **S2 Visibility.** "Elegís en cada entrada": each entry is public or only for approved accounts. Drafts are visible only to the owner. A restricted entry never leaks its title, text, media or existence to a visitor without access.
- **S3 Content.** "Texto, Imagenes, Videos y Audios."
- **S4 Marked phrases.** "si quisiera marcar una frase y agregar un audio contextual, imagenes o relacionarlo ocn otra historia, escrito o lo que sea, seria increible". A phrase can carry an audio, an image, a video or a link to any other entry.
- **S5 Projects.** "Sí, todo desde el sitio": Voltaicco moves to the editor; `/trabajo` and `/trabajo/voltaicco` keep their URLs, look and SEO.
- **S6 Reading.** Wide screens show what a phrase carries in the margin, level with it; narrow ones open it under the paragraph.
- **S7 Database rule (standing).** RLS ENABLE and FORCE, snake_case, runtime never connects as owner.

## Design notes

- `users.is_owner` boolean, default false, never writable by `auth_user`; set with an owner command.
- `content_entries`: facet (stories, writings, projects, now), slug unique per facet, status (draft, published, archived), visibility (public, approved), a working draft and a separate published version, so edits are not live until published. No DELETE grant: archiving hides.
- The body is a validated, versioned JSON document (blocks, inline marks, annotations by id), not HTML. One pure module owns its type, validation and limits; unknown nodes are refused.
- An annotation to an entry the reader cannot see renders as plain text.
- `/` and `/trabajo` stay static: public entries come from a tagged cache revalidated on publish; restricted ones are asked for after sign-in. A build without a database still succeeds.
- Media: Cloudinary, reusing the memories' signing, tickets and checks. Restricted entries' media use signed delivery.
- The editor library loads only for the owner.

## Tasks

- [x] **T1** (S1-S4, S7) Data and rules: owner flag and command, schema, migration, document format, repository, server actions, public cache. Route: worker.
- [x] **T2** (S3, S4) Editor in the site, with autosave, media upload and marked phrases.
- [x] **T3** (S2, S4, S6) Reader: margin and inline modes, links between entries, all four stars fed from the database.
- [x] **T4** (S5) Voltaicco import, `/trabajo` from the database.
- [x] **T5** Verify, review, deliver.

## Log

- **L1 (2026-12-26, user):** "Y yo quiero poder autenticar con mi cuenta y poder comenzar a desarrollar mis: Historias, Escritos, Proyectos, Ahora"
- **L2 (2026-12-26, user choices):** visibility "Elegís en cada entrada"; content "Texto, Imagenes, Videos y Audios. Idealmente, por ejemplo, en los escrtos, si quisiera marcar una frase y agregar un audio contextual, imagenes o relacionarlo ocn otra historia, escrito o lo que sea, seria increible"; projects "Sí, todo desde el sitio"; design "Margen vivo, y sobre la página en celular".
- **L3 (2026-12-26, user choice):** editor header "Se aparta" (option 2 of `design/editor-escritos/04-encabezados.html`, on branch `feat/fast-start`): one 49 px line with saved state, "Leer", visibility and "Publicar"; it slides away while writing, leaving a status dot, and returns on scroll up, pointer movement near the top or Tab focus. A failed save must bring it back. On touch it returns on scroll up.
- **L4 (T1 evidence):** 221 files, 4120 tests, lint and types green; `next build` passes in a copy with real modules (Turbopack refuses the worktree's symlinked ones), with `/` and `/trabajo` static. Drafts live in `content_drafts`, owner-only by policy; `revision` is on the draft so readers cannot tell an entry is being edited; assets are always `authenticated` deliveries. The public API is what `src/features/content/index.ts`, `actions.ts` and `public-content.ts` export.
- **L5 (production, needs approval):** apply both migrations before deploying (sign-in reads `is_owner`), deploy, then `pnpm accounts:make-owner <username>`.
- **L6 (accepted risks, to state to the user):** a signed media link copied while an entry was readable keeps working after it is restricted; a public read racing a purge can keep a just-restricted entry in the cache for up to an hour. T3 should shorten or remove both where it can.
- **L7 (T2/T3 split):** T2 owns `src/features/studio/`, the route `/estudio` and media upload; T3 owns `src/features/content/reader/`, media delivery, the stars and `/trabajo` (so T4's page side is T3; its import is T2's side). They share `content/media/delivered.ts` and the props of `EntryReader`. Editor library: Tiptap 3.35.3, loaded only in `/estudio`.
- **L8 (independent verification of aadabc0):** S1, S4 and S7 met; no non-owner became owner or read a draft or a restricted entry. One defect (S2): a public read racing a restriction stored its old copy after the purge, and time-based revalidation does not bound it (served once after 7 days). This corrects L6. The reader's work closes it; reproduction in `public-content.next-cache.test.ts`. Advisories: publishing an archived entry makes it live with its old visibility; re-approving a rejected owner restores ownership silently.
- **L9 (T2 and T3 evidence):** integrated: 264 files, 4601 tests, lint, types and build green; `/` and `/trabajo` static, `/estudio` dynamic and 404 to everyone else. A just-restricted entry: text and linked titles gone at once, media within 60 s, list titles about 10 s (worst case, with the second purge lost, one more visit within a day; never the text). Limits: images 10 MB, video 100 MB and 10 min, audio 100 MB and 60 min. Never run against real Neon or Cloudinary, iOS or Android.
- **L10 (after import):** delete `content/projects/voltaicco.md`, or restricting Voltaicco brings the Markdown version back in public.
- **L11 (native review):** approved and acknowledged, no blocking finding: owner role and policies (review-19ff6f345ceaf1f6), content rules (review-278dc140466593fa), media delivery and public cache (review-375ba70e91ea2704), uploads, actions and import (review-6e4e7bb4e3601b2b). Not reviewed: `9d60422` (studio interface) and `bfce9fa` (reader interface). Advisories worth fixing before real content: an outage must not blank static pages, a stalled or cancelled Cloudinary request, the unbounded no-length fallback, blank alt text, ticket lifetime, silent clean-up failures, session errors outside the guarded section.
- **L12:** fixes in c573a99 approved natively (review-698751a2b85fe0cf). Known double failure left: if a purge is lost AND the database then goes down, a copy from before a restriction can be served for up to a day. Follow-ups: warn when DATABASE_URL is missing at runtime, a deadline and a log line on Cloudinary answers without a size.
- **L13 (T5, 2026-12-26):** the user approved publishing everything ("Sí, publicar todo"). Both migrations applied to production, `patriciopastor_` made owner, main @ 1f1d577 live. Voltaicco imported and checked in a browser: `/trabajo/voltaicco` reads it from the database with the same look, no failed requests. Its Markdown file moved out of `content/projects` (L10). Not proven yet: a real upload to Cloudinary and writing from a phone, both with the owner's first entry.
- **L14 (2026-12-27, user):** after being asked to try a test entry with a photo and an audio: "Ya probe y funciona". Not stated: whether it was from a phone.
