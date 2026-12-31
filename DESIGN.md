# Design

How this site looks, moves and speaks. Read it before changing anything a visitor sees.

- **Exact values:** [`design/system.md`](design/system.md)
- **What inspires it:** [`design/references/`](design/references/README.md)
- **Explorations:** `design/<name>/`, one folder per design

## The idea

The site is a night sky made of characters and dots. You arrive through a portal, land among stars, and each star opens a part of my life. It should feel like exploring a place, not browsing a website.

Three things follow from that:

1. **The place comes first.** No header, menu or footer over the sky. Navigation is contextual and quiet.
2. **Everything is text or dots.** Glyphs and halftone cells carry the image. Photos and videos belong to the content, not to the decoration.
3. **Nothing is in the way.** Entering takes one click. An effect that delays an action is wrong, however good it looks.

## Color

- A violet-black void, light ink, and the colors of the galaxies: plum, magenta and hot pink up to a blush core, against one cold arm of ice, night blue or cyan. No green and no mint: they fight the pink.
- Colors go dark to light in flat tones, with an ordered dither between two of them. Never a gradient, a blur or a fog.
- Amber and coral are sparks: single cells in the stream, the debris of a planet, and one planet. Never a field of them, and never in the portals or the names.
- The rocks are dark slate with a few threads and specks of gold, never a gold rock. Their light shows only where they crack. The gold is always duller than `--signal`, so it never reads as something to press.
- The ship goes in and comes out through a disc of thick green light, there only while it passes. Nothing else is that green.
- Rich where there is a galaxy, a stream or a planet, and clean between them: over 80% of the resting view is void, and near-white stays under 3%, in the cores. `src/features/sky/sky-light.test.ts` enforces it.
- A star, its name and the title of its place share one color. The gas opens a lane for each star and its name, and the name still stands on a soft patch of void.
- `--signal` yellow marks what matters: the primary action, focus, a marked phrase. It is a border or a line, never a fill or a long text.
- One accent per scene. The memories are another place: no galaxies there, but deep blue, violet and magenta light.
- Never tell a state with color alone. A locked star also has a padlock and a dashed ring.

## Type

| Family | For | Not for |
| --- | --- | --- |
| Silkscreen | Short labels and buttons, 12 px | Sentences to read |
| Doto | Titles of places and entries | Anything under 28 px |
| Spectral | Reading: stories, writings, explanations | Controls |
| Gambarino | The intro's phrases | Anything else |
| Switzer | Case studies | Anything else |

- Reading columns are 640 px wide at most, 18 to 21 px, with generous line height.
- Gambarino and Switzer load only from the Fontshare API. Their files are never committed: the license forbids it.

## Shape and space

- Square corners, one-pixel lines, no shadows and no cards. Alignment and space make the groups.
- Use the spacing tokens. Touch targets are at least 44 px, and buttons 48 px.
- Toolbars are one line. In the editor the bar slides away while writing.

## Glyphs

- Characters follow the form they draw: around a ring, along a branch.
- Each material or place may have its own alphabet.
- Density makes the light. Shadow is empty black, not gray characters. The ship is the exception: under each of its characters there is a deep tone of its paint, always darker than the character, so no sky shows through it.
- The sky is made of square cells on one grid. How much gas there is shows in the size of each square, from a speck to nearly its whole cell.
- A galaxy is a drawing: a few arms that wind out of the core, clean on the side they turn to and frayed on the other, with dark gaps between them.
- What touches the gas, a pointer, a star or a shot, bends the arms it has: it never makes gas in the void, breaks an arm or knots it, and it is over in about two seconds.
- A planet is a ball in smaller squares, lit from up and to the left, with a shadow side. No two share size, color and skin.
- Never use glyph art for something that has to be read or pressed.

## Motion

- Motion explains where you are going or what changed. Otherwise it does not exist. The exceptions are in the sky: the galaxies turn, slowly and without end; a comet falls now and then; and the rocks drift, because they are there to play with.
- What turns runs along the arms toward the core, the inner parts sooner. Squares grow and shrink as it passes; none blinks.
- Controls take 160 to 360 ms with `cubic-bezier(0.23, 1, 0.32, 1)`. Crossing the portal takes 1.5 s at most.
- Actions work while an animation plays.
- With `prefers-reduced-motion`, content appears in place, without travel, and the sky is one still picture with no comets.

## Scrolling

**Everything that scrolls has the site's scrollbar and scrolls smoothly.** Both come from the base styles in `src/app/globals.css`, so a new scrollable area gets them with no extra code.

- Never hide or restyle a scrollbar in a component.
- Smooth scrolling turns off with `prefers-reduced-motion`.
- To move a scroll from code, use `scrollTo` with its behavior. Never assign `scrollTop`. Use `"instant"` only when gliding would confuse, such as opening the next step of a form at its top.
- An area inside a panel contains its own scroll (`overscroll-contain`).

`src/shared/ui/scrollbars.test.ts` enforces these rules.

## Exploring the sky

The sky has no end. The visitor flies the ship through it from the start, and the sky goes with it. Whoever lets go of the ship moves it by dragging it, by taking the mouse to the screen's edges, with the trackpad or the arrow keys. Going far enough one way comes back from the other. `Home` or a double tap goes back to the start.

- The world is about 2.6 screens wide and 2.2 tall before it comes around, 2.6 on a side under 640 px. The resting view still has everything that matters: nothing outside it is needed.
- Coming around is never seen: no jump, no seam, nothing popping in or out on the screen.
- The galaxies hang along one loose stream of night blue, magenta and cyan that goes round the world. Everything large comes round with it: five galaxies and six planets, each in its place.
- A finger takes it from anywhere, a star and its name too, and a flick goes on gliding. Nothing on a phone ever needs an edge: the phone's own gestures live there.
- It moves as one picture and stays where it is left. The mouse moves it only by staying a moment in the outer strip, slowly at first; never over a control, and never as the pointer just crosses to leave the window.
- A few rocks float in it, far apart. They go round the stars, their names, the planets, the memory star and the calm corners, and are always drawn under words and controls. Inside a place they stop, and with less motion they are still.
- What hangs in the sky moves with it. What is a control stays, and a name fades before it touches the edge.
- No minimap or marks, but for the arrow of the tutorial. One hint, once, and only for a hand that moves the sky. When no star is in sight, one quiet word offers the way back. What is hidden far away is never announced.
- It holds still during a zoom, inside a place and under a dialog. While the ship is flown it follows the ship, and the hand does not move it. When it has to go somewhere by itself, home or to a star the keyboard is on, the ship steps back and is the visitor's again once it is there. The work galaxy does not move.

## Controls over the sky

- A place is not text to take: a press repeated or held on the sky, the ship, a star, a way back or any button selects nothing and opens no menu of the browser's, and while the ship is flown nothing does. What is read, and what is written in a field, can be selected.
- The sky has no loose texts in its corners. What is not a star belongs to one place: the ship, or one line. One exception, because a game needs its count in sight: the rocks opened and the streak, at the top right. It is there only after the first rock, while the ship is flown over the sky, and it fades out under any name or control that comes by.
- Controls that are seen together share one typeface, one size, one margin and one baseline. Never mix Spectral and Silkscreen in the same row.
- Every edge uses the same margin: 48 px, 24 px on a phone, measured to the text and not to the button's padding.
- Show at rest only what is needed at rest. Session, intro and other occasional actions wait until they are asked for.
- Say something once. The visitor's name appears in one place.
- A label names the action: "Ver intro", "Cerrar sesión". The one that starts something new carries `--signal`.

## The ship

The ship is the visitor inside the sky. It is a way to explore, never the only way: every star, portal and action also works with a click, a tap and the keyboard.

- It is a solid made only of characters, seen in perspective. Characters are chosen by light and by the direction of each edge, again on every turn; it is never a rotated or scaled picture.
- The characters hold still: a slow turn changes a few of them at a time, never all, and nothing shimmers.
- A smaller ship has smaller characters, not fewer. Its shadow side stays faintly lit in the shadow of its paint, so the outline always closes.
- Its volumes are rounded and sturdy, never a needle. It leans into turns and shows its side.
- The visitor chooses among a few ships that differ in silhouette, handling and voice, recognisable at their real size: Ballena, Grillo, Mula and Aro.
- It has weight: it gathers speed, slides a little in the turns, brakes over a distance and rebounds softly at the edges. With nothing pressed it settles soon and is completely still.
- Particles answer to something that happened: thrust, braking, a slide, a bump, a shot. Never decoration on a loop.
- Its sound is quiet, made in the browser, starts with the first key or touch of whoever flies it or chooses a ship, never before, and is silenced from its cabin. It is silent while an entry's audio plays. Nothing depends on hearing it.
- It has twelve paints: Nácar (white, and the first one), Brasa, Marea, Jade, Cereza, Noche, Ónix, Rally, Chicle, Monte, Cromo and Dulce. Each one is an idea, never another hue of the same. Each one is a hull from shadow to light, wings and a glass, in colors that stand out from the pink, the violet and the ice. Its own trail leaves in it. Every step of the hull is lighter than the last, on the void and over the gas. Only Marea's glass is `--signal`. A thin band of void goes round the ship, and its rim is lit. The trail dies out in under a second.
- It may wear an aura, none at first: Halo, Órbita, Prisma, Corona, Rayos, Lunas or Eco. They differ in form and movement, not only in color. It is made of the ship's own characters, answers to thrust and to shots, and needs its own room to rest; where there is none, the ship goes without. Still with less motion, and nothing at all when it is off.
- Its trail is chosen apart from the paint: A juego (the paint's own, and the first one), Fuego, Hielo, Iris, Burbujas, Astros, Píxeles and Trenza. Each has its own form as well as its colors, never the portals' green. The engines, the shots, the sparks, the aura and what it leaves as it comes apart take its colors.
- The ship, its paint, its aura and its trail are remembered on that device.
- Touching it opens its cabin: the sky goes quiet and the real ship comes close and turns in the middle, with everything it can be around it. A change is seen on it at once, never in a preview. "Pilotar" is the only button with a border; who is here, the session and the options are quiet, at the foot.
- In the cabin there are no boxes nor headings. Every choice has its name, and the chosen one is lit and has a line. With room all of them are in sight; without it, one quiet line (Nave, Color, Aura, Estela) says which group is there, and the ship does not move when it changes. It never scrolls, from 360 px up; on a phone the ship is on top and what is pressed is under the thumb.
- It is flown like a ship: forward and back push along its nose, left and right turn it, space shoots. The mouse stays the mouse of the sky, unless the visitor turns on in the cabin that it leads.
- `Shift` drifts: the grip lets go, the nose swings sooner and the ship goes on the way it went, with sparks from the side it slides to. It turns round in half the room. Out of it there is a small push along the nose, larger after a longer slide and never large; tapping it gives nothing.
- `Ctrl`, or a double tap ahead with the second held, boosts: 1.7 times as fast, for as long as it is held, with no bar and no limit. The trail is longer and hotter, and the view looks a little further ahead. Both work at once, and end softly.
- The flight's keys do nothing else in the browser, whatever is held with them. `Ctrl+W` cannot be stopped, so the page asks before it closes, only to someone who is flying with both down.
- A finger steers from wherever it lands: the ship goes the way it has moved from there, faster the farther. Past the ring it boosts, and a hard turn then drifts by itself. The stick is a thin ring and a dot under the finger, there only while it is. A quick tap on the empty sky shoots, with a second finger too; one on a star or its name opens it; one on the ship lets it go.
- A finger's ship is kept about the middle of the screen, away from every edge.
- Shots are play: short bursts of characters from its nose. They burst dust and loose stars that come back, and make a star, a planet or a portal ring. Only a rock breaks: it cracks, opens in light, and comes back later where nobody sees it. A shot never opens, closes or removes a star, a name, a place or a control.
- A rock pushes back the ship that is flown, with the knock of an edge. One at rest is not moved: the rock goes round it.
- It crosses a portal by coming apart into its own characters and putting itself together on the other side. Beside something it may go into it already loosens, more the longer it stays, and recovers if it leaves. The place opens at once; the show never delays it. With less motion it only fades.
- A green disc tears open where it goes in, and another where it comes out, just before the ship. At a star it opens when the ship stays, never for passing by. Both are under the ship and close by themselves, also when the trip is cut short.
- Whoever is in the sky is flying it already, on every visit, with nothing to press. It waits for a panel, a notice or a gesture that is going on, takes no focus, and goes into nothing until it is steered.
- `Esc` or a press on it gives the controls back, and so does opening its cabin. From then on the pointer, the arrow keys and touch move the sky, until the visitor chooses "Pilotar".
- Nobody has to fly. A star, a name or a control is pressed as ever, also with the ship over it. `Tab` goes round them, and `Enter` and space are for the one the keyboard is on until the ship is steered again.
- A place that is opened by hand is read as ever: the ship rests in there, and is theirs again in the sky. One it flew into, or after "Pilotar", it goes on flying in.
- Pointed at, or with the keyboard on it, it stops, turns, and answers with a yellow ring that hugs it and what a press does beside it: "Abrir la nave", or "Soltar la nave" when flown. Never over a name nor off the screen.
- The first flight on a device brings a tutorial: fly, boost, drift, shoot a rock, enter a star. One short sentence at a time, in the words of the keys or of the finger that is used, passed by doing it. "Saltar" is always there, `Esc` skips it before it lets go of the ship, and a step nobody passes in 20 s can be left. It lets every press through, goes to the other end of the screen when a name or the ship is under it, waits outside the sky, and is alone: no other hint comes with it. "Repetir tutorial" is in the cabin.
- A rock counts when it opens; a large one, once for each half. The next one in time makes a streak: 12 s at first, half a second less for each rock, never under 7. A streak says its number where the rock opened, larger and with more light up to ten, then goes. A new best is told once. Losing it is silent. The total and the best stay on the device, the same in every tab.
- Flying close to a star wakes it up; staying on it 0.3 s goes in. Letting go of the keys beside it is enough to stay. Passing over with a key held never goes in, however slowly. An entry asks for 0.7 s, because its title is read first; `Enter` opens it at once.
- When the mouse leads the ship, the reticle is a small mark that only says where to: it frames nothing. The keyboard's mark is the ship's own ring; flown, the ship is its own mark, and the ring fades.
- It goes along: the ship that enters a place keeps flying there, and leaves through a portal drawn in that place.
- Left alone, it drifts to the calmest free spot. It never covers or crosses a star, a title, a text or a control, and it moves away when one arrives. Without a free way it goes out of the screen and comes in where it is going. In the sky it is always there at its size; in a text that fills a phone it shrinks into the bar, and only with no room at all it goes away.
- While someone reads or writes, it does not move on its own.
- With less motion it appears where it belongs, without drifting or trail; flown, it drifts and boosts the same, with no sparks and no further view. Its ring, the tutorial and the count are the same, still.
- It costs nothing when still, and it is the first thing to simplify when a device is slow.

## Panels and pointer

- A panel is the void color with a faint border. What is behind it stays faintly visible.
- It opens where it was asked for, traps focus, closes with Escape, and gives focus back.
- The reticle names what it catches only when there is something to say: never an empty box, nor what is already written there. Over the ship it adds nothing: the ring and the name are the ship's.
- The reticle is always drawn above every panel. `src/features/cursor/cursor-layer.test.ts` enforces it.

## Words

- Interface copy is in neutral Spanish, with "tú". It is short and says what will happen: "Entrar de incógnito", not "Comenzar".
- They are "recuerdos", never "memorias".
- An error says what happened and what to do next.

## Performance

The reference machine is a ThinkPad T470s with integrated graphics.

- Aim for 60 fps there, and never drop below 30.
- When a device cannot keep up, it loses resolution or frame rate by itself.
- What is out of sight does not draw.
- Measure before and after touching the sky or the portal.

## Before finishing

- [ ] Works at 360, 390 and 1440 px wide, with nothing cut or overlapping
- [ ] Works with touch, with a keyboard, and with less motion
- [ ] Text contrast is at least 4.5:1
- [ ] Loading, empty, error and no-access states exist
- [ ] Every scroll follows the rule above
