# my-life

My personal site: a halftone WebGL galaxy whose stars open my projects, my story and a shared space of memories. Anyone can explore it incognito. The memories are for people I know: they need an account that I approve.

Stack: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, shadcn/ui, Prisma 7 on Neon Postgres, Better Auth, Cloudinary, Vitest, pnpm. Hosted on Vercel.

## Quick start

Requires Node 24 and pnpm.

```bash
pnpm install
pnpm dev        # http://localhost:3000
```

The galaxy, the projects and `/trabajo` work without any environment variable. Accounts and memories need the database, auth and Cloudinary variables below.

## Routes

| Route | What it is | Who can see it |
| --- | --- | --- |
| `/` | The portal, then the galaxy | Everyone. Memories need an approved account |
| `/trabajo`, `/trabajo/<slug>` | Only my projects, for direct links | Everyone, and the only section search engines index |
| `/leer/<star>/<slug>` | One published entry: `historias`, `escritos` or `ahora` | Everyone, or approved accounts only, as each entry says |
| `/m/<token>` | One approved memory, shared by link | Anyone with the link |
| `/estudio`, `/estudio/<id>` | Where the owner writes | Only the owner. It is a 404 for anyone else |

## Accounts

A visitor enters incognito or signs in with a username and a password; the memory star asks for an account when there is none. Registration is open, but a new account starts as `pending` and cannot see any memory until the owner approves it. The server enforces this on every request.

| Command | What it does |
| --- | --- |
| `pnpm accounts:list` | List the accounts, pending first |
| `pnpm accounts:approve <username>` | Unlock the memories for an account |
| `pnpm accounts:reject <username>` | Lock an account and close its sessions |
| `pnpm accounts:reset-password <username>` | Set a random password, print it once and close the sessions |
| `pnpm accounts:make-owner <username>` | Make an approved account the owner, the only one that can write the site's content. There is one at a time: add `--transfer` to move it from another account |

These commands use `DIRECT_URL`, so they act on whichever database that variable points to. No email is asked for, so there is no self-service password recovery. A username does not prove who is behind it: check with the person before approving.

## Memories

Approved visitors can upload a photo or a voice recording. A new memory is also `pending`: only its author sees it until the owner changes its `status` to `approved` in the database.

## Content

The owner's stories, writings, projects and "now" live in three tables, and only the account set with `accounts:make-owner` can write them. The server checks it on every action and row-level security checks it again.

They are written at `/estudio`. The text saves itself while you type, and stays on the device until the server has it. Nothing is live until you press "Publicar", and a published entry can be edited without changing what readers see. Selecting words offers to attach an audio, an image, a video or another entry to them.

| File | Formats | Limit |
| --- | --- | --- |
| Image | JPG, PNG, WebP, HEIC | 10 MB |
| Video | MP4, MOV, WebM | 100 MB and 10 minutes |
| Audio, or a recording | MP3, M4A, AAC, OGG, WAV, WebM | 100 MB and 60 minutes |

Files go from the browser straight to Cloudinary, and the server checks each one there before using it. The limits are in `src/features/content/media/upload/limits.ts`.

| Table | What it holds |
| --- | --- |
| `content_entries` | Each entry with its published version, its status (`draft`, `published`, `archived`) and who can read it: `public`, or `approved` for approved accounts only, which is the default |
| `content_drafts` | The working copy of each entry. Only the owner can read it, and nothing in it is live until it is published |
| `content_assets` | Images, videos and audios on Cloudinary. A reader can see one only through a published entry they can read |

Nothing is deleted from the site: archiving hides an entry. The body is a validated JSON document, not HTML; `src/features/content/document.ts` defines its format and limits.

## Write

Sign in with the owner's account and open `/estudio`. Stories, writings, projects and "Ahora" are written there: drafts are private, each entry is public or only for approved accounts, and a phrase can carry an audio, an image, a video or a link to another entry.

- Give the account that writes its role once, from a terminal: `pnpm accounts:make-owner <username>`.
- A project's logo and mark are SVG files in `public/projects/<slug>/`, so a new one needs a deploy.
- The intro is the only text still in the repository: `content/intro`.

A project can also be brought in from a Markdown file in `content/projects`, using `src/features/studio/import/fixtures/voltaicco.md` as the template:

```bash
pnpm content:import-projects            # says what it would create, and writes nothing
pnpm content:import-projects --apply    # creates them, published and public
```

It uses `DIRECT_URL` and skips an address that already exists. Delete the file afterwards: if it stays, restricting the project would show the file's version in public.

## Environment variables

Set them in `.env.local` for development and in the Vercel project for production. Env files are git-ignored: never commit a real value.

| Variable | Needed for | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Memories | Pooled Neon URL of the restricted `app_user` role |
| `AUTH_DATABASE_URL` | Accounts | Pooled Neon URL of the restricted `auth_user` role |
| `DIRECT_URL` | Migrations, account and content commands | Unpooled Neon URL of the owner role. The site never connects with it |
| `BETTER_AUTH_SECRET` | Accounts | Signs sessions. At least 32 random bytes |
| `SESSION_SECRET` | Memories, content files | Signs share links and upload tickets. At least 32 random bytes. Changing it breaks existing share links |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Memories, content files | Image, video and audio storage |
| `NEXT_PUBLIC_SITE_URL` | Optional | Canonical URL. Falls back to Vercel's production domain, then to localhost |
| `NEXT_PUBLIC_GA_ID` | Optional | Google Analytics |

`openssl rand -base64 32` generates a valid secret.

## Database

The schema is in `prisma/schema.prisma` and the migrations are hand-written SQL in `prisma/migrations/`. `prisma migrate deploy` applies the pending ones with the owner role in `DIRECT_URL`:

```bash
pnpm prisma migrate deploy
```

The migrations create `app_user` and `auth_user` without login. Once, as the owner, give each one its own password, then build its URL with it:

```sql
ALTER ROLE app_user LOGIN PASSWORD '<password>';
ALTER ROLE auth_user LOGIN PASSWORD '<another password>';
```

Rules, enforced by tests:

- Every table has row-level security, enabled and forced, and every name is snake_case.
- The site never connects as the owner, because that role bypasses row-level security.
- `app_user` cannot read the account tables, and `auth_user` cannot approve accounts or make an owner.
- Only a transaction opened for the verified owner can read a draft or write content.

## Scripts

| Script | What it does |
| --- | --- |
| `pnpm dev` | Start the dev server |
| `pnpm build` | Generate the Prisma client and build for production |
| `pnpm start` | Serve the production build |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | Generate the route types and run `tsc` |
| `pnpm test` | Run the Vitest suite once |
| `pnpm test:watch` | Vitest in watch mode |
| `pnpm db:generate` | Generate the Prisma client (also runs on install) |

## Structure

The layout says what the app does, not which framework it uses.

```
content/               Markdown: the intro story
DESIGN.md              the design rules; tokens and references are in design/
odd/tasks/             one document per feature: request, decisions, evidence
prisma/                schema and migrations
scripts/               owner commands: accounts and the projects import
src/
  app/                 routes only, kept thin
  features/
    entry/             the first screen: a portal that builds itself, with two ways in
    portal/            the ASCII tunnel renderer behind every portal
    auth/              accounts, sessions and approval
    journey/           moves between the galaxy, its places and the memories
    sky/               the WebGL galaxy
    facets/            the stars and their places
    orb/               the memory star
    memories/          upload, places, views, sharing and the constellation
    content/           the owner's entries: document format, drafts, publishing, files, the reader and the public cache
    studio/            where the owner writes: the list, the editor, autosave and uploads
    projects/          parses and loads the case studies
    work/              the /trabajo experience
    reader/            the story and case-study readers
    onboarding/        what `/` mounts: the portal over the galaxy, and the intro on request
    cursor/            magnetic cursor and context panel
  shared/
    analytics/ content/ db/ lib/ site/ ui/
```

Each feature exposes its public API through its `index.ts`. Other code imports from there, not from its internals; server-only modules are imported directly.

shadcn is configured in `components.json` so its generated primitives land in `src/shared/ui`, apart from domain code.
