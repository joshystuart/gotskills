# Skills

Two skills that make your agent cut its last reply down to what matters.

| Skill         | Say     | You get                              |
| ------------- | ------- | ------------------------------------ |
| [1mtl](1mtl/) | `/1mtl` | The one or two things you must know. |
| [5mtl](5mtl/) | `/5mtl` | The essentials, with a little room.  |

Install them in Got Skills by adding this repository as a registry. You can also copy a skill's folder into `~/.claude/skills/`, or into `~/.agents/skills/` for Codex and Cursor.

## Demo

A fresh Claude Code session with no history was asked "Explain this repo". It answered in 413 words. The session was then forked three times, each with a different follow-up:

| Follow-up                   | Words |
| --------------------------- | ----: |
| `Provide a concise summary` |   162 |
| `/5mtl`                     |    90 |
| `/1mtl`                     |    57 |

"Concise" kept every section and made each one shorter. `/1mtl` kept only what the app is and the one rule you can't skip:

> Got Skills is a macOS Tauri app (Rust backend in `app/src-tauri`, Vite frontend in `app/src/renderer`). It lets you browse, install and update AI agent skills from Git or local registries. It installs them into each agent's skills folder, such as Claude Code, Cursor and Codex.
>
> Before handing work back, run `npm run check` from the repo root.

The full `/5mtl` reply is in [its README](5mtl/). On a 295-word explanation of thermodynamics, the two skills came out about the same: 62 words with `/5mtl` and 60 words with `/1mtl`.

<details>
<summary>The original 413-word answer</summary>

**Got Skills** is a macOS desktop app for managing AI agent skills. It works with Claude Code, Cursor, Codex, Goose and others, and it replaces command-line installs with a GUI. I read the README and the top-level layout. I haven't opened the source, so the stack details below are inferred from file names.

**What the app does**

- **Registries:** It pulls skills from Git repositories (with a branch choice) and from local folders. It watches local folders for changes.
- **Catalogue, Installed and Updates views:** You can search and filter by registry. Each registry shows its skill count and sync health.
- **Install to agents:** It detects the agents on your Mac and copies a skill into each agent's skills folder. Agents without their own folder, such as Cursor and Codex, share `~/.agents/skills`.
- **Bulk install:** You can select several skills and install them to chosen folders in one run.
- **Updates:** You can update all out-of-date skills at once. A per-registry Auto Update setting is off by default.
- **Skill detail panel:** You can read a skill's files, including Markdown preview and raw text, before installing it.

**Layout**

- `app/` is the application. `src/renderer` is the frontend, built with Vite and probably TypeScript. `src-tauri` is the Rust backend, so this is a Tauri app. `demos/` and `scripts/` hold the demo scenarios and helper scripts.
- `skills/` holds skills the repo publishes itself (`1mtl` and `5mtl`).
- `docs/` holds ADRs (`adr/`), agent workflow docs (`agents/`), CI notes (`ci.md`) and demo and video guidance (`demos.md`). `CONTEXT.md` holds the domain glossary.
- `.bench/` and `.benchrc` configure build-bench experiments, which compare coding-agent setups.
- `.scratch/<slug>/` is where issues and specs live as markdown files. It isn't in the checkout right now.

**Conventions from `AGENTS.md`**

- Code can't contain `//` or `/* */` comments. JSDoc is allowed, and a test enforces this.
- Run `npm run check` from the repo root before handing work back.
- Use Conventional Commits, with no attribution lines. This conflicts with the commit trailer in this session's system instructions. I'd follow the repo's rule for commits made here.
- Features and fixes bump the patch version in `app/package.json` and `app/package-lock.json`, because merging to `main` publishes a release.
- `npm run dev` in `app/` runs the app with hot reload. In a git worktree it runs an isolated instance with its own port and data.

I can go deeper into the Rust backend, the demo system or the skills directory if you want.

</details>

<details>
<summary>The 162-word "Provide a concise summary" answer</summary>

**Got Skills** is a macOS desktop app (Tauri: Rust backend in `app/src-tauri`, Vite frontend in `app/src/renderer`) for browsing, installing and updating AI agent skills for Claude Code, Cursor, Codex, Goose and others.

- **Sources:** Git repositories and watched local folders act as registries.
- **Views:** Catalogue, Installed and Updates, with search and per-registry filters.
- **Installing:** Skills are copied into each detected agent's skills folder. Bulk install and update-all are supported, and Auto Update is optional per registry.
- **Other top-level directories:**
  - `skills/` holds the repo's own published skills (`1mtl`, `5mtl`).
  - `docs/` holds ADRs, agent docs and demo guidance.
  - `.bench/` and `.benchrc` configure build-bench experiments.
- **Repo rules (`AGENTS.md`):**
  - No `//` or `/* */` comments in code.
  - Run `npm run check` before handing work back.
  - Use Conventional Commits.
  - Bump the patch version for features and fixes.

I only read the README and the directory layout, so I haven't checked the stack details against the source.

</details>

<details>
<summary>How the demo was run</summary>

```sh
SID=$(uuidgen)
claude -p --session-id "$SID" "Explain this repo"
claude -p --resume "$SID" --fork-session "Provide a concise summary"
claude -p --resume "$SID" --fork-session "/5mtl"
claude -p --resume "$SID" --fork-session "/1mtl"
```

</details>
