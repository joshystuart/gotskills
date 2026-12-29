import { describe, expect, it, vi } from 'vitest'
import {
  FlaggedSkillError,
  type InstallRequest,
  type InstallResult,
  type SkillScan,
  type SkillSummary,
} from '../../shared/ipc'
import { deriveInstallWork, runBulkInstall, type BulkInstallProgress } from './bulkInstall'

const CLAUDE = '~/.claude/skills'
const SHARED = '~/.agents/skills'

function skill(
  id: string,
  perTarget: SkillSummary['perTarget'] = [],
  overrides: Partial<SkillSummary> = {}
): SkillSummary {
  return {
    registryId: 'r1',
    folderName: id,
    id: `r1/${id}`,
    name: id.toUpperCase(),
    description: '',
    registryLabel: 'owner/repo',
    conflict: false,
    stale: false,
    orphaned: false,
    softDeleted: false,
    scan: { state: 'pending' },
    perTarget,
    ...overrides,
  }
}

const FLAGGED: SkillScan = {
  state: 'done',
  findings: [
    {
      fingerprint: 'key',
      severity: 'high',
      title: 'Uses a private SSH key',
      explanation: 'This refers to a private SSH key.',
      path: 'setup.sh',
      excerpt: '',
      canTrustAddress: false,
      accepted: false,
    },
  ],
  unscannedFiles: [],
}

const notInstalled = (...targets: string[]): SkillSummary['perTarget'] =>
  targets.map((target) => ({ target, state: 'not-installed' }))

const noneInstalledOnly = (): boolean => false

function installResult(): InstallResult {
  return {
    registryId: 'r1',
    folderName: 'a',
    skillId: 'r1/a',
    mirrorRevision: 'rev1',
    contentHash: 'hash',
    provenanceSha: 'rev1',
    cliVersion: '1.7.0',
    perTarget: [],
    installedAt: new Date().toISOString(),
  }
}

describe('deriveInstallWork', () => {
  it('requests only the chosen targets the skill is missing from', () => {
    const work = deriveInstallWork(
      [
        skill('a', [
          { target: CLAUDE, state: 'installed' },
          { target: SHARED, state: 'not-installed' },
        ]),
        skill('b', notInstalled(CLAUDE, SHARED)),
      ],
      [CLAUDE, SHARED],
      { acknowledgeStale: false, isInstalledOnly: noneInstalledOnly }
    )
    expect(work.items.map((i) => [i.folderName, i.targets])).toEqual([
      ['a', [SHARED]],
      ['b', [CLAUDE, SHARED]],
    ])
    expect(work.skipped).toBe(0)

    const claudeOnly = deriveInstallWork([skill('b', notInstalled(CLAUDE, SHARED))], [CLAUDE], {
      acknowledgeStale: false,
      isInstalledOnly: noneInstalledOnly,
    })
    expect(claudeOnly.items[0].targets).toEqual([CLAUDE])
  })

  it('skips fully installed, installed-only and removed skills', () => {
    const work = deriveInstallWork(
      [
        skill('full', [
          { target: CLAUDE, state: 'installed' },
          { target: SHARED, state: 'update-available' },
        ]),
        skill('orphan', notInstalled(CLAUDE), { orphaned: true }),
        skill('removed', notInstalled(CLAUDE), { softDeleted: true }),
        skill('ok', notInstalled(CLAUDE)),
      ],
      [CLAUDE, SHARED],
      { acknowledgeStale: false, isInstalledOnly: (s) => s.orphaned }
    )
    expect(work.items.map((i) => i.folderName)).toEqual(['ok'])
    expect(work.skipped).toBe(3)
  })

  it('skips collided targets and counts them unless replacing', () => {
    const GOOSE = '~/.config/goose/skills'
    const work = deriveInstallWork(
      [
        skill('a', [
          { target: CLAUDE, state: 'external' },
          { target: SHARED, state: 'not-installed' },
          { target: GOOSE, state: 'other-registry' },
        ]),
        skill('b', [
          { target: CLAUDE, state: 'external' },
          { target: SHARED, state: 'installed' },
          { target: GOOSE, state: 'installed' },
        ]),
        skill('c', notInstalled(CLAUDE, SHARED, GOOSE)),
      ],
      [CLAUDE, SHARED, GOOSE],
      { acknowledgeStale: false, isInstalledOnly: noneInstalledOnly }
    )
    expect(work.items.map((i) => [i.folderName, i.targets, i.replaceTargets])).toEqual([
      ['a', [SHARED], []],
      ['c', [CLAUDE, SHARED, GOOSE], []],
    ])
    expect(work.skipped).toBe(1)
    expect(work.skippedCollisions).toBe(3)
  })

  it('includes collided targets and marks them for replacement when replacing', () => {
    const GOOSE = '~/.config/goose/skills'
    const work = deriveInstallWork(
      [
        skill('a', [
          { target: CLAUDE, state: 'external' },
          { target: SHARED, state: 'not-installed' },
          { target: GOOSE, state: 'other-registry' },
        ]),
        skill('b', [
          { target: CLAUDE, state: 'external' },
          { target: SHARED, state: 'installed' },
          { target: GOOSE, state: 'installed' },
        ]),
        skill('c', notInstalled(CLAUDE, SHARED, GOOSE)),
        skill('removed', [{ target: CLAUDE, state: 'external' }], { softDeleted: true }),
      ],
      [CLAUDE, SHARED, GOOSE],
      { acknowledgeStale: false, isInstalledOnly: noneInstalledOnly, replace: true }
    )
    expect(work.items.map((i) => [i.folderName, i.targets, i.replaceTargets])).toEqual([
      ['a', [CLAUDE, SHARED, GOOSE], [CLAUDE, GOOSE]],
      ['b', [CLAUDE], [CLAUDE]],
      ['c', [CLAUDE, SHARED, GOOSE], []],
    ])
    expect(work.skipped).toBe(1)
    expect(work.skippedCollisions).toBe(0)
  })

  it('holds back stale skills unless acknowledged', () => {
    const skills = [
      skill('s', notInstalled(CLAUDE), { stale: true }),
      skill('f', notInstalled(CLAUDE)),
    ]
    const held = deriveInstallWork(skills, [CLAUDE], {
      acknowledgeStale: false,
      isInstalledOnly: noneInstalledOnly,
    })
    expect(held.items.map((i) => i.folderName)).toEqual(['f'])
    expect(held.heldBack.map((i) => i.folderName)).toEqual(['s'])
    expect(held.skipped).toBe(0)

    const acked = deriveInstallWork(skills, [CLAUDE], {
      acknowledgeStale: true,
      isInstalledOnly: noneInstalledOnly,
    })
    expect(acked.items.map((i) => i.folderName)).toEqual(['s', 'f'])
    expect(acked.heldBack).toEqual([])
  })
})

describe('leaving out flagged skills', () => {
  const skills = [
    skill('a', notInstalled(CLAUDE)),
    skill('flagged', notInstalled(CLAUDE), { scan: FLAGGED }),
    skill('both', notInstalled(CLAUDE), { scan: FLAGGED, stale: true }),
    skill('stale', notInstalled(CLAUDE), { stale: true }),
    skill('collided', [{ target: CLAUDE, state: 'external' }], { scan: FLAGGED }),
    skill('done', [{ target: CLAUDE, state: 'installed' }], { scan: FLAGGED }),
  ]

  it.each([false, true])(
    'never installs them, with the stale acknowledgement %s',
    (acknowledgeStale) => {
      const work = deriveInstallWork(skills, [CLAUDE], {
        acknowledgeStale,
        replace: true,
        isInstalledOnly: noneInstalledOnly,
      })
      expect(work.items.map((i) => i.folderName)).toEqual(acknowledgeStale ? ['a', 'stale'] : ['a'])
      expect(work.needsReview.map((i) => i.folderName)).toEqual(['flagged', 'both', 'collided'])
      expect(work.heldBack.map((i) => i.folderName)).toEqual(acknowledgeStale ? [] : ['stale'])
      expect(work.disclosures).toMatchObject([{ affected: 1 }])
      expect(work.skipped).toBe(1)
    }
  )

  it('lists one that the backend refuses as needing review, not as failed', async () => {
    const work = deriveInstallWork(skills, [CLAUDE], {
      acknowledgeStale: true,
      isInstalledOnly: noneInstalledOnly,
    })
    const install = vi.fn((req: InstallRequest) =>
      req.folderName === 'a'
        ? Promise.reject(new FlaggedSkillError('held back', 'r1', 'a'))
        : Promise.resolve(installResult())
    )
    const result = await runBulkInstall({ api: { install }, work, getRevision: () => 'rev1' })
    expect(install.mock.calls.map(([req]) => req.folderName)).toEqual(['a', 'stale'])
    expect(result).toMatchObject({ installed: 1, failures: [], heldBack: [] })
    expect(result.needsReview.map((i) => i.folderName)).toEqual(['flagged', 'both', 'a'])
  })
})

describe('runBulkInstall', () => {
  const work = deriveInstallWork(
    [
      skill('a', notInstalled(CLAUDE)),
      skill('b', notInstalled(CLAUDE), { stale: true }),
      skill('c', notInstalled(CLAUDE)),
    ],
    [CLAUDE],
    { acknowledgeStale: true, isInstalledOnly: noneInstalledOnly }
  )

  it('installs one at a time pinned to the revision at dispatch, and continues past a failure', async () => {
    let revision = 'rev1'
    const progress: BulkInstallProgress[] = []
    const install = vi.fn((req: InstallRequest) => {
      revision = 'rev2'
      if (req.folderName === 'b') return Promise.reject(new Error('collision'))
      return Promise.resolve(installResult())
    })
    const repair = vi.fn()
    const result = await runBulkInstall({
      api: { install, repair } as never,
      work,
      getRevision: () => revision,
      onProgress: (p) => progress.push(p),
    })

    expect(install.mock.calls.map(([req]) => req)).toEqual([
      { registryId: 'r1', folderName: 'a', targets: [CLAUDE], mirrorRevision: 'rev1' },
      {
        registryId: 'r1',
        folderName: 'b',
        targets: [CLAUDE],
        mirrorRevision: 'rev2',
        acknowledgeStale: true,
      },
      { registryId: 'r1', folderName: 'c', targets: [CLAUDE], mirrorRevision: 'rev2' },
    ])
    expect(repair).not.toHaveBeenCalled()
    expect(progress.map((p) => `${p.item.name} ${p.index + 1}/${p.total}`)).toEqual([
      'A 1/3',
      'B 2/3',
      'C 3/3',
    ])
    expect(result.installed).toBe(2)
    expect(result.failures.map((f) => [f.item.name, f.reason])).toEqual([['B', 'collision']])
    expect(result.cancelled).toBe(false)
  })

  it('stops after the current skill on cancel', async () => {
    let cancelled = false
    const install = vi.fn(() => {
      cancelled = true
      return Promise.resolve(installResult())
    })
    const result = await runBulkInstall({
      api: { install },
      work,
      getRevision: () => 'rev1',
      isCancelled: () => cancelled,
    })
    expect(install).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({ installed: 1, cancelled: true })
  })
})
