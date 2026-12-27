# The ship

- **Locator:** `odd/tasks/ship.md`, branch `feat/ship` from `main`. Delivery: `ask-on-risk`, push with the user's approval.

## Specs

- **S1 Corners.** "las 4 esquinas, es decir, el VEr intro, el patriciopastor_ con el CERRAR SESION y el patriciopastor arriba a la izquierda. NO se parece e nada los diselos, queda muy raro, desalineados". The corner controls become one coherent system, or go into the ship.
- **S2 Ship.** "que esa navecita este hecha en ascii y sea como algo interactivo, pero super interesante". The visitor can pilot an ASCII ship.
- **S3 Enter.** "si te meteres con la navectia a la estrella o a un portal, puedas seguir navegand desde la vista". Flying into a star or a portal enters it, and the ship keeps flying in that view.
- **S4 Idle.** "si lo dejas de usar, queda flotando por ahi, pero siempre sin molestar con los objetos principales de la pantalla que estemos viendo en el momento". Unused, it floats in free space, never over what matters in the current view.
- **S5 (standing).** `DESIGN.md`: speed on a T470s, keyboard, touch, reduced motion; every action also works without the ship.
- **S6 Rules.** "segun el criterio de diseño que tengas y puedas determinar, agregalo a las rules". The design criteria behind the corners and the ship go into `DESIGN.md`.

## Tasks

- [x] **T1** (S1-S4, S6) Playable directions in `design/nave/` and the rules in `DESIGN.md`; the user chooses.
- [ ] **T2** Build the chosen one.
- [ ] **T3** Verify, measure, deliver.

## Log

- **L1 (2026-12-27, user):** "Me interesa que las 4 esquinas, es decir, el VEr intro, el patriciopastor_ con el CERRAR SESION y el patriciopastor arriba a la izquierda. NO se parece e nada los diselos, queda muy raro, desalineados, podria mejorar muchisimos mas, siendo que el usuario podria indicarlo alguna navecita y que esa navecita este hecha en ascii y sea como algo interactivo, pero super interesante, que por ejemplo, si te meteres con la navectia a la estrella o a un portal, puedas seguir navegand desde la vista y si lo dejas de usar, queda flotando por ahi, pero siempre sin molestar con los objetos principales de la pantalla que estemos viendo en el momento"
- **L2 (2026-12-27, user):** "Y segun el criterio de diseño que tengas y puedas determinar, agregalo a las rules."
- **L3:** directions in `design/nave/`: `01-la-nave-es-el-menu.html`, `02-tablero.html`, `03-estela.html`.
- **L4 (2026-12-27, user choice):** "La nave es el menú" (`design/nave/01-la-nave-es-el-menu.html`). The other two are alternatives.
