# 5mtl

**Five minutes to live.** Say `/5mtl` after a long reply to get the essentials, with a little room for the details that matter.

The agent is told:

> Pretend I have 5mins to live; only tell me the most important parts of your reply, so that I can die in peace.

## Demo

After a 413-word answer to "Explain this repo", `/5mtl` gave this 90-word reply:

> Got Skills is a macOS Tauri app (Vite frontend in `app/src/renderer`, Rust backend in `app/src-tauri`) for browsing, installing and updating AI agent skills from Git or local registries. It installs them into each agent's skills folder, including the shared `~/.agents/skills`.
>
> Rules that matter if you work in it:
>
> - Don't write `//` or `/* */` comments in code.
> - Run `npm run check` from the repo root before handing work back.
> - Use Conventional Commits with no attribution lines.
> - Bump the patch version for features and fixes.
>
> Rest easy.

"Provide a concise summary" gave 162 words. [See the full comparison.](../README.md#demo)

Need it shorter still? Use [1mtl](../1mtl/).
