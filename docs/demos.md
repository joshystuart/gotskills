# Demo scenarios

A scenario is a scripted walkthrough of the app on mock data. `npm run demo:record <scenario>` in `app/` runs it in Chromium and records a video to `app/.demo-output/<scenario>.webm`, with a visible cursor, readable typing and captions. `npm run demo:record <scenario> --fast` runs it with no pacing and no video, to check it still works. `npm run demo:record` on its own lists the scenarios. `npm run demo:record <scenario> --beats` runs it fast and freezes each `beat(name)` the scenario calls into `app/.demo-output/<scenario>/beats/<name>.html`, for a launch video; `beat` does nothing in other runs. A `--beats` run skips cursor travel and typing delays but keeps the scenario's pauses, so a beat taken after a pause shows the UI once it has caught up.

`npm run demo` serves the same demo app for clicking around by hand.

## How it fits together

- **Demo mode** renders the real `App` with an in-memory fake backend (`app/src/renderer/src/demo/fakeBackend.ts`) instead of the Tauri one. Native UI a browser can't show (the registry menu, the folder picker, the colour panel and the traffic lights) is drawn as HTML stand-ins. Demo code is loaded only behind `VITE_DEMO=1`, so it never reaches a production build.
- **Seeds** (`app/src/renderer/src/demo/seeds.ts`) are named starting states: the registries already added, installed skills, install targets, appearance, and the **remote world** of repositories that "Add registry" can reach. A demo URL picks one with `?seed=<name>`. Seeds use fixed IDs, SHAs and dates, so every recording shows the same data.
- **The driver** (`app/demos/driver/`) performs each action for a viewer: it moves the cursor to the element, acts, and waits for the UI to settle. The clock is frozen, so relative times read the same every time.
- **Component models** (`app/demos/models/`) give scenarios verbs such as `sidebar.typeRegistryName('Acme Team')` or `settings.chooseColour('#7c3aed')`. A scenario's steps receive the models plus `caption`, `pause` and `beat`, not the driver.

## Writing a scenario

Add `app/demos/scenarios/<name>.ts`; the file name is the scenario's name.

```ts
import { ACME_SKILLS_REGISTRY_ID as acme } from '../../src/renderer/src/demo/seeds.ts'
import { scenario } from '../driver/scenario.ts'

export default scenario({
  seed: 'empty',
  steps: async ({ caption, pause, sidebar, registryMenu }) => {
    await caption('Give it a name')
    await sidebar.openRegistryMenu(acme)
    await registryMenu.choose('rename')
    await sidebar.typeRegistryName('Acme Team')
    await sidebar.confirmRegistryName()
    await pause(1000)
  },
})
```

Rules:

- **Scenarios call models, not test IDs.** If a scenario needs an action no model has, add a method to the component's model.
- **Models go through the driver.** A model method performs its visible actions with the `demo` driver (`click`, `rightClick`, `type`, `press`, `hover`, `waitFor`, `waitForHidden`) and never calls Playwright directly. Otherwise the action completes instantly and the video skips the moment it was meant to show.
- **One visible action per method**, named for what the user does, which returns once its result shows (`confirmAddRegistry` waits for the add to finish, `chooseColour` for the panel to close). The scenario owns captions and pauses.
- **Test IDs live per component**, in a sibling `<Component>.testIds.ts` exported as one `as const` object (`sidebarTestIds`). IDs are kebab-case, prefixed with the component, and functions of a stable ID (a registry ID, a skill ID or a `RegistryMenuAction`; for the demo stand-ins, a swatch's colour or a folder's path) for repeated items, never of display names. Components import their IDs from that file, so there are no ID string literals in components. Add test IDs only where a scenario needs them; unit tests keep querying by role and label.
- **Data comes from a seed.** If a scenario needs data no seed has, add it to a seed or add a seed, with fixed IDs, SHAs and dates. The fake backend follows the Rust backend's behaviour; read `app/src-tauri/src/backend/` rather than inventing one.

The first run needs Chromium: `npx playwright install chromium` in `app/`.

## Launch videos

A launch video is a short, polished MP4 for a release post, made with the `launch-video` agent skill (`.agents/skills/launch-video/SKILL.md`). A scenario calls `beat(name)` at each moment the video needs; `npm run demo:record <scenario> --beats` freezes those moments into static HTML pages, and a story in `app/demos/stories/<slug>/story.html` stacks them and adds the camera, cursor, glows and captions. The skill's `render.sh <slug>` renders the story frame by frame to `app/.demo-output/launch/<slug>/`. Stories are kept in git, so after a UI change, re-freezing the beats and re-rendering updates the video.

`app/demos/stories/add-rename-recolour-install/` is the first one, over the scenario of the same name. `app/demos/stories/feature-tour/` tours the main features over the `feature-tour` scenario: a GitHub registry, a local folder registry, renaming and colouring, reading a skill's `SKILL.md`, installing, and updating after the team pushes a change (the `later` versions of a seed's remote).
