# ATELIER MAISON — Spaces That Feel Like Home

A cinematic, scroll-driven website for a luxury residential interior design studio.
Plain HTML, CSS and JavaScript, with GSAP + ScrollTrigger vendored locally. There is no build step.

## Run it

From this folder:

```bash
python -m http.server 8000
# then open http://localhost:8000
```

Any static server works (`npx serve`, VS Code Live Server and so on). Opening `index.html` directly also works:
the film falls back to streaming the clips instead of loading them into memory.

## Structure

```
index.html            page markup (hero film, sections, footer)
style.css             design system, layout, responsive and reduced-motion rules
script.js             film engine + header, drawer, cursor and section motion
privacy.html          placeholder privacy page
assets/
  video/              7 scene clips, 1920×1080 (desktop)
  video/mobile/       the same 7 clips, 1280×720 (screens ≤ 820px)
  frames/<scene>/     960px JPEG frame sequences (fallback renderer)
  images/posters/     first and last frame of every scene (posters, reduced-motion stills)
  images/             editorial images for the sections
  vendor/             gsap.min.js, ScrollTrigger.min.js (3.12.5)
```

## The film

| # | Clip | Built from |
|---|------|-----------|
| 1 | `exterior-to-interior.mp4` | Architectural walkthrough clip (8s) |
| 2 | `wall-painting.mp4` | Wall-painting clip, 0–2.3s |
| 3 | `lighting-installation.mp4` | Wall-painting clip, 2.3–5s, then spotlights switching on back to front (lighting still) |
| 4 | `carpet-installation.mp4` | Rug unrolling from the fireplace towards the camera (lighting + rug stills) |
| 5 | `furniture-installation.mp4` | Furniture clip, 0–4.4s |
| 6 | `home-decor-styling.mp4` | Furniture clip, 4.4–8s |
| 7 | `final-interior-reveal.mp4` | 2K final still: slow push-in, warming sunlight, flickering fire |

Each clip's last frame matches the next clip's first frame, so the joins don't show.
The generator's sparkle watermark was removed from every frame.

How the engine works (`script.js → Cinema`):

- Scroll progress across the 1000vh hero (820vh on tablet, 680vh on mobile) maps to a scene and a local
  time. A rAF loop eases `p` toward the scroll target. The active `<video>` seeks to that time through a
  queue, so a new seek waits for the previous one to finish.
- Clips are fetched in film order as Blobs. This gives instant seeking with no HTTP range requests, and the
  loader shows clip 1's download progress. Later clips load in the background.
- `requestVideoFrameCallback` marks a seek as done once its frame is presented, with `seeked` as the
  fallback. In the last 7% of each scene the next clip, parked at frame 0, blends in.
- If a clip fails to load, or the average seek takes longer than ~380ms, the stage switches to a
  `<canvas>` frame-sequence renderer. If frames are missing it falls back to the poster stills.
- `prefers-reduced-motion`: no scrubbing. Each scene's finished still cross-fades instead, and text
  fades without moving.
- Edit chapter timing in `index.html`: `data-from="scene:local"` and `data-to="scene:local"`, where local is 0–1.
- Edit scene scroll weights in `SCENES` at the top of `script.js`.

## Rebuilding the clips

The clips were made from the source renders in `Hero Animation/` with OpenCV and ffmpeg.
Encoding: H.264, keyframe every 10 frames, no B-frames, `+faststart`, no audio. This is tuned for scrubbing.

## Before publishing

- Replace `studio@ateliermaison.example` in the CTA with the real address.
- Replace `privacy.html` with the studio's policy.
- Point the Instagram and Pinterest links in the footer at the studio's profiles.
