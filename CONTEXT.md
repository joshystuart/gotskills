# Skill Catalogue

This context describes how skill sources contribute to the catalogue presented by the app.

## Language

**Registry**:
A configured source that supplies skills to the app: either a Git repository with one selected branch, or a local folder. A GitHub owner/repository or a folder can be configured only once; changing a Git registry's branch changes that registry.
_Avoid_: Repo, source

**Local Registry**:
A registry whose source is a folder on this computer, read as it is on disk rather than through Git, so uncommitted edits are picked up. Its snapshot is a copy of the skill folders taken at each sync.
_Avoid_: Local repo, dev folder, local source

**Registry Name**:
The name a registry is shown by across the app: a friendly name the user gives it, or, when none is given, `owner/repo` for GitHub, the folder path with home shortened to `~` for a Local Registry, and host/path otherwise. It is display only; a registry is identified by its id.
_Avoid_: Registry label, alias, nickname

**Private Registry**:
A registry hosted in a private GitHub repository and accessed over HTTPS using credentials already available to system Git. The app does not own a GitHub sign-in or credential.
_Avoid_: Private repo, authenticated source

**Registry Snapshot**:
The most recently synced set of skills from one registry. It remains part of the catalogue and may still supply installations when a later sync fails, while its revision and stale state are made explicit.
_Avoid_: Cache

**Disabled Registry**:
A registry whose configuration and snapshot are retained but which does not sync or contribute available skills to the catalogue. Skills already installed from it remain visible as installed-only entries.
_Avoid_: Removed registry, paused sync

**Registry Colour**:
The colour that marks a registry and its skills across the app, either chosen by the user or assigned automatically from a palette. A disabled registry is shown grey whatever its colour.
_Avoid_: Registry dot, tag colour

**Auto Update**:
A per-registry setting, off unless the user turns it on, under which every successful sync brings that registry's installed skills up to its latest snapshot. It only updates installed skills; it never installs, repairs or removes them. It holds back a Flagged Skill, which keeps its installed version.
_Avoid_: Auto sync, auto install

**App Update**:
A newer released version of the Got Skills app, which the app downloads and installs itself. It is separate from a registry's Auto Update, which updates installed skills.
_Avoid_: Auto update, self update

**Catalogue**:
The combined collection of skills supplied by all configured registries.
_Avoid_: Registry, repository

**Skill**:
A registry-scoped catalogue entry identified by its registry and install key (the `name` from `SKILL.md` frontmatter, matching how the vendored CLI resolves `--skill`). Stored as `folder_name` in the database and exposed as `folderName` over IPC. Skills from different registries may therefore share an install key.
_Avoid_: Installed skill

**Skill Path**:
The POSIX-relative path from a registry mirror root to the skill directory containing `SKILL.md`. Used for git provenance (last-touching commit, content hash) and stored as `skill_path` in the database. May differ from the install key for nested catalog layouts (e.g. `skills/engineering/code-review/` with install key `code-review`).

**Skill Conflict**:
The condition where multiple registries supply skills with the same folder name. All remain visible in the catalogue. Each entry names the other registries that supply the name and marks the one that holds the install; only entries that are not installed are flagged as a conflict.
_Avoid_: Duplicate skill

**Agent**:
An AI coding app that reads skills from an install target, such as Claude Code, Cursor or Codex.
_Avoid_: Application, tool

**Install Target**:
A skills folder the app installs into, identified by its path and read by one or more agents. An agent with its own folder is served by its own install target.
_Avoid_: Agent target, agent

**Shared Target**:
The install target `~/.agents/skills`, read by every agent that has no folder of its own (skills.sh calls these "universal" agents). It is labelled by the detected agents it serves.
_Avoid_: Universal folder, canonical folder

**Installed Skill**:
The single skill currently installed under a folder name in one install target, including the registry that supplied it. Different install targets may hold conflicting skills from different registries.
_Avoid_: Skill

**Local Edit**:
A change someone makes to an installed skill's files after the app installed them. An update replaces the installed files, so it overwrites local edits.
_Avoid_: Modification, drift, local change

**Installation Collision**:
The condition where an install target already contains a skill under a skill's folder name, either from another registry or from outside the app. The existing skill is replaced only when the user chooses to install over it.
_Avoid_: Skill conflict, external install

**Orphaned Installation**:
An installed skill whose supplying registry has been removed. It remains installed and can be uninstalled, but cannot receive catalogue updates.
_Avoid_: Deleted skill

**Skill Scan**:
A check of the files a skill would install, made on this computer after each sync, for known signs of danger such as hidden text, credential theft or commands that run by themselves. It describes the skill's latest version in its registry, and finding nothing doesn't mean the skill is harmless.
_Avoid_: Audit, verification, safety check

**Finding**:
One problem a Skill Scan reports in one file of a skill, with a severity of low, medium, high or critical, an explanation and the text that matched. It keeps its identity when the text around it moves.
_Avoid_: Issue, vulnerability, alert

**Accepted Finding**:
A Finding the user has seen and chosen to live with, in one skill of one registry. It is still listed, but no longer makes the skill a Flagged Skill. It covers every install target and later versions of the skill, for as long as the Finding stays the same.
_Avoid_: Ignored finding, dismissed finding, exception

**Flagged Skill**:
A skill whose latest version has at least one high or critical Finding that isn't accepted. The app doesn't install, update, repair or replace it until the user accepts its Findings. Copies that are already installed stay as they are. Nothing is flagged while scanning is off.
_Avoid_: Blocked skill, unsafe skill, dangerous skill

**Trusted Installer**:
An exact address whose plain download-and-run command, such as `curl … | sh`, is listed as a low Finding instead of a critical one, in every skill. The app comes with a list of tools' official installers, and the user can add their own.
_Avoid_: Allowlist, safe installer, trusted site
