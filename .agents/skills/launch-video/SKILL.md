---
name: launch-video
description: Make a short launch video (1920x1080 MP4 plus an outro PNG) that demos a Got Skills feature, built from the real app running a demo scenario on mock data, with added camera, cursor and caption motion. Use when asked for a launch video, demo video, feature teaser, announcement clip or release video for Got Skills, or a video for a release post.
---

# Launch videos

A launch video is 20–30 seconds: the app goes through one story in two or three beats, the camera punches in on each, a caption names it, and an outro card closes. Frames are rendered one by one in headless Chromium, with every animation paused and seeked to each frame's time, so the output is the same on every render.

The UI in the video is the real app. A demo scenario (`app/demos/scenarios/`, see `docs/demos.md`) drives the app on the fake backend and calls `beat(name)` at each moment the video needs. `npm run demo:record <scenario> --beats` freezes each beat into a static HTML page. A **story** stacks those pages and adds the motion: the camera, cursor, pops, glows, typing and captions. Re-running the scenario after a UI change refreshes the video.

This skill is adapted from T3 Code's launch-video skill (see `LICENSE`).

## Workflow

1. **Learn the feature.** Read the PRs and the components it touches. Write down the one thing a user can now do that they couldn't before, in the user's words.
2. **Write the story** before any code: who the user is, what they want, and two or three beats that get them there, each with a caption. Show it to the maintainer if the angle is a guess.
3. **Freeze the beats.** Add `beat('<name>')` calls to the scenario that walks the flow, or write a scenario, at every moment the story needs: before and after each payoff. `beat` does nothing in normal recordings, so the walkthrough is unchanged. Then, in `app/`:

   ```sh
   npm run demo:record <scenario> --beats
   ```

   Beats go to `app/.demo-output/<scenario>/beats/`, with a screenshot of each in `shots/`. If the scenario needs data the seeds don't have, add it to a seed (`app/src/renderer/src/demo/seeds.ts`); never paint it into pixels.

4. **Create the story:** `.agents/skills/launch-video/scripts/new.sh <slug> <scenario>` writes `app/demos/stories/<slug>/story.html` from the template, with the scenario and the app version filled in. Stories are kept in git, so a video can be re-rendered after a UI change. Add one `<iframe data-beat>` per beat, and write `setup()` and `placeCursor()` (see Anatomy).
5. **Find targets** in a beat: `node .agents/skills/launch-video/scripts/find.mjs app/.demo-output/<scenario>/beats/<name>.html "<text>"` prints selectors and boxes for the elements containing that text and their ancestors, `data-testid` first.
6. **Probe** with contact sheets at every beat, fix, repeat: `.agents/skills/launch-video/scripts/sheet.sh <slug> 1,4.5,8,12,16,21,26`, then Read the `sheet.png` it prints. The times are video seconds (after `Kit.timeline`), not animation seconds. Read the full-size frames in `probe/` to check small text. A probe takes about 2 s a frame.
7. **Render:** `.agents/skills/launch-video/scripts/render.sh <slug>` writes `got-skills-<slug>.mp4` and `outro.png` to `app/.demo-output/launch/<slug>/`. A 30 s video takes a few minutes.
8. **Hand back** with the video and outro embedded (`![...](/abs/path.mp4)`), the caption copy, any `Kit.text` edits, and anything you assumed rather than checked.

`sheet.sh` and `render.sh` assemble `app/.demo-output/launch/<slug>/` each run, from the story, the kit, the fonts, the app logo and the beats of the scenario named in the story's `kit-scenario` meta. Everything generated stays under the git-ignored `app/.demo-output/`.

The scripts need `app/node_modules` (`npm ci` in `app/`), Playwright's Chromium (`npx playwright install chromium` in `app/`, or `CHROME=/path`), and `ffmpeg` and `ffprobe` on `PATH`.

## Traps

- **Fonts.** The app uses the system font stack. Freeze and render on the same machine, and make release videos on macOS, so the app shows in SF Pro as users see it. On Linux the app falls back to another font and some symbols render as boxes.
- **Leaks.** Seeds hold fictional data, but grep the beats for the real username, hostname and home path before rendering.
- **Live state isn't frozen.** A beat keeps the DOM, input values and scroll offsets, but not focus rings, text selection or hover. Add what the story needs with `Kit.glow` or `Kit.css`. `beat()` parks the pointer outside the app, so no hover state is frozen in.
- **The colour scheme is pinned** when a beat is frozen, from the seed's theme ("system" freezes as dark).
- **The app's own animations** are frozen into the beat and seeked with the story, which can leave text invisible. Cancel them in `setup()`: `Kit.beat('<name>').contentDocument.getAnimations().forEach((a) => a.cancel())`.
- **A capped, scrolling area** freezes at different scroll offsets per beat. Freeze where nothing needs to scroll, or uncap it with `Kit.css`.
- **Two animations on one property** of one element fight: the later one wins for its whole fill. Give an element one animation per property, as `Kit.beats` does for visibility.

## What makes a good launch video

These corrections came from T3 Code's maintainers reviewing their videos, and apply to any app.

- **It must look like the real app.** Stage the real flow; never hand-build a mock of a screen.
- **Punchier than the app.** Extra motion is welcome (pops, glows, punch-ins, typing), as long as every pixel it moves is the real UI.
- **Readable on a phone.** Captions are 40px; zoom the camera 1.5–1.9× onto whatever the beat is about. If text is under ~14px after zoom, zoom further or cut it.
- **Slow enough to follow.** Slow the key interactions to 0.6–0.8× and hold 0.8–1.5 s after each payoff. A viewer must see the result before the next beat starts.
- **A realistic example.** The demo has to be something a user would really do.
- **Distinct features read as distinct.** Two features get two numbered captions and two clearly separate payoffs, never one blended beat.
- **Only shipped things.** Before showing a screen, check it ships enabled. Ask when unsure.
- **Fictional demo data.** Registries like `acme/skills`, made-up people with `@example.com`. No real people, teams, emails or repositories.
- **Timing is checked, not assumed.** Typing must finish before the cursor clicks, a result must appear before it is read, and card text must not overflow. The contact sheet catches these; full-size probe frames catch the rest.

## Look

From `app/src/renderer/src/styles.css`, dark theme:

- Background `#09090b` with a faint accent glow at the top (`rgba(169,139,245,.12)`).
- Text `#ededf0`, muted `#8d8d97`, faint `#80808b`.
- Surfaces `#111114` and `#18181c`; borders `#232328`.
- Accent `#a98bf5`, success `#4ade80`, amber `#fbbf24`, red `#f87171`.
- Captions and the outro use Inter, with JetBrains Mono as `JB` for versions and URLs.
- The logo is `app/src/renderer/src/assets/logo.svg`.

## Anatomy of a story

Everything runs on one clock in **animation seconds**. capture.mjs serves the working folder over HTTP, loads the beats, calls `setup()`, seeks to `layoutTime`, calls `placeCursor()`, then seeks every animation (in the story and inside each beat) to each frame's time.

- **Canvas** 1600×900 CSS px, rendered at device scale 1.2 to 1920×1080.
- **The window.** `Kit.fitWindow()`, called first in `setup()`, sizes `.app` and its iframes to the viewport the beats were frozen at (the `kit-viewport` meta, the main window's 1180×760) and scales and centres the window inside a 1520×760 box at (40, 26), above the captions. `Kit.fitWindow` is this repository's addition to the kit. At 1180×760 the scale is 1, so beat point (x, y) is canvas (210 + x, 26 + y).
- **Targets** are `"<beat> >> <css>"` (or `"* >> <css>"` for every beat). Prefer `data-testid` from the components' `*.testIds.ts`, then `aria-label`; `find.mjs` prints them. Attribute selectors such as `[data-testid$="/code-review"]` avoid long IDs. A trailing `:text(words)` keeps the matches containing those words.
- **`setup()`**: `Kit.beats([[name, at, fade?], ...])` gives each beat one visibility window. Then the motion, all at absolute times: `Kit.pop / rise / slide / stagger / type / press / punch / fadeIn / draw / reveal` animate elements inside a beat; `Kit.glow(target, at)` draws an accent ring on the story layer, so the app's overflow can't clip it; `Kit.anim` takes raw keyframes; `Kit.css(beat, text)` adds CSS to a beat; `Kit.text` makes a static edit (say so at handback).
- **`placeCursor()`**: wrap in `Kit.measure` and call `Kit.camera(steps)` and `Kit.cursor('#cur', steps)` there. Both take `{ t, on|at: target, ... }` steps measured at `layoutTime` with the camera at rest. Pick a `layoutTime` after every entrance has finished. Camera steps centre `on` at screen height `y` (default 420, clear of the captions) at scale `s`; `on: 'full'` is the whole canvas; repeat a step to hold. Cursor steps with `click: true` draw a ripple; `hidden: true` fades the cursor out.
- **Captions** `.cap`: a numbered chip, a bold lead phrase and a muted rest. Short enough to read in two seconds. Play them with `Kit.captions([[selector, from, to], ...])`, which throws if two overlap.
- **Pacing**: `Kit.timeline([[realSeconds, animFrom, animTo], ...])` maps video time to animation time; `animFrom == animTo` holds a frame. It also sets the video length.
- **Outro** `.outro`: the logo, a two-line headline, "Available now in **Got Skills** `<version>`" and the download URL. Change the headline, keep the rest. Hold it about 3 s.

## Delivery checklist

- [ ] 1920×1080, 30 fps, 20–30 s (`render.sh` prints it).
- [ ] Every beat checked in a contact sheet and at full size.
- [ ] No unshipped feature, real person, real path or real machine name on screen.
- [ ] `outro.png` exported and embedded in the reply with the video.
