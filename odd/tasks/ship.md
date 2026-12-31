# The ship

- **Locator:** `odd/tasks/ship.md`, branch `feat/ship` from `main`. Delivery: `ask-on-risk`, push with the user's approval.

## Specs

- **S1 Corners.** "las 4 esquinas, es decir, el VEr intro, el patriciopastor_ con el CERRAR SESION y el patriciopastor arriba a la izquierda. NO se parece e nada los diselos, queda muy raro, desalineados". The corner controls become one coherent system, or go into the ship.
- **S2 Ship.** "que esa navecita este hecha en ascii y sea como algo interactivo, pero super interesante". The visitor can pilot an ASCII ship.
- **S3 Enter.** "si te meteres con la navectia a la estrella o a un portal, puedas seguir navegand desde la vista". Flying into a star or a portal enters it, and the ship keeps flying in that view.
- **S4 Idle.** "si lo dejas de usar, queda flotando por ahi, pero siempre sin molestar con los objetos principales de la pantalla que estemos viendo en el momento". Unused, it floats in free space, never over what matters in the current view.
- **S5 (standing).** `DESIGN.md`: speed on a T470s, keyboard, touch, reduced motion; every action also works without the ship.
- **S6 Rules.** "segun el criterio de diseño que tengas y puedas determinar, agregalo a las rules". The design criteria behind the corners and the ship go into `DESIGN.md`.

- **S7 Look.** "Menos puntiaguada la nave", "que parezca medio 3D", "Obivmanete armado con codigo Ascii y perspectiva". Rounded volumes, drawn only with characters, as a solid with real perspective.
- **S8 Styles.** "que se pueda seleccionar un estilo de nave", with a sheet of six chunky pixel ships as reference (local copy: `design/references/.local/naves.jpg`; inspiration only, the ships on the site are original).
- **S9 Feel.** "tenga particulas que lo hagan interactivo, sonido, etc etc. pero bien armado, es algo porductivo y tiene que quedar en un alto nivel. lo mismo las fisicas y todo".

- **S10 Prismatic galaxy.** "la galaxia en vez de ser naranja amarilla ser mas blanca con celeste, verde rosa, mas como prismatico". White where the gas is dense; light blue, green and pink where it thins, changing by zone like light through a prism.
- **S11 Paint and auras.** "que permita que le pueda colocar a la nvade otros colores y algun que otra aura". The visitor picks the ship's colours and an optional aura in the hangar; remembered on the device.

- **S12 Controls.** "felchas de adelante y atras, para avanzar y retordecer y las de a y d o izq y der rotan la nave". Up/W advances, down/S goes back, left/A and right/D rotate.
- **S13 Shooting.** "Y que el espacio dispare."
- **S14 Mouse.** "que siga el mouse no, es horrible, a lo sumo, que se active en el menu de la nave". Following the mouse is off, and only an option in the ship's menu.
- **S15 Menu.** "el menu de la nave podria mejorar mucho mas".
- **S16 Cursor.** "el mouse tiene como el elemento del hover que indica que es pero vacio entonces queda media mala la caja vacia en el mouse". No empty label box on the cursor.
- **S17 Portals.** "cuando este por entrara a losportales, haga alguna animacion o algo de desintegraicon o algo".

- **S18 Lighter nebula.** "La nebulosa blanca que tambien se genera con el mouse, es demasiado voluminosa y quema la imagen, podrias lograr el mismo efecto con otras texturas". Less mass and no burnt white, at rest and under the pointer; the same prismatic effect carried by texture.

- **S19 Easy to grab.** "Que se pueda clickear mejor la nave espacial."
- **S20 Finish.** "Hay cosas que no estan bien armadas por asi decirlo." An audit of the sky, ship, cabin and places, fixing what is unfinished or inconsistent.
- **S21 Portals.** "me gusta la onda rick y morty de los portales y eso". Portals with that spirit: a living, swirling, luminous green disc that opens out of nothing. Original drawing, in characters.
- **S22 Endless sky.** "al irme a los bordes externos, que empiece a desplazar si me voy a los bordes exteriores y dale mas marge de exploracion, idealmente, que sea como un canvas infinito pero si me voy mucho para la derecha o arriba, aparezca a la izquierda o abajo". Going to the screen's edges moves the sky; there is more to explore; the world wraps around.
- **S23 Rocks.** "que haya rocas flotando y les pueda disparar y hagan algun efecto medio raro con brillos y demas".
- **S24 Fewer dots.** "menor densidad en la cantidad de puntos creo qeu permitira poder agregar otros elementos".
- **S25 Golden rocks.** "Las rocas, les pondria algun tono amarillo o algo, le daria personalidad." Then: "Las rocas estan muy amarillas, solo algunos detalles, no 100%".
- **S26 Prism colours.** "el color ese prisma, no me gusta como se complementan el celeste rosa y verde [...] tienen que ser complementarios pero esos colores se ven como cutres".
- **S27 The new sky.** With three pictures, described in L27: "EL primero, me gsuta la paleta de colores y el dibujo. EL segundo, me interesa, la composicion de los colores, variedad y densidad en los elementos y el tercero, me gsuto el patron, efecto de movimiento y combinacion de colores". It replaces S10, S18's Veil and S26's prism.
- **S28 Touch.** "Podrias mejorar un poco la experiencia mobile de navegacion, si voy a los bordes externos se dificulta navegar".
- **S29 No selecting.** "veo muy mal que al clickear muchas veces me permita copiar, eso, corregirlo tambien".
- **S30 Vibrant ship.** "habria que hacer mas vibrante a la nave".
- **S31 Drift and boost.** "agregarle alguna mecanica para derrapar o algo con shift y acelerar mas con el ctrl, mejoraria la navegación y seria mas divertido".
- **S32 Hover.** "que el mouse sobre la nave al hacer hover, sea mas claro".
- **S33 Tutorial.** "en el primer render uqe te explique como navegar, o sea, entras a la pagina y ya pilotas, hace un tutorial explicando todo".
- **S34 Score streak.** "genera un scorestreak sincronizado con el localstorage contabilizando las rocas destruidas".
- **S35 More looks.** "agrega mas variedad de colores a las nvaes y auras/estelas".

## Tasks

- [x] **T1** (S1-S4, S6) Playable directions in `design/nave/` and the rules in `DESIGN.md`; the user chooses.
- [x] **T2a** (S7-S9) The ship itself: solids, hangar, flight, particles, sound; seen before it goes on.
- [x] **T2b** (S1-S5) The ship on the site: ring, corners, entering, idle.
- [x] **T2c** Fixes from the independent verification.
- [x] **T4** (S10) Prismatic galaxy: variants on the real sky, the user picks, then build it.
- [x] **T5** (S11) Ship paint and auras.
- [x] **T6** (S12-S14, S16, S17) Controls, shooting, cursor, disintegration. S15 (the menu) goes with T5.
- [x] **T7** (S18) Lighter nebula: textures on the real sky, the user picks.
- [x] **T8** (S19, S20, S22) Endless sky, edge scrolling, an easy ship to grab, the audit.
- [x] **T9** (S21, S23, S25) Portals and rocks. S24 goes with T7.
- [x] **T10** (S25) Rocks with gold details only (`af8cf7c`).
- [x] **T11** (S26, S27) The new sky: palette, spirals, planets, comets.
- [x] **T12** (S28, S29, S31) Touch that does not depend on the edges, nothing selectable in the sky, drift and boost.
- [x] **T13** (S30) A vibrant ship that stands out over the galaxies.
- [x] **T14** (S32, S33, S34) Clear hover, piloting from the start with a tutorial, and the streak.
- [x] **T15** (S35) More paints and auras, and trails to choose.
- [ ] **T3** Verify, measure, deliver.

## Log

- **L1 (2026-12-27, user):** "Me interesa que las 4 esquinas, es decir, el VEr intro, el patriciopastor_ con el CERRAR SESION y el patriciopastor arriba a la izquierda. NO se parece e nada los diselos, queda muy raro, desalineados, podria mejorar muchisimos mas, siendo que el usuario podria indicarlo alguna navecita y que esa navecita este hecha en ascii y sea como algo interactivo, pero super interesante, que por ejemplo, si te meteres con la navectia a la estrella o a un portal, puedas seguir navegand desde la vista y si lo dejas de usar, queda flotando por ahi, pero siempre sin molestar con los objetos principales de la pantalla que estemos viendo en el momento"
- **L2 (2026-12-27, user):** "Y segun el criterio de diseño que tengas y puedas determinar, agregalo a las rules."
- **L3:** directions in `design/nave/`: `01-la-nave-es-el-menu.html`, `02-tablero.html`, `03-estela.html`.
- **L4 (2026-12-27, user choice):** "La nave es el menú" (`design/nave/01-la-nave-es-el-menu.html`). The other two are alternatives.
- **L5 (2026-12-27, user):** "Menos puntiaguada la nave y que se pueda seleccionar un estilo de nave: https://ar.pinterest.com/pin/783415297686884495/ Pero tambien que parezca medio 3D y tenga particulas que lo hagan interactivo, sonido, etc etc. pero bien armado, es algo porductivo y tiene que quedar en un alto nivel. lo mismo las fisicas y todo. continua" Then: "Obivmanete armado con codigo Ascii y perspectiva"
- **L6 (2026-12-27, user):** the Hashi and Moyo logos (`1b6856e`) go out with the ship: "No, publica todo junto vamos".
- **L7 (T2a done, 2026-12-27):** `src/features/ship/` (Ballena, Grillo, Mula, Aro). 88 ship tests; full suite 4865 passed. At 2x throttle a redraw takes 0.65-1.03 ms on average, 0 frames at rest. Sound measured, not heard. Contact sheet reviewed by the parent. API for T2b: `loadShip()` → `createShip(host, { size, reduced, onFrame, onEvent })` with `setWorld`, `place`, `driftTo`, `take`, `steer`, `release`, `enter`, `leave`, `hush`, `setSoundOn`, `setShip`, `setReduced`; `loadHangar()`.
- **L8 (T2b done, 2026-12-27):** the ship is on the site (`5b1fb7b`, `b9fc73c`, `1a90175`). 17 of 17 pointer flights in a real browser; idle ship visible and overlapping nothing at four sizes; at 2x throttle flying adds 1.3 ms per frame, 60 fps. Keys open the ring, choose ships and fly; a crude key autopilot never slowed down enough to enter a star.
- **L9 (2026-12-27, user):** "SUbilo ahora asi lo pruebo, porque no lo puedo probar desde aca". Published before the independent verification and the native review finished; what they find goes in a follow-up.
- **L10 (2026-12-27, user, after trying it live):** "Idealmente podria la galaxia en vez de ser naranja amarilla ser mas blanca con celeste, verde rosa, mas como prismatico y que  permita que le pueda colocar a la nvade otros colores y algun que otra aura"
- **L11 (2026-12-27, user, after flying it live):** "SE siente bien el manejo, seria ideal para mi que sea, felchas de adelante y atras, para avanzar y retordecer y las de a y d o izq y der rotan la nave, es mejor experiencia. Y que el espacio dispare. Despues, que siga el mouse no, es horrible, a lo sumo, que se active en el menu de la nave y que el menu de la nave podria mejorar mucho mas ademas el mouse tiene como el elemento del hover que indica que es pero vacio entonces queda media mala la caja vacia en el mouse y que cuando este por entrara a losportales, haga alguna animacion o algo de desintegraicon o algo."
- **L12 (decisions):** a finger still leads the ship on touch, the only way there; a tap on empty sky shoots. Shots never open, close or destroy anything that matters: dust bursts and comes back, a star only rings.
- **L13 (2026-12-27, user choice):** galaxy A, "Prisma" (branch `feat/prism`, worktree `/var/tmp/ml-prism`; captures `/tmp/ml-ship/prism/`).
- **L14 (2026-12-27):** controls and Prisma merged at `6855f8e` (5170 tests, real keys flown on the build, 60 fps) and published. T5 with S15, the cabin, in progress.
- **L15 (2026-12-28, user, on the live site):** "La nebulosa blanca que tambien se genera con el mouse, es demasiado voluminosa y quema la imagen, podrias lograr el mismo efecto con otras texturas y demas"
- **L16 (2026-12-28):** the cabin (S15) with six paints and three auras (S11) is built and published: 5226 tests, captures reviewed at five sizes. Not tried on real phones, Safari or the T470s.
- **L17 (2026-12-28, user, on the live cabin):** "Algo que debe mejorar es Que se pueda clickear mejor la nave espacial. Hay cosas que no estan bien armadas por asi decirlo. Y tambien, me gusta la onda rick y morty de los portales y eso. Otra cosa, al irme a los bordes externos, que empiece a desplazar si  me voy a los bordes exteriores y dale mas marge de exploracion, idealmente, que sea como un canvas infinito pero si me voy mucho para la derecha o arriba, aparezca a la izquierda o abajo. Y que haya rocas flotando y les pueda disparar y hagan algun efecto medio raro con brillos y demas. Despues, menor densidad en la cantidad de puntos creo qeu permitira poder agregar otros elementos"
- **L18 (decisions):** the stars wrap around a larger world; the gas does not repeat, so going around never shows a seam. Rocks break and come back later; nothing that matters can be destroyed.
- **L19 (2026-12-28, user choice):** nebula texture 3, "Velo": "La 3, zarpada". Being finished in `feat/prism`.
- **L20 (2026-12-28, user):** "Publicalo ahora antes de probar tanto" and "Y deja la rama pusheada todo, tengo que apagar la computadora". The Veil with the cabin was pushed to `main` (`5336887`).
- **L21 (state when the computer was turned off):**
  - `feat/ship`: T8 (endless sky, edge scrolling, easy ship, audit) built but **not finished or published**: its worker was stopped during its last browser checks. Type errors at the stop: 0. Next: full suite, merge `feat/prism`, fly it, publish.
  - `feat/prism` (worktree `/var/tmp/ml-prism`): the Veil, published, plus T9's first pieces (rocks, portal disc) as work in progress, not used by the site.
  - Merging: the Veil reads position only through `uPan` and `uCellFrom`; keep the even `firstCell` and its four spare rows; change `dusty` in the shader and `loose-stars.ts` together; the gas and dust do not wrap.
  - Scratch copies: /var/tmp/ml-cabina.BsN8 /var/tmp/ml-cabina.CiRHnL /var/tmp/ml-live-profile /var/tmp/ml-mundo.m1rd /var/tmp/ml-prism /var/tmp/ml-rocas.ucK3 
- **L22 (2026-12-31):** T8 merged with the Veil: 5360 tests; in the built page the sky wraps by its edge, "Volver al inicio" shows, Home returns, one click on the ship's wing opens the cabin, 60 fps, no errors. Its worker was cut off by the network before its report, so its audit list is lost.
- **L23 (2026-12-31, user, on the rocks' sheet):** "Las rocas, les pondria algun tono amarillo o algo, le daria personalidad."
- **L24 (2026-12-31):** T8 published (`8997c3b`, Vercel green). `feat/prism` merged into `feat/ship`; the rocks are now gold ore (S25).
- **L25 (2026-12-31, decisions for T9's integration):** the user asked for rocks that float and break (L17), so `DESIGN.md`'s "shots never remove anything" and "nothing moves for no reason" give way for rocks only; stars, names, places and controls stay untouchable.
  - Rocks live inside `.sky`, over the canvas and under the stars' names and the memory star, so they zoom away with the sky and no page, panel or dialog is ever under them. Outside the sky view they freeze.
  - A green disc opens where the ship goes in and another where it comes out: under the hull, over the page. At a star it opens as soon as the ship stays on it (the dwell), never for passing by. The ship comes out about 0.2 s after its disc starts to open. Both close by themselves, also when the ship is let go or something interrupts the trip.
  - A parked ship is not moved by a rock: the rock goes round it. A flown one is pushed back, with the same knock as an edge.
- **L26 (2026-12-31, user, on the gold rocks and their veins):** "Las rocas estan muy amarillas, solo algunos detalles, no 100% Otra cosa, el color ese prisma, no me gusta como se complementan el celeste rosa y verde, podria mejorar un poco mas eso, tienen que ser complementarios pero esos colores se ven como cutres"
- **L27 (2026-12-31, user, with three pictures instead of choosing a prism):** "EL primero, me gsuta la paleta de colores y el dibujo. EL segundo, me interesa, la composicion de los colores, variedad y densidad en los elementos y el tercero, me gsuto el patron, efecto de movimiento y combinacion de colores"
  - First: a dithered pixel galaxy, tilted: pink-white core, magenta, deep purple arms, an ice-blue arm, a stream of night blue falling to a planet with a white rim; short diagonal comets, small star clusters. Void `#0B0613`.
  - Second: planets that differ in size, colour and texture (grey with stripes and a cyan ring that sheds amber debris, coral, small blue with a ring), small meteors, fine star dust; coral and amber against teal-black.
  - Third: spirals of square cells whose size follows the density, winding along a diagonal stream; magenta and cyan arms, orange sparks between them, plus-shaped stars; it reads as moving.
- **L28 (2026-12-31):** T9 and T10 published (`b043796`): 5498 tests; flown on the build with 60 fps, no errors, no rock over a name, both discs open and close on the way in and back. T11, the new sky, is being built in `feat/prism` (worktree `/var/tmp/ml-prism`); its captures go to the user before it is published.
- **L29 (2026-12-31, user, on the built page):** "Publicalo". T11 published: 5529 tests; on the build 60 fps, no errors, rocks and portals still work over it. Known weak points: comets are small, and some far views are mostly void. Not tried on real phones, Safari or the T470s.
- **L30 (2026-12-31, user, from an iPhone inside Instagram's browser, with a capture):** "Podrias mejorar un poco la experiencia mobile de navegacion, si voy a los bordes externos se dificulta navegar g tambien, veo muy mal que al clickear muchas veces me permita copiar, eso, corregirlo tambien. Despues, habria que hacer mas vibrante a la nave y agregarle alguna mecanica para derrapar o algo con shift y acelerar mas con el ctrl, mejoraria la navegación y seria mas divertido". In the capture the ship, dark blue and thin, is lost over the galaxy.
- **L31 (decisions):**
  - Touch flight is a stick that starts wherever the finger lands: the ship goes the way the finger has moved from there, faster the farther. It replaces "the ship goes to the finger", which needs the screen's edges, where the phone has its own gestures. The view keeps the ship away from the edges. Pushing the stick past its end is the boost; a hard turn while boosting drifts. A quick tap still shoots, with a second finger too. The stick is drawn small and faint where the finger landed.
  - Unflown, dragging the sky starts anywhere, with inertia, and never needs an edge.
  - `Shift` drifts: the nose turns freely and faster while the ship keeps sliding the way it went, with sparks from its side; letting go gives a small push along the nose, larger the longer the slide.
  - `Ctrl` boosts, and so does a double tap of forward, held. `Ctrl+W` closes the tab and no page can stop it: while flying with both down the page asks before leaving; other `Ctrl` combinations of the flight keys do nothing else.
- **L32 (2026-12-31):** T12 and T13 merged. Tried in Brave with keys and as a 390 px phone: 415 px/s plain and 746 boosted, the ship stays in the middle of the screen however near an edge the finger is, nothing gets selected. Beside an edge the stick counts a shorter way as all of it. A real iPhone, the copy menu of a long press and the sound are not tried.
- **L33 (2026-12-31):** published after a last fix: shots fired at rest pushed the ship back onto a star, which took it in; now recoil never enters anything and no star pulls a ship that is only shooting. 5718 tests.
- **L34 (2026-12-31, user, after flying the published version):** "Primero, que el mouse sobre la nave al hacer hover, sea mas claro y en el primer render uqe te explique como navegar, o sea, entras a la pagina y ya pilotas, hace un tutorial explicando todo y genera un scorestreak sincronizado con el localstorage contabilizando las rocas destruidas. Y agrega mas variedad de colores a las nvaes y auras/estelas"
- **L35 (decisions):**
  - Whoever gets to the sky is already flying the ship, on every visit; this replaces "flown only after taking the controls". A click or a tap on a star, a name or a control still does what it always did, so nobody has to fly. `Esc` still lets go, and a visitor who let go stays so for that visit.
  - The tutorial comes once per device, one thing at a time, each step passed by doing it: fly and turn, boost, drift, shoot a rock, enter a star. It never blocks the sky, can be skipped at any moment, and is repeated from the cabin.
  - A rock counts when it opens. Another one in time makes the streak grow; the total, the best streak and the current one live in localStorage and follow the other tabs. It is shown only once there is something to count.
  - The trail is chosen apart from the paint; "la de la pintura" is the first one.
- **L36 (2026-12-31):** T14 and T15 merged and published: 5953 tests. Tried in Brave as a new visitor, with keys and as a 390 px phone: every step of the tutorial passes by doing it, four rocks in a row gave x4 and stayed in localStorage, the second visit flies without the tutorial, 60 fps boosting with the heaviest trail and aura. Known: the tutorial's panel may cover a passing name for a moment. Not tried: a real phone, the sound, a screen reader, the T470s.
