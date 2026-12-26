# Open entry: portal, incognito and accounts

- **Locator:** `odd/tasks/open-entry.md`, branch `feat/open-entry` from `main` @ `eadce64`
- **Engram mirror:** topic `odd/open-entry/tasks` (project `my-life`). Delivery strategy: `ask-on-risk`; push only with the user's approval.

## Specs

- **S1 Incognito.** "por ahora, que se pueda ingresar como incognito. Eso para que, puedan explorar la pagina igual y las memorias, van a estar bloqueadas." An incognito visitor has no session and no stored identity. The server keeps refusing every non-shared memory request without an approved account.
- **S2 Accounts.** "agregar better-auth" / "La idea es que inicien con usuario y contraseña." Only username and password are asked: no email field. A forgotten password is reset by the owner.
- **S3 Approval.** "Registro abierto, vos aprobás." Anyone can register; memories stay locked until the owner approves the account. A visitor can never set or change their own approval.
- **S4 Memories CTA.** "Que haya un CTA sobre las memorais que si no autenticaste, te permita autneticar desde esa estrella." The memory star shows a sign-in CTA when there is no session; signing in from it continues into the memories if approved. A pending account sees that it is waiting for approval.
- **S5 Entry.** "Saca el buenonia y buenanoche y haria una buena animacion de construccion del portal y tenes dos CTA". The first screen is a portal that builds itself, with two CTAs: enter incognito, sign in. No greeting.
- **S6 No question.** The "¿qué te trae por acá?" fork is removed. `/trabajo` stays as a direct link and Proyectos stays a star.
- **S7 Friction.** "siento que hay mucha friccion para entrar a la pagina web". CTAs are usable while the portal is still building. A visitor with a session goes through without clicking or typing. Incognito needs one click and no typing.
- **S8 Database rule (standing).** RLS (ENABLE and FORCE) on every table, snake_case mapping, runtime never connects as owner.
- **S9 Portal sequence.** "animación de como que se concentra y se genera el portal pero antes, evaluar si esta activo o la aceleración por hardware y luego realizar la animación". First check hardware acceleration, then animate: energy concentrates into a point and the portal is generated from it. Without acceleration, a light version plays with a discreet notice; the CTAs work the same.

## Design

- Auth tables: `users`, `sessions`, `accounts`, `verifications`, `rate_limits`. A dedicated role `auth_user` (NOLOGIN NOBYPASSRLS in the migration; the owner gives it LOGIN and a password) is the only one with policies on them, through its own client and `AUTH_DATABASE_URL`. `app_user` gets nothing on them, so memory code can never read password hashes.
- `users.approval` enum `pending | approved | rejected`, DB default `pending`; `auth_user` has no INSERT or UPDATE grant on that column.
- better-auth needs an email: the server always overwrites it with a synthetic, non-deliverable one derived from the username. Client-supplied emails are ignored.
- The username keeps today's handle format (`[a-z0-9._]`, 3 to 30) and is immutable. It feeds `app.handle`, so existing memories keep their author. Nobody is auto-approved: registering an existing handle grants nothing until the owner approves.
- Rate limits live in the database (serverless has no shared memory).
- `/` stays static: the client asks for the session.
- The story and phrases are no longer on the way in. They remain reachable from the sky ("Ver intro" / `?intro`).
- UI copy: neutral Spanish with tú, as the existing screens.

## Tasks

- [x] **T1** (S1-S3, S8) Accounts: schema, migration, lint rules for auth tables, better-auth server, route, client port, `currentVisitor` on approved accounts, owner commands (list, approve, reject, reset password). Route: worker.
- [x] **T2** (S5, S7, S9) Portal entry: self-building portal component with two CTAs. Route: worker.
- [x] **T3** (S1, S4-S7) Integration: `/` uses the portal, journey without gate, sign-in panel, memory star CTA, pending state; remove Instagram gate, greeting and fork. Route: after T1 and T2.
- [x] **T4** README, including every environment variable. The env example file is off limits to the agent (safety policy); the user updates it. Route: inline.
- [ ] **T5** Deliver: user applies the migration, sets `auth_user` and env vars, approves push.

Forecast: about 2,500 authored lines including tests and removals. Slices: T1, T2, T3+T4.

## Log

- **L1 (2026-12-26, user):** "Si, en realidad, lo que vamos a hacer, es, mejorar el inicio. Primero, habria que agregar better-auth y perY mitir lo siguiente: La idea es que inicien con usuario y contraseña. Pero por ahora, que se pueda ingresar como incognito. Eso para que, puedan explorar la pagina igual y las memorias, van a estar bloqueadas. Que haya un CTA sobre las memorais que si no autenticaste, te permita autneticar desde esa estrella. Y lo otro, es que, siento que hay mucha friccion para entrar a la pagina web"
- **L2 (2026-12-26, user choices):** registration: "Registro abierto, vos aprobás". Email: "No, sólo usuario y contraseña". Entry: "Saca el buenonia y buenanoche y haria una buena animacion de construccion del portal y tenes dos CTA". Fork: "Sacarla".
- **L3 (evidence):** better-auth 1.7.32 supports Prisma 7, Next 16 and Vitest 5; its username plugin still requires an email internally. Today a first visit takes about 8 s, 3 clicks and typing; a returning one about 7.7 s, 2 clicks and typing, because the cookie is never read.
- **L4 (2026-12-26, user):** "O sea, podrias hacer animación de como que se concentra y se genera el portal pero antes, evaluar si esta activo o la aceleración por hardware y luego realizar la animación". Added S9.
- **L5 (baseline):** 3657 tests pass (210 files, 38 s); typecheck and lint clean at `7d6eba7`.
- **L6 (T2 evidence):** committed in `feat(entry): self-building portal with two ways in`. RED observed for renderer, timeline and component; 177 focused tests green; stills checked at 1440x900 and 390x844. Frame rate on a real device is not checked.
- **L7 (T1 evidence):** full suite 221 files, 3802 tests green on an idle machine; build keeps `/` static. The sign-up runs as `auth_user` against the real migrations in PGlite. Production steps: apply the migration as owner, `ALTER ROLE auth_user LOGIN PASSWORD`, set `AUTH_DATABASE_URL`, `BETTER_AUTH_SECRET`, `NEXT_PUBLIC_SITE_URL`. The Neon database is named `main`.
- **L8 (T1 verification):** an independent verifier ran f215b63 in an isolated copy: S1, S2, S3 and S8 met, no blockers. Its advisories on migration-lint and odd usernames are fixed in the hardening commit. To check after deploy: Vercel's `x-forwarded-for` (rate limits per IP).
- **L9 (T3 evidence):** 213 files, 3816 tests, lint, typecheck and build green; `/` static. Measured on a Radeon RX 6500 XT with headless Brave: click to sky 1.5 to 1.6 s; portal and sky 60 fps, after one unexplained slow second in one first run. The star's tag had 0 overlaps in about 9,700 real frames at three sizes. Not checked: a real phone, and a real sign-up against Neon.
- **L10 (review):** the native review of T1 (lineage review-c39e5eda2a84cc55) was started and consented, but the review-risk, review-resilience and review-reliability agents have no model configured. Only the user can configure them. T1 is not natively reviewed.
- **L11 (review):** the user assigned the reviewer models. Accounts (`674e10c..cdbcc65`, lenses risk, resilience, reliability) approved and acknowledged, lineage review-76c449d01f26177c, no blocking finding. All advisories are fixed in the follow-up commit (8 failing tests first): a slow session read no longer overwrites a sign-in, a failed sign-out is reported and can be retried, session reads time out, server reads do not renew, only `auth_user` is accepted, the lint folds column case, the CLI no longer claims nothing was committed when COMMIT is uncertain. The username format drift was a commit-split artifact, already fixed in b32f9a8.
- **L12 (review):** `b32f9a8..fb6d2b0` approved and acknowledged, lineage review-2c5d9d2ca01f260c. Its advisories on cut-short answers, a hanging sign-out and a stale failure notice are fixed; an automated test for the CLI's uncertain COMMIT message is left as a follow-up.
- **L13 (not reviewed):** `cdbcc65..b32f9a8` (the entry integration, mostly interface, moves and removals) was refused with `lens_context_budget_exceeded`. A manual diff shows the session module moved with 100% similarity and share links, upload tickets and audio routes changed only in imports and comments. `eadce64..674e10c` (the portal component and docs) was not submitted to review either.
- **L14 (T5, 2026-12-26):** the user approved the whole delivery to patricio.ar ("Sí, publicar todo"), knowing which commits were not natively reviewed. The migration is applied to the Neon database `main`; `auth_user` has LOGIN and was checked live: it cannot read memories (42501) nor approve accounts (42501). A production build without the domain passed: pages 200, sign-up pending even when it asks for approval, memories 401 while pending and open once approved, wrong password 401, foreign origin 403. The test account was deleted. This machine's IPv6 to Neon does not connect: run Prisma with IPv6 disabled for the process.
