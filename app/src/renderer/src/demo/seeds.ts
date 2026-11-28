import type {
  Appearance,
  AppUpdateState,
  InstallTargetId,
  InstallTargetStatus,
  RegistrySource,
  SupportedAgent,
} from '../../../shared/ipc'

/** One Skill folder in a fake remote, with the files the detail panel can show. */
export interface FakeSkill {
  folderName: string
  name: string
  description: string
  /** Full SHA of the folder's last-touching commit. */
  provenanceSha: string
  /** ISO-8601 date of that commit. */
  updatedAt: string
  files: { path: string; content: string }[]
}

/** A repository or folder that `addRegistry` can reach, and the Registry it becomes. */
export interface FakeRemote {
  source: RegistrySource
  /** The canonical URL, or the absolute folder path for a local remote. */
  url: string
  /** The Registry id this remote gets when it is added. */
  registryId: string
  githubOwner: string | null
  githubRepo: string | null
  /** The default branch; empty for a local remote. */
  branch: string
  /** HEAD SHA of a sync. */
  revision: string
  skills: FakeSkill[]
}

/** A Registry the seed starts with already added. */
export interface SeedRegistry {
  url: string
  name?: string
  colour?: string
  enabled?: boolean
  autoUpdate?: boolean
  /** ISO-8601 of its last sync. */
  lastSyncedAt: string
}

/** A Skill the seed starts with already installed. */
export interface SeedInstall {
  registryId: string
  folderName: string
  targets: InstallTargetId[]
  installedAt: string
}

/** A named starting state for the fake backend, plus the remote world it can reach. */
export interface Seed {
  home: string
  registries: SeedRegistry[]
  installs: SeedInstall[]
  targets: InstallTargetStatus[]
  agents: SupportedAgent[]
  appearance: Appearance
  appUpdate: AppUpdateState
  remotes: FakeRemote[]
}

/** The Registry id `https://github.com/acme/skills` gets when it is added. */
export const ACME_SKILLS_REGISTRY_ID = '7d1c3f5e-2a4b-4c6d-8e0f-1a2b3c4d5e6f'

const ACME_UPDATED_AT = '2026-11-20T09:30:00Z'

function skillMarkdown(name: string, description: string, body: string): string {
  return `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\n${body}\n`
}

function acmeSkill(
  folderName: string,
  name: string,
  description: string,
  provenanceSha: string,
  body: string
): FakeSkill {
  return {
    folderName,
    name,
    description,
    provenanceSha,
    updatedAt: ACME_UPDATED_AT,
    files: [{ path: 'SKILL.md', content: skillMarkdown(name, description, body) }],
  }
}

const acmeSkills: FakeRemote = {
  source: 'git',
  url: 'https://github.com/acme/skills',
  registryId: ACME_SKILLS_REGISTRY_ID,
  githubOwner: 'acme',
  githubRepo: 'skills',
  branch: 'main',
  revision: '4f2c9e1a7b3d5f60812c4e6a8b0d2f4a6c8e0b13',
  skills: [
    acmeSkill(
      'code-review',
      'Code Review',
      'Review a change against the Acme style guide and flag risky edits.',
      'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
      'Read the diff, check it against the style guide, and list findings by severity.'
    ),
    acmeSkill(
      'commit-messages',
      'Commit Messages',
      'Write Conventional Commit messages from the staged diff.',
      'b2c3d4e5f60718293a4b5c6d7e8f901234567891',
      'Summarise the staged change in one line, then explain why in the body.'
    ),
    acmeSkill(
      'release-notes',
      'Release Notes',
      'Turn merged pull requests into customer-facing release notes.',
      'c3d4e5f60718293a4b5c6d7e8f9012345678912a',
      'Group changes by feature, fix and breaking change, in plain language.'
    ),
    acmeSkill(
      'incident-runbook',
      'Incident Runbook',
      'Walk an on-call engineer through triage, mitigation and the write-up.',
      'd4e5f60718293a4b5c6d7e8f9012345678912ab3',
      'Start with impact, then mitigation, then the timeline for the review.'
    ),
    acmeSkill(
      'api-design',
      'API Design',
      'Design REST endpoints that follow the Acme API guidelines.',
      'e5f60718293a4b5c6d7e8f9012345678912ab3c4',
      'Name resources as nouns, version in the path, and document every error.'
    ),
    acmeSkill(
      'test-writer',
      'Test Writer',
      'Write focused tests at public interfaces, one behaviour each.',
      'f60718293a4b5c6d7e8f9012345678912ab3c4d5',
      'Test behaviour through the public interface, never internal details.'
    ),
    acmeSkill(
      'sql-review',
      'SQL Review',
      'Check migrations and queries for locking, indexes and data loss.',
      '0718293a4b5c6d7e8f9012345678912ab3c4d5e6',
      'Flag table locks, missing indexes and destructive migrations.'
    ),
    acmeSkill(
      'onboarding',
      'Onboarding Guide',
      'Answer a new starter’s questions about Acme’s repositories and tools.',
      '18293a4b5c6d7e8f9012345678912ab3c4d5e6f7',
      'Point to the right repository, owner and doc for each question.'
    ),
  ],
}

const targets: InstallTargetStatus[] = [
  {
    id: '~/.claude/skills',
    label: 'Claude Code',
    shared: false,
    visible: true,
    agents: [{ id: 'claude-code', displayName: 'Claude Code', detected: true }],
  },
  {
    id: '~/.agents/skills',
    label: 'Codex, Cursor',
    shared: true,
    visible: true,
    agents: [
      { id: 'codex', displayName: 'Codex', detected: true },
      { id: 'cursor', displayName: 'Cursor', detected: true },
    ],
  },
]

const agents: SupportedAgent[] = [
  { id: 'claude-code', displayName: 'Claude Code', target: '~/.claude/skills', detected: true },
  { id: 'codex', displayName: 'Codex', target: '~/.agents/skills', detected: true },
  { id: 'cursor', displayName: 'Cursor', target: '~/.agents/skills', detected: true },
]

const empty: Seed = {
  home: '/Users/dana',
  registries: [],
  installs: [],
  targets,
  agents,
  appearance: { theme: 'dark', fontSize: 'default' },
  appUpdate: { kind: 'idle', currentVersion: '0.0.22' },
  remotes: [acmeSkills],
}

/** Every named seed, by the name a demo URL uses (`?seed=empty`). */
export const seeds = { empty } satisfies Record<string, Seed>

export type SeedName = keyof typeof seeds
