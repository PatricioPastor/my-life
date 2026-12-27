# Fast start on integrated graphics

- **Locator:** `odd/tasks/fast-start.md`, branch `feat/fast-start` from `main` @ `b02140f`. Delivery: `single-pr`, push with the user's approval.

## Specs

- **S1.** "En mi thinkpad t470s anda muuuuy lento, realmente, el inicio mas que nada. Podriamos optimizar el inicio?" The portal, the crossing and the sky must run smoothly on an Intel HD 520/620 with a dual-core U CPU. Its browser reports WebGL and Canvas as hardware accelerated, so the software-only light mode does not help.
- **S2.** The look stays the same on machines that already run well.
- **S3.** A device that still cannot keep up loses resolution or frame rate by itself, from measured frame time, without flicker or a visible jump.

## Tasks

- [x] **T1** (S1-S3) Sky: gas field once per cell in a small texture, skip sparkles out of reach, non-blocking shader compile, adaptive resolution. Route: worker.
- [x] **T2** (S1-S3) Portal: glyphs drawn on the GPU in one call, adaptive frame cap, 2D fallback. Route: worker, in parallel.
- [x] **T3** Measure before and after with the same harness, visual comparison, deliver.

## Log

- **L1 (2026-12-26, user):** "En mi thinkpad t470s anda muuuuy lento, realmente, el inicio mas que nada. Podriamos optimizar el inicio?" Then, about WebGL and Canvas in chrome://gpu: "Si, ambas dicen eso."
- **L2 (diagnosis, RX 6500 XT and i7-9700, 1080p):** sky GPU 3.05 ms per frame today, 0.99 ms with the field per cell plus the sparkle cutoff (at most 1/255 of difference). HD 520/620 estimate: about 40 ms today at 1080p, 70 ms at 1440p (plus or minus 50%). Portal idle main thread 18.5 ms at 2x throttling and 2 cores, most of it about 2,250 `fillText` per frame; crossing 32 fps. A 2D `drawImage` glyph atlas was slower than today. The sky behind the portal is already paused; bundle, probe and cursor are minor.
- **L3 (T1 evidence, RX 6500 XT):** sky GPU time 2.88 to 0.26 ms at 1080p and 5.2 to 0.42 ms at 1440p back to back; 2.93 to 1.24 ms and 4.97 to 2.17 ms for spaced-out frames (2.4x, a little under the 2.5x target). At most 2/255 of difference on real pages. Longest main-thread wait to compile: 69 to 0.4 ms. Slow devices step down 1, 0.75, 0.6, then 30 fps, chosen from a hidden sample behind the portal. Not tested on Intel hardware, Firefox or Safari.
- **L4 (2026-12-26, user):** "la mira uqe apunta, queda por debajo de los modals": fixed. "todo lo que sea scrolleable tiene que estar estilizado y tener un scroll smooth behaviour": rule in `DESIGN.md`, base styles and test.
- **L5 (T2 evidence, i7-9700 throttled 2x on 2 cores, 1080p):** portal idle 53 to 60 fps and 16 to 1.8 ms of main thread per frame; crossing 19-40 to 56-57 fps and 20-49 to 4.3 ms. At 4x: idle 37 to 60 fps, crossing 17-25 to 52-53. Finished portal within 15/255 of today on any pixel, 0.3 on average. Falls back to 2D without WebGL2, on context loss and on software rendering. Not tested on Intel, Windows, Firefox or Safari.
- **L6 (T3, final build against production, RX 6500 XT, 1080p):** at 2x throttling portal 48 to 61 fps, crossing 41 to 58; at 4x portal 31 to 61, crossing 22 to 55; sky 61 throughout; no page errors. Test suite green three times in a row after unmounting a leaked hook and widening one wait. Pending: the user's own T470s.
- **L7 (2026-12-26):** published to patricio.ar with the user's approval ("Sí, publicar"), main @ 4656579. Waiting for their T470s.
- **L8 (2026-12-27, user, on their T470s):** "ANDA BIEN AHORA". S1 confirmed on the real machine.
