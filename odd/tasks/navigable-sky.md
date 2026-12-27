# Navigable sky

- **Locator:** `odd/tasks/navigable-sky.md`, branch `feat/navigable-sky` from `main` @ `88589f4`. Delivery: `single-pr`, push with the user's approval.

## Specs

- **S1.** "me gustaria que en el inicio se pudiera navegar para los ejes x e y como explorando, no tanto, pero si moviendome". The visitor can move the sky on both axes, a bounded amount, with mouse drag, trackpad, touch and arrow keys.
- **S2.** "para que luego se habilite una seccion de easter eggs". The sky is somewhat larger than the screen, with named empty regions at its edges where hidden things can be placed later. No easter egg is built or hinted yet.
- **S3 Nothing breaks.** The four stars and the memory star keep working, reachable and readable from the resting position; `/trabajo`, the zooms, the reticle, keyboard focus, labels that never overlap, and reduced motion behave as today.
- **S4 Speed.** `DESIGN.md`, "Performance": it stays smooth on a ThinkPad T470s; the frame cost of the sky does not grow.

## Tasks

- [x] **T1** (S1-S4) Bounded pan of the sky, its input, and everything that assumed a fixed screen.
- [x] **T2** Verify in a browser, measure, deliver.

## Log

- **L1 (2026-12-26, user):** "Tambien, me gustaria que en el inicio se pudiera navegar para los ejes x e y como explorando, no tanto, pero si moviendome, para que luego se habilite una seccion de easter eggs"
- **L2 (T1 evidence):** 273 files, 4771 tests, lint, types and build green. The world is 1.35 screens per side (1.6 on a side under 640 px), with soft edges. At rest, 0 pixels of difference with main at four sizes once the memory star is lit. 60 fps idle and dragging at 1440 and 390; GPU time unchanged; dragging adds about 0.6 ms of main thread at 4x throttling. Hidden regions: far-left, far-right, top, bottom-left, bottom-right (`src/features/sky/world.ts`). Panning is off on `/trabajo`, inside places and during transitions. Touch and trackpad feel are not proven on real devices.
- **L3 (T2, 2026-12-27):** the user approved publishing after being offered a local preview ("Sí, publicar"). main @ 3ea7de7, checked live in a browser with a real GPU: dragging moves the stars, a star opens after panning, no page errors.
