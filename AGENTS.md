## Agent skills

### Issue tracker

Issues and specs live as markdown files under `.scratch/<feature-slug>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five canonical roles (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`), used as-is. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `CONTEXT.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.

# Code Standards

- No `//` or `/* */` comments; JSDoc on declarations is fine. If code needs explaining, simplify it. A test enforces this.

## Running the app

`npm run dev` in `app/` runs the app with hot reload. In a linked git worktree it runs an isolated instance automatically: its own Vite port (printed at startup), its own data directory, and a fake home under `<worktree>/.gotskills-dev/` (seeded with `.claude` and `.codex`), so installs never touch the real agent folders or another worktree's instance. Delete `.gotskills-dev/` to start from a clean slate. The primary checkout keeps the real data and port 1420. Each worktree needs its own `npm ci` and its first Rust build is cold.

## Demo scenarios

When adding or changing a demo scenario, a component model or a `data-testid`, or making a launch or demo video, read `docs/demos.md` first.

## Checks

Run `npm run check` from the repository root before handing work back to the user. Subagents working on part of a larger task run only the checks that cover their change; whoever hands the finished work back runs the full check once.

## Commits

Use Conventional Commits for commit messages: `<type>[optional scope]: <description>` (for example, `feat: add skill search`, `fix(app): handle missing config`, or `docs: update agent instructions`). Add `!` before the colon for breaking changes, or describe them in a `BREAKING CHANGE:` footer.

Don't add author or attribution lines to commit messages, such as `Co-Authored-By` trailers or Claude or Codex names.

## Releases

For a feature or a fix, bump the patch version in `app/package.json` and `app/package-lock.json` in the same PR, because merging a new version to `main` publishes a release. Refactors, tests and docs don't bump.

## Build experiments

Coding-agent setups are compared with [build-bench](https://github.com/joshystuart/build-bench). Run `build-bench all` from the repository root.

- `.benchrc` is the current Experiment: the base commit, the plan, and the Variants with their prompts and skills.
- Prompts live in `.bench/prompts/<variant>.md`. Skills are listed by path in `.benchrc`, not copied into the repository.
- Results go to `.bench/results/`, which build-bench keeps out of git. Don't edit `.bench/` while working on the app.
- A plan in `.scratch/<plan>/` holds only the plan, because build-bench copies the whole folder into every Trial. Reports and notes about past experiments go in `.scratch/build-experiments/`.
