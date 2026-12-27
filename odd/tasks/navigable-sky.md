# Navigable sky

- **Locator:** `odd/tasks/navigable-sky.md`, branch `feat/navigable-sky` from `main` @ `88589f4`. Delivery: `single-pr`, push with the user's approval.

## Specs

- **S1.** "me gustaria que en el inicio se pudiera navegar para los ejes x e y como explorando, no tanto, pero si moviendome". The visitor can move the sky on both axes, a bounded amount, with mouse drag, trackpad, touch and arrow keys.
- **S2.** "para que luego se habilite una seccion de easter eggs". The sky is somewhat larger than the screen, with named empty regions at its edges where hidden things can be placed later. No easter egg is built or hinted yet.
- **S3 Nothing breaks.** The four stars and the memory star keep working, reachable and readable from the resting position; `/trabajo`, the zooms, the reticle, keyboard focus, labels that never overlap, and reduced motion behave as today.
- **S4 Speed.** `DESIGN.md`, "Performance": it stays smooth on a ThinkPad T470s; the frame cost of the sky does not grow.

## Tasks

- [ ] **T1** (S1-S4) Bounded pan of the sky, its input, and everything that assumed a fixed screen.
- [ ] **T2** Verify in a browser, measure, deliver.

## Log

- **L1 (2026-12-26, user):** "Tambien, me gustaria que en el inicio se pudiera navegar para los ejes x e y como explorando, no tanto, pero si moviendome, para que luego se habilite una seccion de easter eggs"
