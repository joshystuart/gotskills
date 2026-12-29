/** @vitest-environment jsdom */
import {
  act,
  fireEvent,
  isInaccessible,
  render,
  screen,
  within,
  waitFor,
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import { AppUpdateBanner } from './AppUpdateBanner'
import {
  FlaggedSkillError,
  InstallationCollisionError,
  type AppUpdateState,
  type AutoUpdateResult,
  type InstallRequest,
  type InstallResult,
  type InstallTargetStatus,
  type ReconcileState,
  type RegistryMenuAction,
  type RegistryRecord,
  type RegistrySyncStatus,
  type RendererApi,
  type SkillFinding,
  type SkillScan,
  type SkillSummary,
  type SupportedAgent,
  type SyncAllResult,
  type SyncStatus,
  type TargetDetection,
  type UninstallResult,
} from '../../shared/ipc'

const REG = 'reg-1'

const DEFAULT_REGISTRY_RECORD: RegistryRecord = {
  source: 'git',
  automaticName: '',
  id: 'default',
  url: 'https://github.com/anthropics/skills',
  branch: 'main',
  enabled: true,
  autoUpdate: false,
  githubOwner: 'anthropics',
  githubRepo: 'skills',
  colour: null,
  name: null,
  syncStatus: { registryId: 'default', phase: 'synced', lastSyncedAt: null },
}

function reg(overrides: Partial<RegistrySyncStatus> = {}): RegistrySyncStatus {
  return {
    registryId: REG,
    phase: 'synced',
    lastSyncedAt: new Date().toISOString(),
    revision: 'deadbeef',
    ...overrides,
  }
}

function syncStatus(overrides: Partial<SyncStatus> = {}): SyncStatus {
  return { phase: 'synced', lastSyncedAt: null, registries: [], ...overrides }
}

function ready(overrides: { waiting?: boolean } = {}): AppUpdateState {
  return { kind: 'ready', currentVersion: '0.0.6', version: '0.0.7', waiting: false, ...overrides }
}

function captureAppUpdateState(api: RendererApi): ((state: AppUpdateState) => void)[] {
  const callbacks: ((state: AppUpdateState) => void)[] = []
  vi.mocked(api.onAppUpdateState).mockImplementation((cb) => {
    callbacks.push(cb)
    return () => {}
  })
  return callbacks
}

function skill(
  overrides: Partial<SkillSummary> & { id: string; name: string; description: string }
): SkillSummary {
  return {
    registryId: REG,
    folderName: overrides.id,
    registryLabel: 'anthropics/skills',
    conflict: false,
    stale: false,
    orphaned: false,
    softDeleted: false,
    scan: { state: 'pending' },
    perTarget: [],
    ...overrides,
  }
}

const CLAUDE_CODE_TARGET: InstallTargetStatus = {
  id: '~/.claude/skills',
  label: 'Claude Code',
  shared: false,
  visible: true,
  agents: [{ id: 'claude-code', displayName: 'Claude Code', detected: true }],
}

const CURSOR_SHARED_TARGET: InstallTargetStatus = {
  id: '~/.agents/skills',
  label: 'Cursor',
  shared: true,
  visible: true,
  agents: [{ id: 'cursor', displayName: 'Cursor', detected: true }],
}

const GOOSE_TARGET: InstallTargetStatus = {
  id: '~/.config/goose/skills',
  label: 'Goose',
  shared: false,
  visible: true,
  agents: [{ id: 'goose', displayName: 'Goose', detected: true }],
}

const WIDE_SHARED_TARGET: InstallTargetStatus = {
  id: '~/.agents/skills',
  label: 'Cline, Codex, Cursor, Zed',
  shared: true,
  visible: true,
  agents: ['Cline', 'Codex', 'Cursor', 'Zed'].map((name) => ({
    id: name.toLowerCase(),
    displayName: name,
    detected: true,
  })),
}

function detection(targets: InstallTargetStatus[], agents: SupportedAgent[] = []): TargetDetection {
  return { targets, agents }
}

function fakeApi(
  status: SyncStatus,
  skills: SkillSummary[] = [],
  overrides: Partial<RendererApi> = {}
): RendererApi {
  return {
    detectTargets: vi.fn().mockResolvedValue(detection([CLAUDE_CODE_TARGET, CURSOR_SHARED_TARGET])),
    install: vi.fn(),
    reconcile: vi.fn(),
    repair: vi.fn(),
    uninstall: vi.fn(),
    getCatalogue: vi.fn().mockResolvedValue({ skills, syncStatus: status }),
    refresh: vi.fn().mockResolvedValue({ registries: [] }),
    getSyncStatus: vi.fn().mockResolvedValue(status),
    listRegistries: vi.fn().mockResolvedValue([DEFAULT_REGISTRY_RECORD]),
    addRegistry: vi.fn().mockResolvedValue(DEFAULT_REGISTRY_RECORD),
    updateRegistry: vi.fn().mockResolvedValue(DEFAULT_REGISTRY_RECORD),
    removeRegistry: vi.fn().mockResolvedValue(undefined),
    syncRegistry: vi.fn().mockResolvedValue(DEFAULT_REGISTRY_RECORD.syncStatus),
    listSkillFiles: vi.fn().mockResolvedValue({ files: [] }),
    readSkillFile: vi.fn().mockResolvedValue({ path: '', sizeBytes: 0, kind: 'missing' }),
    showRegistryMenu: vi.fn().mockResolvedValue(null),
    checkAppUpdate: vi.fn().mockResolvedValue(undefined),
    getAppearance: vi.fn().mockResolvedValue({ theme: 'dark', fontSize: 'default' }),
    setTheme: vi.fn().mockResolvedValue(undefined),
    setFontSize: vi.fn().mockResolvedValue(undefined),
    getStartAtLogin: vi.fn().mockResolvedValue(false),
    setStartAtLogin: vi.fn().mockResolvedValue(undefined),
    getSyncConcurrency: vi.fn().mockResolvedValue(4),
    setSyncConcurrency: vi.fn().mockResolvedValue(undefined),
    getScanSkills: vi.fn().mockResolvedValue(true),
    setScanSkills: vi.fn().mockResolvedValue(undefined),
    listTrustedInstallers: vi.fn().mockResolvedValue([]),
    addTrustedInstaller: vi.fn().mockResolvedValue(undefined),
    removeTrustedInstaller: vi.fn().mockResolvedValue(undefined),
    acceptFindings: vi.fn().mockResolvedValue(undefined),
    getAutoDownloadAppUpdates: vi.fn().mockResolvedValue(true),
    setAutoDownloadAppUpdates: vi.fn().mockResolvedValue(undefined),
    getAppUpdateState: vi.fn().mockResolvedValue({ kind: 'idle', currentVersion: '0.0.6' }),
    downloadAppUpdate: vi.fn().mockResolvedValue(undefined),
    restartForAppUpdate: vi.fn().mockResolvedValue(undefined),
    onAppUpdateState: vi.fn().mockReturnValue(() => {}),
    onSyncStatus: vi.fn().mockReturnValue(() => {}),
    onCatalogueUpdated: vi.fn().mockReturnValue(() => {}),
    onAutoUpdateResult: vi.fn().mockReturnValue(() => {}),
    onShowUpdates: vi.fn().mockReturnValue(() => {}),
    ...overrides,
  } as RendererApi
}

function viewButton(name: 'Catalogue' | 'Installed' | 'Updates'): HTMLElement {
  return within(screen.getByRole('navigation', { name: 'Views' })).getByRole('button', {
    name: new RegExp(`^${name}`),
  })
}

describe('App shell', () => {
  it('clicking an update notification shows every update, whatever was on screen', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        perTarget: [{ target: '~/.claude/skills', state: 'update-available' }],
      }),
      skill({
        id: 'beta',
        name: 'Beta',
        description: 'Second skill',
        perTarget: [{ target: '~/.claude/skills', state: 'installed' }],
      }),
    ]
    let showUpdates = (): void => {}
    const api = fakeApi(syncStatus(), skills, {
      onShowUpdates: vi.fn((cb) => {
        showUpdates = cb
        return () => {}
      }),
    })
    render(<App api={api} />)
    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'beta' } })
    await waitFor(() => expect(screen.queryByText('Alpha')).not.toBeInTheDocument())
    fireEvent.keyDown(window, { key: ',', metaKey: true })
    expect(screen.queryByRole('region', { name: 'Catalogue' })).not.toBeInTheDocument()

    act(() => showUpdates())

    expect(await screen.findByText('Alpha')).toBeInTheDocument()
    expect(screen.queryByText('Beta')).not.toBeInTheDocument()
    expect(viewButton('Updates')).toHaveAttribute('aria-current')
  })

  it('renders the wordmark and the catalogue with no skill detail panel before a selection', async () => {
    const skills = [skill({ id: 'alpha', name: 'Alpha', description: 'First skill' })]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    expect(screen.getByText('Got Skills')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Catalogue' })).toBeInTheDocument()
    await screen.findByText('Alpha')
    expect(screen.queryByRole('region', { name: 'Skill detail' })).not.toBeInTheDocument()
    await screen.findByText('Synced')
  })

  it('selecting a skill opens its detail panel, and the close control hides it and clears the selection', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        perTarget: [{ target: '~/.claude/skills', state: 'not-installed' }],
      }),
    ]
    const install = vi.fn().mockResolvedValue({
      registryId: REG,
      folderName: 'alpha',
      skillId: `${REG}/alpha`,
      mirrorRevision: 'deadbeef',
      contentHash: 'hash',
      provenanceSha: 'deadbeef',
      cliVersion: '1.5.15',
      perTarget: [
        { target: '~/.claude/skills', outcome: 'installed', method: 'symlink', paths: [] },
      ],
      installedAt: new Date().toISOString(),
    })
    const api = fakeApi(
      syncStatus({ lastSyncedAt: new Date().toISOString(), registries: [reg()] }),
      skills,
      {
        install,
        detectTargets: vi.fn().mockResolvedValue(detection([CLAUDE_CODE_TARGET])),
      }
    )
    render(<App api={api} />)

    fireEvent.click(await screen.findByText('Alpha'))
    const detail = screen.getByRole('region', { name: 'Skill detail' })
    expect(within(detail).getByRole('heading', { name: 'Alpha' })).toBeInTheDocument()
    await act(async () => {
      within(detail).getByRole('button', { name: 'Install to all' }).click()
    })
    expect(await screen.findByRole('list', { name: 'Install results' })).toBeInTheDocument()

    fireEvent.click(within(detail).getByRole('button', { name: 'Close skill detail' }))
    expect(screen.queryByRole('region', { name: 'Skill detail' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByText('Alpha'))
    expect(screen.getByRole('region', { name: 'Skill detail' })).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Install results' })).not.toBeInTheDocument()
  })

  it('renders the sync status fetched over the IPC seam', async () => {
    const api = fakeApi(syncStatus({ lastSyncedAt: new Date().toISOString(), revision: 'abc1234' }))
    render(<App api={api} />)
    expect(await screen.findByText('Synced')).toBeInTheDocument()
    expect(api.getSyncStatus).toHaveBeenCalledOnce()
  })

  it('subscribes to sync status updates and reflects a pushed failure', async () => {
    let push: ((s: SyncStatus) => void) | undefined
    const api = fakeApi(syncStatus(), [], {
      onSyncStatus: vi.fn((cb: (s: SyncStatus) => void) => {
        push = cb
        return () => {}
      }),
    })
    render(<App api={api} />)
    await screen.findByText('Synced')

    act(() => push?.(syncStatus({ phase: 'failed', reason: 'offline' })))
    expect(await screen.findByText('Sync failed')).toBeInTheDocument()
    expect(await screen.findByRole('alert')).toHaveTextContent(/Couldn't reach the registry/)
  })

  it('renders catalogue rows from getCatalogue (name + one-line description)', async () => {
    const skills = [
      skill({ id: 'alpha', name: 'Alpha', description: 'First skill' }),
      skill({ id: 'beta', name: 'Beta', description: 'Second skill' }),
    ]
    render(<App api={fakeApi(syncStatus({ visibleSkillCount: 2 }), skills)} />)
    expect(await screen.findByText('Alpha')).toBeInTheDocument()
    expect(screen.getByText('First skill')).toBeInTheDocument()
    expect(screen.getByText('Beta')).toBeInTheDocument()
  })

  it('searches skill names, descriptions, and ids case-insensitively', async () => {
    const skills = [
      skill({
        id: 'to-spec',
        name: 'Write a Spec',
        description: 'Turn rough notes into a written specification',
      }),
      skill({
        id: 'grilling',
        name: 'Grilling',
        description: 'Stress-test a plan before building',
      }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Write a Spec')

    const search = screen.getByRole('searchbox', { name: 'Search skills' })
    expect(search).toBeEnabled()

    fireEvent.change(search, { target: { value: 'ROUGH NOTES' } })
    expect(screen.getByText('Write a Spec')).toBeInTheDocument()
    expect(screen.queryByText('Grilling')).not.toBeInTheDocument()

    fireEvent.change(search, { target: { value: 'grilling' } })
    expect(screen.queryByText('Write a Spec')).not.toBeInTheDocument()
    expect(screen.getByText('Grilling')).toBeInTheDocument()

    fireEvent.change(search, { target: { value: 'to-spec' } })
    expect(screen.getByText('Write a Spec')).toBeInTheDocument()
    expect(screen.queryByText('Grilling')).not.toBeInTheDocument()
  })

  it('has no registry dropdown', async () => {
    render(<App api={fakeApi(syncStatus())} />)
    await screen.findByText('Synced')
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  })

  it('filters the catalogue by registry when multiple registries are configured', async () => {
    const secondRegistry: RegistryRecord = {
      source: 'git',
      automaticName: '',
      id: 'reg-2',
      url: 'https://github.com/example-org/skills',
      branch: 'main',
      enabled: true,
      autoUpdate: false,
      githubOwner: 'example-org',
      githubRepo: 'skills',
      colour: null,
      name: null,
      syncStatus: { registryId: 'reg-2', phase: 'synced', lastSyncedAt: null },
    }
    const skills = [
      skill({
        id: 'alpha',
        registryId: REG,
        name: 'Alpha Skill',
        description: 'From default registry',
      }),
      skill({
        id: 'beta',
        registryId: 'reg-2',
        registryLabel: 'example-org/skills',
        name: 'Beta Skill',
        description: 'From second registry',
      }),
    ]
    render(
      <App
        api={fakeApi(syncStatus(), skills, {
          listRegistries: vi.fn().mockResolvedValue([DEFAULT_REGISTRY_RECORD, secondRegistry]),
        })}
      />
    )
    await screen.findByText('Alpha Skill')

    fireEvent.click(registryButton('example-org/skills'))

    expect(screen.queryByText('Alpha Skill')).not.toBeInTheDocument()
    expect(screen.getByText('Beta Skill')).toBeInTheDocument()
  })

  it('combines search with the selected view and explains no matches', async () => {
    const skills = [
      skill({
        id: 'installed',
        name: 'Installed Skill',
        description: 'Already on this Mac',
        perTarget: [{ target: '~/.claude/skills', state: 'installed' }],
      }),
      skill({
        id: 'discover',
        name: 'Discover Skill',
        description: 'Not installed yet',
        perTarget: [{ target: '~/.claude/skills', state: 'not-installed' }],
      }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Installed Skill')

    fireEvent.click(viewButton('Installed'))
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search skills' }), {
      target: { value: 'Discover' },
    })

    expect(screen.queryByText('Installed Skill')).not.toBeInTheDocument()
    expect(screen.queryByText('Discover Skill')).not.toBeInTheDocument()
    expect(screen.getByText('No skills match your search.')).toBeInTheDocument()
  })

  it('shows the offline banner with last-synced copy while keeping the Refresh control', async () => {
    const lastSyncedAt = new Date().toISOString()
    render(
      <App
        api={fakeApi(
          syncStatus({ phase: 'failed', lastSyncedAt, reason: 'offline', visibleSkillCount: 2 }),
          [skill({ id: 'alpha', name: 'Alpha', description: 'Cached' })]
        )}
      />
    )
    expect(await screen.findByRole('alert')).toHaveTextContent(/Couldn't reach the registry/)
    expect(screen.getByText('Alpha')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh catalogue' })).toBeInTheDocument()
  })

  it('shows distinct empty and access-required banners', async () => {
    const { rerender } = render(
      <App api={fakeApi(syncStatus({ phase: 'failed', reason: 'empty' }))} />
    )
    expect(await screen.findByRole('alert')).toHaveTextContent(/check the repo URL in Settings/)

    rerender(<App api={fakeApi(syncStatus({ phase: 'failed', reason: 'access-required' }))} />)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Repository not found or access required/
    )
  })

  it('clears the access-required banner once system Git access recovers', async () => {
    let push: ((s: SyncStatus) => void) | undefined
    const api = fakeApi(syncStatus({ phase: 'failed', reason: 'access-required' }), [], {
      onSyncStatus: vi.fn((cb: (s: SyncStatus) => void) => {
        push = cb
        return () => {}
      }),
    })
    render(<App api={api} />)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Repository not found or access required/
    )
    expect(await screen.findByText('Sync failed')).toBeInTheDocument()

    act(() =>
      push?.(
        syncStatus({
          phase: 'synced',
          lastSyncedAt: new Date().toISOString(),
          revision: 'abc1234',
          registries: [reg()],
        })
      )
    )
    expect(await screen.findByText('Synced')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('Refresh calls api.refresh()', async () => {
    const api = fakeApi(syncStatus())
    render(<App api={api} />)
    await screen.findByText('Synced')
    await act(async () => {
      screen.getByRole('button', { name: 'Refresh catalogue' }).click()
    })
    expect(api.refresh).toHaveBeenCalled()
  })

  it('Settings edits a registry url/branch via updateRegistry', async () => {
    const api = fakeApi(syncStatus())
    render(<App api={api} />)
    await screen.findByText('Synced')

    await act(async () => {
      screen.getByRole('button', { name: 'Settings' }).click()
    })
    expect(await screen.findByRole('main', { name: 'Settings' })).toBeInTheDocument()

    await act(async () => {
      screen.getByRole('button', { name: 'Edit anthropics/skills' }).click()
    })
    const url = screen.getByLabelText('Registry URL') as HTMLInputElement
    const branch = screen.getByLabelText('Branch') as HTMLInputElement
    expect(url.value).toBe(DEFAULT_REGISTRY_RECORD.url)
    expect(branch.value).toBe(DEFAULT_REGISTRY_RECORD.branch)

    await act(async () => {
      fireEvent.change(url, { target: { value: 'https://github.com/example/trial-skills' } })
      fireEvent.change(branch, { target: { value: 'main' } })
      screen.getByRole('button', { name: 'Save' }).click()
    })

    expect(api.updateRegistry).toHaveBeenCalledWith({
      id: 'default',
      url: 'https://github.com/example/trial-skills',
      branch: 'main',
      name: '',
    })
  })

  it('fresh-install primary control still routes through install', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        latestVersion: 'abc1234',
        perTarget: [
          { target: '~/.claude/skills', state: 'not-installed' },
          { target: '~/.agents/skills', state: 'not-installed' },
        ],
      }),
    ]
    const api = fakeApi(
      syncStatus({ lastSyncedAt: new Date().toISOString(), registries: [reg()] }),
      skills,
      {
        detectTargets: vi
          .fn()
          .mockResolvedValue(detection([CLAUDE_CODE_TARGET, CURSOR_SHARED_TARGET])),
      }
    )
    render(<App api={api} />)
    await screen.findByText('Alpha')
    await act(async () => {
      screen.getByText('Alpha').click()
    })
    expect(await screen.findByRole('button', { name: 'Install to all' })).toBeInTheDocument()
    const onThisMac = screen.getByRole('region', { name: 'On this Mac' })
    expect(within(onThisMac).getByText('Claude Code')).toBeInTheDocument()
    expect(within(onThisMac).getByText('Cursor')).toBeInTheDocument()
    await act(async () => {
      screen.getByRole('button', { name: 'Install to all' }).click()
    })
    expect(api.install).toHaveBeenCalledWith({
      registryId: REG,
      folderName: 'alpha',
      targets: ['~/.claude/skills', '~/.agents/skills'],
      mirrorRevision: 'deadbeef',
    })
    expect(api.repair).not.toHaveBeenCalled()
  })

  it('detail hero shows registry owner, updated date, and labeled identity chips', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        latestVersion: 'abc1234',
        updatedAt: '2026-07-10T03:04:05Z',
      }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Alpha')

    fireEvent.click(screen.getByText('Alpha'))

    expect(await screen.findByText('anthropics/skills · Updated Jul 10, 2026')).toBeInTheDocument()
    const identity = screen.getByLabelText('Skill identity')
    expect(within(identity).getByText('ID')).toBeInTheDocument()
    expect(within(identity).getByText('alpha')).toBeInTheDocument()
    expect(within(identity).getByText('Revision')).toBeInTheDocument()
    expect(within(identity).getByText('abc1234')).toBeInTheDocument()
  })

  it('detail hero omits unavailable updated and revision metadata cleanly', async () => {
    const skills = [skill({ id: 'alpha', name: 'Alpha', description: 'First skill' })]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Alpha')

    fireEvent.click(screen.getByText('Alpha'))

    expect(screen.queryByText(/^Updated /)).not.toBeInTheDocument()
    const detail = screen.getByRole('region', { name: 'Skill detail' })
    expect(await within(detail).findByText('anthropics/skills')).toBeInTheDocument()
    const identity = screen.getByLabelText('Skill identity')
    expect(within(identity).getByText('alpha')).toBeInTheDocument()
    expect(within(identity).queryByText('Revision')).not.toBeInTheDocument()
  })

  it('Catalogue / Installed / Updates views filter the rows, and rows show status glyphs', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'Installed skill',
        perTarget: [
          { target: '~/.claude/skills', state: 'installed', installedVersion: 'abc1234' },
          { target: '~/.agents/skills', state: 'not-installed' },
        ],
      }),
      skill({
        id: 'beta',
        name: 'Beta',
        description: 'Has update',
        perTarget: [
          { target: '~/.claude/skills', state: 'update-available', installedVersion: 'abc1234' },
          { target: '~/.agents/skills', state: 'not-installed' },
        ],
      }),
      skill({
        id: 'gamma',
        name: 'Gamma',
        description: 'Not installed',
        perTarget: [
          { target: '~/.claude/skills', state: 'not-installed' },
          { target: '~/.agents/skills', state: 'not-installed' },
        ],
      }),
    ]
    render(<App api={fakeApi(syncStatus({ visibleSkillCount: 3 }), skills)} />)
    await screen.findByText('Alpha')
    expect(screen.getByText('Beta')).toBeInTheDocument()
    expect(screen.getByText('Gamma')).toBeInTheDocument()
    expect(screen.getByText('Installed in Claude Code')).toBeInTheDocument()
    expect(
      screen.getByText('Installed in Claude Code. Update ready in Claude Code', {
        selector: '.sr-only',
      })
    ).toBeInTheDocument()

    await act(async () => {
      viewButton('Installed').click()
    })
    expect(screen.getByText('Alpha')).toBeInTheDocument()
    expect(screen.getByText('Beta')).toBeInTheDocument()
    expect(screen.queryByText('Gamma')).not.toBeInTheDocument()

    await act(async () => {
      viewButton('Updates').click()
    })
    expect(screen.getByText('Beta')).toBeInTheDocument()
    expect(screen.queryByText('Alpha')).not.toBeInTheDocument()
  })

  it('excludes external skills from Installed and repair-only skills from Updates', async () => {
    const skills = [
      skill({
        id: 'installed',
        name: 'Managed install',
        description: 'Installed by the app',
        perTarget: [{ target: '~/.claude/skills', state: 'installed' }],
      }),
      skill({
        id: 'update',
        name: 'Catalogue update',
        description: 'Has a catalogue update',
        perTarget: [{ target: '~/.claude/skills', state: 'update-available' }],
      }),
      skill({
        id: 'repair',
        name: 'Repair needed',
        description: 'Installed but damaged',
        perTarget: [{ target: '~/.claude/skills', state: 'needs-repair' }],
      }),
      skill({
        id: 'external',
        name: 'External skill',
        description: 'Not managed by the app',
        perTarget: [{ target: '~/.claude/skills', state: 'external' }],
      }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Managed install')

    fireEvent.click(viewButton('Installed'))
    expect(screen.getByText('Managed install')).toBeInTheDocument()
    expect(screen.getByText('Catalogue update')).toBeInTheDocument()
    expect(screen.getByText('Repair needed')).toBeInTheDocument()
    expect(screen.queryByText('External skill')).not.toBeInTheDocument()

    fireEvent.click(viewButton('Updates'))
    expect(screen.getByText('Catalogue update')).toBeInTheDocument()
    expect(screen.queryByText('Managed install')).not.toBeInTheDocument()
    expect(screen.queryByText('Repair needed')).not.toBeInTheDocument()
    expect(screen.queryByText('External skill')).not.toBeInTheDocument()
  })

  it('does not offer Remove for an unmanaged external skill', async () => {
    const skills = [
      skill({
        id: 'external',
        name: 'External skill',
        description: 'Installed outside this app',
        perTarget: [{ target: '~/.claude/skills', state: 'external' }],
      }),
    ]
    const uninstall = vi.fn()
    const api = fakeApi(syncStatus({ registries: [reg()] }), skills, { uninstall })

    render(<App api={api} />)
    await screen.findByText('External skill')
    fireEvent.click(screen.getByText('External skill'))

    expect(within(screen.getByRole('option')).getByText('External')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument()
    expect(uninstall).not.toHaveBeenCalled()
  })

  it('soft-deleted installed skill shows dimmed Removed row with Remove action', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'Gone from registry',
        softDeleted: true,
        perTarget: [
          {
            target: '~/.claude/skills',
            state: 'removed-from-registry',
            installedVersion: 'abc1234',
          },
          { target: '~/.agents/skills', state: 'not-installed' },
        ],
      }),
    ]
    const uninstall = vi.fn().mockResolvedValue({
      registryId: REG,
      folderName: 'alpha',
      skillId: `${REG}/alpha`,
      perTarget: [{ target: '~/.claude/skills', outcome: 'installed', paths: [] }],
    })
    const api = fakeApi(
      syncStatus({ lastSyncedAt: new Date().toISOString(), registries: [reg()] }),
      skills,
      {
        uninstall,
        detectTargets: vi.fn().mockResolvedValue(detection([CLAUDE_CODE_TARGET])),
        getCatalogue: vi
          .fn()
          .mockResolvedValueOnce({
            skills,
            syncStatus: syncStatus({ lastSyncedAt: new Date().toISOString(), registries: [reg()] }),
          })
          .mockResolvedValue({
            skills: [],
            syncStatus: syncStatus({ lastSyncedAt: new Date().toISOString(), registries: [reg()] }),
          }),
      }
    )
    render(<App api={api} />)
    await screen.findByText('Alpha')
    const row = screen.getByRole('option')
    expect(
      within(row).getByText('Installed in Claude Code. Removed in Claude Code')
    ).toBeInTheDocument()
    expect(row.className).toMatch(/soft-deleted/)

    await act(async () => {
      screen.getByText('Alpha').click()
    })
    expect(screen.queryByRole('button', { name: 'Install to all' })).not.toBeInTheDocument()
    const removeBtn = await screen.findByRole('button', { name: 'Remove' })
    await act(async () => {
      removeBtn.click()
    })
    expect(uninstall).not.toHaveBeenCalled()
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    await act(async () => {
      screen.getByRole('button', { name: 'Cancel' }).click()
    })
    expect(uninstall).not.toHaveBeenCalled()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

    await act(async () => {
      screen.getByRole('button', { name: 'Remove' }).click()
    })
    await act(async () => {
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }).click()
    })
    expect(uninstall).toHaveBeenCalledWith({
      registryId: REG,
      folderName: 'alpha',
      targets: ['~/.claude/skills'],
    })
  })

  it('reviews an update in place of the catalogue, then updates and returns to the skill', async () => {
    const installed = skill({
      id: 'alpha',
      name: 'Alpha',
      description: 'First skill',
      latestVersion: 'def5678',
      perTarget: [
        { target: '~/.claude/skills', state: 'update-available', installedVersion: 'abc1234' },
        { target: '~/.agents/skills', state: 'installed', installedVersion: 'def5678' },
      ],
    })
    const compareInstalls = vi.fn().mockResolvedValue([
      {
        targets: ['~/.claude/skills'],
        localEdits: 'none',
        files: [
          {
            path: 'SKILL.md',
            change: 'modified',
            locallyEdited: false,
            installed: { path: 'SKILL.md', sizeBytes: 3, kind: 'text', content: 'Old text' },
            latest: { path: 'SKILL.md', sizeBytes: 3, kind: 'text', content: 'New text' },
          },
        ],
      },
    ])
    const repair = vi.fn().mockResolvedValue({
      perTarget: [{ target: '~/.claude/skills', outcome: 'installed', method: 'copy', paths: [] }],
    })
    const api = fakeApi(syncStatus({ registries: [reg()] }), [installed], {
      compareInstalls,
      repair,
    })
    render(<App api={api} />)
    fireEvent.click(await screen.findByText('Alpha'))

    fireEvent.click(await screen.findByRole('button', { name: 'Review changes' }))
    const review = screen.getByRole('region', { name: 'Review changes' })
    expect(compareInstalls).toHaveBeenCalledWith({
      registryId: REG,
      folderName: 'alpha',
      targets: ['~/.claude/skills'],
    })
    expect(screen.getByRole('main', { hidden: true })).not.toBeVisible()

    fireEvent.click(within(review).getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('main')).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Review changes' }))
    const update = within(screen.getByRole('region', { name: 'Review changes' }))
    await update.findByRole('article', { name: 'Tracked changes' })
    await act(async () => update.getByRole('button', { name: 'Update' }).click())

    expect(repair).toHaveBeenCalledWith(
      expect.objectContaining({ folderName: 'alpha', targets: ['~/.claude/skills'] })
    )
    expect(screen.queryByRole('region', { name: 'Review changes' })).not.toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Install results' })).toBeInTheDocument()
  })

  it('makes the main button an Update of only the targets that are behind', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'Update available',
        perTarget: [
          { target: '~/.claude/skills', state: 'update-available', installedVersion: 'abc1234' },
          { target: '~/.agents/skills', state: 'installed', installedVersion: 'deadbee' },
        ],
      }),
    ]
    const repair = vi.fn().mockResolvedValue({
      registryId: REG,
      folderName: 'alpha',
      skillId: `${REG}/alpha`,
      mirrorRevision: 'deadbeef',
      contentHash: 'hash',
      provenanceSha: 'deadbeef',
      cliVersion: '1.5.15',
      perTarget: [
        { target: '~/.claude/skills', outcome: 'installed', method: 'symlink', paths: [] },
      ],
      installedAt: new Date().toISOString(),
    })
    const api = fakeApi(
      syncStatus({ lastSyncedAt: new Date().toISOString(), registries: [reg()] }),
      skills,
      {
        repair,
        detectTargets: vi
          .fn()
          .mockResolvedValue(detection([CLAUDE_CODE_TARGET, CURSOR_SHARED_TARGET])),
      }
    )

    render(<App api={api} />)
    await screen.findByText('Alpha')
    fireEvent.click(screen.getByText('Alpha'))

    expect(await screen.findByRole('button', { name: 'Update' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Install to all' })).not.toBeInTheDocument()
    await act(async () => {
      screen.getByRole('button', { name: 'Update' }).click()
    })

    expect(repair).toHaveBeenCalledWith({
      registryId: REG,
      folderName: 'alpha',
      targets: ['~/.claude/skills'],
      mirrorRevision: 'deadbeef',
    })
    expect(api.install).not.toHaveBeenCalled()
  })

  it('needs-repair surfaces Repair affordance', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'Broken install',
        perTarget: [
          { target: '~/.claude/skills', state: 'needs-repair', installedVersion: 'abc1234' },
          { target: '~/.agents/skills', state: 'not-installed' },
        ],
      }),
    ]
    const repair = vi.fn().mockResolvedValue({
      registryId: REG,
      folderName: 'alpha',
      skillId: `${REG}/alpha`,
      mirrorRevision: 'deadbeef',
      contentHash: 'hash',
      provenanceSha: 'abc1234',
      cliVersion: '1.5.15',
      perTarget: [
        { target: '~/.claude/skills', outcome: 'installed', method: 'symlink', paths: [] },
      ],
      installedAt: new Date().toISOString(),
    })
    const api = fakeApi(
      syncStatus({ lastSyncedAt: new Date().toISOString(), registries: [reg()] }),
      skills,
      {
        repair,
        detectTargets: vi.fn().mockResolvedValue(detection([CLAUDE_CODE_TARGET])),
      }
    )
    render(<App api={api} />)
    await screen.findByText('Alpha')
    await act(async () => {
      screen.getByText('Alpha').click()
    })
    const repairBtn = await screen.findByRole('button', { name: 'Repair' })
    await act(async () => {
      repairBtn.click()
    })
    expect(repair).toHaveBeenCalledWith({
      registryId: REG,
      folderName: 'alpha',
      targets: ['~/.claude/skills'],
      mirrorRevision: 'deadbeef',
    })
  })
})

describe('Console sidebar', () => {
  it('holds the brand, the views, the sync status and the Settings entry', async () => {
    render(<App api={fakeApi(syncStatus({ lastSyncedAt: new Date().toISOString() }))} />)
    const sidebar = await screen.findByRole('complementary', { name: 'Sidebar' })
    await screen.findByText('Synced')

    expect(within(sidebar).getByText('Got Skills')).toBeInTheDocument()
    expect(viewButton('Catalogue')).toBeInTheDocument()
    expect(viewButton('Installed')).toBeInTheDocument()
    expect(viewButton('Updates')).toBeInTheDocument()
    expect(sidebar).toContainElement(viewButton('Catalogue'))

    const status = screen.getByRole('status')
    expect(sidebar).toContainElement(status)
    expect(status).toHaveAttribute('aria-live', 'polite')
    expect(status).toHaveTextContent('Synced')
    const settings = within(sidebar).getByRole('button', { name: 'Settings' })
    expect(within(settings).getByText('⌘,')).toBeInTheDocument()
  })

  it('marks the current view and titles the toolbar with its name', async () => {
    render(<App api={fakeApi(syncStatus())} />)
    await screen.findByText('Synced')

    expect(screen.getByRole('heading', { level: 1, name: 'Catalogue' })).toBeInTheDocument()
    expect(viewButton('Catalogue')).toHaveAttribute('aria-current', 'page')

    fireEvent.click(viewButton('Installed'))
    expect(screen.getByRole('heading', { level: 1, name: 'Installed' })).toBeInTheDocument()
    expect(viewButton('Installed')).toHaveAttribute('aria-current', 'page')
    expect(viewButton('Catalogue')).not.toHaveAttribute('aria-current')

    fireEvent.click(viewButton('Updates'))
    expect(screen.getByRole('heading', { level: 1, name: 'Updates' })).toBeInTheDocument()
    expect(viewButton('Updates')).toHaveAttribute('aria-current', 'page')
  })

  it('counts the whole catalogue in each view, ignoring search and registry, and badges Updates', async () => {
    const skills = [
      skill({
        id: 'a',
        name: 'Alpha',
        description: 'Up to date',
        perTarget: [{ target: '~/.claude/skills', state: 'installed' }],
      }),
      skill({
        id: 'b',
        name: 'Beta',
        description: 'Behind',
        perTarget: [{ target: '~/.claude/skills', state: 'update-available' }],
      }),
      skill({
        id: 'c',
        name: 'Gamma',
        description: 'Available',
        registryId: 'reg-2',
        perTarget: [{ target: '~/.claude/skills', state: 'not-installed' }],
      }),
      skill({
        id: 'd',
        name: 'Delta',
        description: 'Installed elsewhere',
        perTarget: [{ target: '~/.claude/skills', state: 'external' }],
      }),
    ]
    const secondRegistry = registryRecord({
      id: 'reg-2',
      url: 'https://github.com/example/skills',
      githubOwner: 'example',
      githubRepo: 'skills',
    })
    render(
      <App
        api={fakeApi(syncStatus(), skills, {
          listRegistries: vi.fn().mockResolvedValue([DEFAULT_REGISTRY_RECORD, secondRegistry]),
        })}
      />
    )
    await screen.findByText('Alpha')

    expect(viewButton('Catalogue')).toHaveAccessibleName('Catalogue 4')
    expect(viewButton('Installed')).toHaveAccessibleName('Installed 2')
    expect(viewButton('Updates')).toHaveAccessibleName('Updates 1')

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search skills' }), {
      target: { value: 'Gamma' },
    })
    fireEvent.click(registryButton('example/skills'))
    expect(screen.queryByText('Alpha')).not.toBeInTheDocument()
    expect(viewButton('Catalogue')).toHaveAccessibleName('Catalogue 4')
    expect(viewButton('Installed')).toHaveAccessibleName('Installed 2')
    expect(viewButton('Updates')).toHaveAccessibleName('Updates 1')
  })

  it('shows no Updates badge when nothing is behind', async () => {
    const skills = [
      skill({
        id: 'a',
        name: 'Alpha',
        description: 'Up to date',
        perTarget: [{ target: '~/.claude/skills', state: 'installed' }],
      }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Alpha')

    expect(viewButton('Installed')).toHaveAccessibleName('Installed 1')
    expect(viewButton('Updates')).toHaveAccessibleName('Updates')
  })

  it('opens Settings in the main area while the sidebar stays, and a view returns to the catalogue', async () => {
    render(<App api={fakeApi(syncStatus())} />)
    await screen.findByText('Synced')

    await openSettings()
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Settings' })).toHaveAttribute('aria-current', 'page')
    expect(viewButton('Catalogue')).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('status')).toHaveTextContent('Synced')
    expect(screen.queryByRole('region', { name: 'Catalogue' })).not.toBeInTheDocument()
    expect(screen.queryByRole('searchbox', { name: 'Search skills' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Close settings' })).not.toBeInTheDocument()

    fireEvent.click(viewButton('Installed'))
    expect(screen.queryByRole('main', { name: 'Settings' })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Catalogue' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Installed' })).toBeInTheDocument()
  })

  it('lists every supported agent in Settings with its folder and whether it is detected', async () => {
    const agents: SupportedAgent[] = [
      { id: 'claude-code', displayName: 'Claude Code', target: '~/.claude/skills', detected: true },
      { id: 'cursor', displayName: 'Cursor', target: '~/.agents/skills', detected: false },
    ]
    render(
      <App
        api={fakeApi(syncStatus(), [], {
          detectTargets: vi.fn().mockResolvedValue(detection([CLAUDE_CODE_TARGET], agents)),
        })}
      />
    )
    await screen.findByText('Synced')

    await openSettings()
    const section = screen.getByRole('region', { name: 'Agents' })
    const claude = within(section).getByRole('listitem', { name: 'Claude Code' })
    expect(claude).toHaveTextContent('~/.claude/skills')
    expect(claude).toHaveTextContent('Detected')
    fireEvent.click(within(section).getByRole('button', { name: /^All/ }))
    const cursor = within(section).getByRole('listitem', { name: 'Cursor' })
    expect(cursor).toHaveTextContent('~/.agents/skills')
    expect(cursor).toHaveTextContent('Not detected')
    expect(within(section).queryAllByRole('switch')).toEqual([])
  })

  it('searches and filters the Settings agent list by detection', async () => {
    const agents: SupportedAgent[] = [
      { id: 'claude-code', displayName: 'Claude Code', target: '~/.claude/skills', detected: true },
      { id: 'codex', displayName: 'Codex', target: '~/.agents/skills', detected: true },
      { id: 'cursor', displayName: 'Cursor', target: '~/.agents/skills', detected: false },
      { id: 'goose', displayName: 'Goose', target: '~/.config/goose/skills', detected: false },
    ]
    render(
      <App
        api={fakeApi(syncStatus(), [], {
          detectTargets: vi.fn().mockResolvedValue(detection([CLAUDE_CODE_TARGET], agents)),
        })}
      />
    )
    await screen.findByText('Synced')
    await openSettings()
    const section = screen.getByRole('region', { name: 'Agents' })
    const listed = () =>
      within(section)
        .queryAllByRole('listitem')
        .map((item) => item.getAttribute('aria-label'))
    const filter = (name: RegExp) => within(section).getByRole('button', { name })

    expect(listed()).toEqual(['Claude Code', 'Codex'])
    expect(filter(/^Detected/)).toHaveAttribute('aria-pressed', 'true')
    expect(filter(/^All/)).toHaveTextContent('All4')
    expect(filter(/^Detected/)).toHaveTextContent('Detected2')
    expect(filter(/^Not detected/)).toHaveTextContent('Not detected2')

    fireEvent.click(filter(/^All/))
    expect(listed()).toEqual(['Claude Code', 'Codex', 'Cursor', 'Goose'])
    fireEvent.click(filter(/^Not detected/))
    expect(listed()).toEqual(['Cursor', 'Goose'])

    fireEvent.change(within(section).getByRole('searchbox', { name: 'Search agents' }), {
      target: { value: '.agents' },
    })
    expect(listed()).toEqual(['Cursor'])
    expect(filter(/^All/)).toHaveTextContent('All2')
    expect(filter(/^Detected/)).toHaveTextContent('Detected1')

    fireEvent.click(filter(/^All/))
    expect(listed()).toEqual(['Codex', 'Cursor'])

    fireEvent.change(within(section).getByRole('searchbox', { name: 'Search agents' }), {
      target: { value: 'zzz' },
    })
    expect(listed()).toEqual([])
    expect(within(section).getByText('No agents match.')).toBeInTheDocument()
  })

  it('shows each On this Mac target with its state and versions on their own line', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        latestVersion: 'abc1234',
        perTarget: [
          { target: '~/.claude/skills', state: 'installed', installedVersion: 'abc1234' },
          { target: '~/.agents/skills', state: 'update-available', installedVersion: 'deadbee' },
        ],
      }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    fireEvent.click(await screen.findByText('Alpha'))
    const onThisMac = await screen.findByRole('region', { name: 'On this Mac' })

    const claude = within(onThisMac).getByText('Claude Code')
    const claudeState = claude.nextElementSibling
    expect(claudeState?.textContent).toMatch(/Installed · abc1234$/)
    const cursorState = within(onThisMac).getByText('Cursor').nextElementSibling
    expect(cursorState?.textContent).toMatch(/deadbee → abc1234$/)
  })

  it('offers Sync all on the Settings page in place of Refresh, and it refreshes', async () => {
    const api = fakeApi(syncStatus())
    render(<App api={api} />)
    await screen.findByText('Synced')

    await openSettings()
    expect(screen.queryByRole('button', { name: 'Refresh catalogue' })).not.toBeInTheDocument()
    await act(async () => {
      screen.getByRole('button', { name: 'Sync all' }).click()
    })
    expect(api.refresh).toHaveBeenCalledOnce()

    fireEvent.click(viewButton('Catalogue'))
    expect(screen.queryByRole('button', { name: 'Sync all' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh catalogue' })).toBeInTheDocument()
  })

  it('clears an edit in progress and the add form each time Settings opens', async () => {
    render(<App api={fakeApi(syncStatus())} />)
    await screen.findByText('Synced')

    await openSettings()
    await act(async () => {
      screen.getByRole('button', { name: 'Edit anthropics/skills' }).click()
    })
    startGitAdd()
    fireEvent.change(screen.getByLabelText('Repository URL'), {
      target: { value: 'https://github.com/example/new-skills' },
    })
    expect(screen.getByRole('form', { name: 'Edit anthropics/skills' })).toBeInTheDocument()

    fireEvent.click(viewButton('Catalogue'))
    await openSettings()

    expect(screen.queryByRole('form', { name: 'Edit anthropics/skills' })).not.toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Add registry' })).not.toBeInTheDocument()
    startGitAdd()
    expect(screen.getByLabelText('Repository URL')).toHaveValue('')
  })

  it('opens Settings with ⌘, and does not toggle it closed', async () => {
    render(<App api={fakeApi(syncStatus())} />)
    await screen.findByText('Synced')

    fireEvent.keyDown(document, { key: ',' })
    expect(screen.queryByRole('main', { name: 'Settings' })).not.toBeInTheDocument()

    fireEvent.keyDown(document, { key: ',', metaKey: true })
    expect(screen.getByRole('main', { name: 'Settings' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument()

    fireEvent.keyDown(document, { key: ',', metaKey: true })
    expect(screen.getByRole('main', { name: 'Settings' })).toBeInTheDocument()
  })

  it('focuses the search field with ⌘K, which the field hints at', async () => {
    render(<App api={fakeApi(syncStatus())} />)
    await screen.findByText('Synced')
    const search = screen.getByRole('searchbox', { name: 'Search skills' })
    expect(screen.getByText('⌘K')).toBeInTheDocument()
    expect(search).not.toHaveFocus()

    fireEvent.keyDown(document, { key: 'k', metaKey: true })
    expect(search).toHaveFocus()
  })

  it('returns to the catalogue before focusing search when ⌘K is pressed in Settings', async () => {
    render(<App api={fakeApi(syncStatus())} />)
    await screen.findByText('Synced')
    await openSettings()

    fireEvent.keyDown(document, { key: 'k', metaKey: true })

    expect(screen.queryByRole('main', { name: 'Settings' })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Catalogue' })).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Search skills' })).toHaveFocus()
  })

  it('ignores ⌘, and ⌘K while the Remove confirmation is open', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'Installed',
        perTarget: [
          { target: '~/.claude/skills', state: 'installed', installedVersion: 'abc1234' },
        ],
      }),
    ]
    const api = fakeApi(syncStatus(), skills, {
      detectTargets: vi.fn().mockResolvedValue(detection([CLAUDE_CODE_TARGET])),
    })
    render(<App api={api} />)
    await screen.findByText('Alpha')
    fireEvent.click(screen.getByText('Alpha'))
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }))
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'k', metaKey: true })
    fireEvent.keyDown(document, { key: ',', metaKey: true })

    expect(screen.getByRole('searchbox', { name: 'Search skills' })).not.toHaveFocus()
    expect(screen.queryByRole('main', { name: 'Settings' })).not.toBeInTheDocument()
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
  })
})

function registryButton(label: string): HTMLElement {
  return within(screen.getByRole('navigation', { name: 'Registries' })).getByRole('button', {
    name: new RegExp(`^${label}`),
  })
}

describe('Sidebar Registries', () => {
  it('lists a single Registry with the number of catalogue skills it supplies', async () => {
    const skills = [
      skill({ id: 'a', name: 'Alpha', description: 'One', registryId: 'default' }),
      skill({ id: 'b', name: 'Beta', description: 'Two', registryId: 'default' }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Alpha')

    const registries = screen.getByRole('navigation', { name: 'Registries' })
    expect(screen.getByRole('complementary', { name: 'Sidebar' })).toContainElement(registries)
    expect(within(registries).getAllByRole('button')).toHaveLength(1)
    expect(registryButton('anthropics/skills')).toHaveAccessibleName('anthropics/skills 2')
  })

  it('filters the current view to a selected Registry and clears it when selected again', async () => {
    const secondRegistry = registryRecord({
      id: 'reg-2',
      url: 'https://github.com/example-org/skills',
      githubOwner: 'example-org',
      githubRepo: 'skills',
    })
    const skills = [
      skill({
        id: 'alpha',
        registryId: 'default',
        name: 'Alpha',
        description: 'Default, installed',
        perTarget: [{ target: '~/.claude/skills', state: 'installed' }],
      }),
      skill({
        id: 'beta',
        registryId: 'reg-2',
        registryLabel: 'example-org/skills',
        name: 'Beta',
        description: 'Second, installed',
        perTarget: [{ target: '~/.claude/skills', state: 'installed' }],
      }),
      skill({
        id: 'gamma',
        registryId: 'reg-2',
        registryLabel: 'example-org/skills',
        name: 'Gamma',
        description: 'Second, available',
      }),
    ]
    render(
      <App
        api={fakeApi(syncStatus(), skills, {
          listRegistries: vi.fn().mockResolvedValue([DEFAULT_REGISTRY_RECORD, secondRegistry]),
        })}
      />
    )
    await screen.findByText('Alpha')
    expect(registryButton('anthropics/skills')).toHaveAccessibleName('anthropics/skills 1')
    expect(registryButton('example-org/skills')).toHaveAccessibleName('example-org/skills 2')

    fireEvent.click(registryButton('example-org/skills'))
    expect(registryButton('example-org/skills')).toHaveAttribute('aria-pressed', 'true')
    expect(registryButton('anthropics/skills')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByText('Alpha')).not.toBeInTheDocument()
    expect(screen.getByText('Beta')).toBeInTheDocument()
    expect(screen.getByText('Gamma')).toBeInTheDocument()

    fireEvent.click(viewButton('Installed'))
    expect(screen.queryByText('Alpha')).not.toBeInTheDocument()
    expect(screen.getByText('Beta')).toBeInTheDocument()
    expect(screen.queryByText('Gamma')).not.toBeInTheDocument()

    fireEvent.click(registryButton('example-org/skills'))
    expect(registryButton('example-org/skills')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText('Alpha')).toBeInTheDocument()
    expect(screen.getByText('Beta')).toBeInTheDocument()
    expect(screen.queryByText('Gamma')).not.toBeInTheDocument()
  })

  it('shows a failed Registry as Sync failed instead of a count', async () => {
    const failedRegistry = registryRecord({
      id: 'reg-2',
      url: 'https://github.com/example-org/private-skills',
      githubOwner: 'example-org',
      githubRepo: 'private-skills',
      syncStatus: {
        registryId: 'reg-2',
        phase: 'failed',
        reason: 'access-required',
        lastSyncedAt: null,
      },
    })
    const skills = [
      skill({ id: 'alpha', registryId: 'default', name: 'Alpha', description: 'One' }),
    ]
    render(
      <App
        api={fakeApi(syncStatus({ phase: 'partial' }), skills, {
          listRegistries: vi.fn().mockResolvedValue([DEFAULT_REGISTRY_RECORD, failedRegistry]),
        })}
      />
    )
    await screen.findByText('Alpha')

    const failed = registryButton('example-org/private-skills')
    expect(failed).toHaveAccessibleName('example-org/private-skills Sync failed')
    expect(within(failed).getByText('×')).toBeInTheDocument()
    expect(within(failed).queryByText('0')).not.toBeInTheDocument()
    expect(registryButton('anthropics/skills')).toHaveAccessibleName('anthropics/skills 1')
  })

  it('shows a Disabled Registry as off and filters to its installed-only skills', async () => {
    const disabledRegistry = registryRecord({
      id: 'reg-2',
      url: 'https://github.com/example-org/old-skills',
      githubOwner: 'example-org',
      githubRepo: 'old-skills',
      enabled: false,
      syncStatus: { registryId: 'reg-2', phase: 'failed', reason: 'offline', lastSyncedAt: null },
    })
    const skills = [
      skill({ id: 'alpha', registryId: 'default', name: 'Alpha', description: 'Available' }),
      skill({
        id: 'legacy',
        registryId: 'reg-2',
        registryLabel: 'example-org/old-skills',
        name: 'Legacy',
        description: 'Left behind',
        perTarget: [{ target: '~/.claude/skills', state: 'installed' }],
      }),
    ]
    render(
      <App
        api={fakeApi(syncStatus(), skills, {
          listRegistries: vi.fn().mockResolvedValue([DEFAULT_REGISTRY_RECORD, disabledRegistry]),
        })}
      />
    )
    await screen.findByText('Alpha')

    const disabled = registryButton('example-org/old-skills')
    expect(disabled).toHaveAccessibleName('example-org/old-skills off')
    expect(disabled).toBeEnabled()

    fireEvent.click(disabled)
    expect(screen.queryByText('Alpha')).not.toBeInTheDocument()
    expect(screen.getByText('Legacy')).toBeInTheDocument()
  })

  it('titles the toolbar with the view followed by the selected Registry', async () => {
    render(<App api={fakeApi(syncStatus())} />)
    await screen.findByText('Synced')

    fireEvent.click(registryButton('anthropics/skills'))
    expect(
      screen.getByRole('heading', { level: 1, name: 'Catalogue · anthropics/skills' })
    ).toBeInTheDocument()

    fireEvent.click(viewButton('Updates'))
    expect(
      screen.getByRole('heading', { level: 1, name: 'Updates · anthropics/skills' })
    ).toBeInTheDocument()

    fireEvent.click(registryButton('anthropics/skills'))
    expect(screen.getByRole('heading', { level: 1, name: 'Updates' })).toBeInTheDocument()
  })

  it('shows the selected Registry Colour dot before its name in the toolbar title', async () => {
    render(
      <App
        api={fakeApi(syncStatus(), [], {
          listRegistries: vi.fn().mockResolvedValue([registryRecord({ colour: '#aabbcc' })]),
        })}
      />
    )
    await screen.findByText('Synced')
    const heading = screen.getByRole('heading', { level: 1 })
    expect(heading.querySelector('.dot')).toBeNull()

    fireEvent.click(registryButton('anthropics/skills'))
    expect(heading.querySelector('.dot')).toHaveStyle({ background: '#aabbcc' })
    expect(within(heading).getByText('anthropics/skills')).toHaveAttribute(
      'title',
      'anthropics/skills'
    )

    await openSettings()
    expect(screen.getByRole('heading', { level: 1 }).querySelector('.dot')).toBeNull()
  })

  it('shows a grey toolbar dot for a disabled selected Registry', async () => {
    render(
      <App
        api={fakeApi(syncStatus(), [], {
          listRegistries: vi
            .fn()
            .mockResolvedValue([registryRecord({ enabled: false, colour: '#aabbcc' })]),
        })}
      />
    )
    await screen.findByRole('navigation', { name: 'Registries' })

    fireEvent.click(registryButton('anthropics/skills'))
    expect(screen.getByRole('heading', { level: 1 }).querySelector('.dot')).toHaveStyle({
      background: '#5b5b64',
    })
  })

  it('returns from Settings to the filtered view when a Registry is selected', async () => {
    render(<App api={fakeApi(syncStatus())} />)
    await screen.findByText('Synced')
    await openSettings()

    fireEvent.click(registryButton('anthropics/skills'))
    expect(screen.queryByRole('main', { name: 'Settings' })).not.toBeInTheDocument()
    expect(
      screen.getByRole('heading', { level: 1, name: 'Catalogue · anthropics/skills' })
    ).toBeInTheDocument()
  })
})

function installLevelOf(row: HTMLElement): string | null {
  return row.querySelector('[data-install-level]')?.getAttribute('data-install-level') ?? null
}

function updateIconOf(row: HTMLElement): Element | null {
  return row.querySelector('[data-update-ready]')
}

describe('Catalogue table', () => {
  it('has one Installed column header and no per-target headers', async () => {
    const skills = [skill({ id: 'alpha', name: 'Alpha', description: 'First skill' })]
    render(
      <App
        api={fakeApi(syncStatus(), skills, {
          detectTargets: vi
            .fn()
            .mockResolvedValue(detection([CLAUDE_CODE_TARGET, GOOSE_TARGET, WIDE_SHARED_TARGET])),
        })}
      />
    )
    await screen.findByText('Alpha')

    const header = document.querySelector('.catalogue-head')!
    expect(Array.from(header.children).map((cell) => cell.textContent)).toEqual([
      'Skill',
      'Installed',
    ])
  })

  it('shows the install level of the visible targets and names them on hover', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        perTarget: [
          { target: '~/.claude/skills', state: 'installed' },
          { target: '~/.config/goose/skills', state: 'not-installed' },
          { target: '~/.agents/skills', state: 'removed-from-registry' },
        ],
      }),
    ]
    render(
      <App
        api={fakeApi(syncStatus(), skills, {
          detectTargets: vi
            .fn()
            .mockResolvedValue(detection([CLAUDE_CODE_TARGET, GOOSE_TARGET, WIDE_SHARED_TARGET])),
        })}
      />
    )
    await screen.findByText('Alpha')
    const row = screen.getByRole('option')

    expect(installLevelOf(row)).toBe('partial')
    expect(within(row).getByRole('tooltip', { hidden: true })).toHaveTextContent(
      'Claude Code, Cline, Codex, Cursor, Zed'
    )
    expect(
      within(row).getByText(
        'Installed in Claude Code, Cline, Codex, Cursor, Zed. Removed in Cline, Codex, Cursor, Zed'
      )
    ).toBeInTheDocument()
  })

  it('shows an empty glyph for a skill installed nowhere and an update icon on its row', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        perTarget: [
          { target: '~/.claude/skills', state: 'not-installed' },
          { target: '~/.agents/skills', state: 'not-installed' },
        ],
      }),
      skill({
        id: 'beta',
        name: 'Beta',
        description: 'Second skill',
        perTarget: [
          { target: '~/.claude/skills', state: 'installed' },
          { target: '~/.agents/skills', state: 'update-available' },
        ],
      }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Alpha')
    const [alpha, beta] = screen.getAllByRole('option')

    expect(installLevelOf(alpha)).toBe('none')
    expect(within(alpha).getByText('Not installed')).toBeInTheDocument()
    expect(within(alpha).queryByText('—')).not.toBeInTheDocument()
    expect(updateIconOf(alpha)).toBeNull()
    expect(installLevelOf(beta)).toBeNull()
    expect(updateIconOf(beta)).not.toBeNull()
    expect(within(beta).queryByText('Update')).not.toBeInTheDocument()
    expect(
      within(beta).getByText('Installed in Claude Code, Cursor. Update ready in Cursor', {
        selector: '.sr-only',
      })
    ).toBeInTheDocument()
  })

  it('labels a skill that exists only outside the app as External instead of a dash', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        perTarget: [
          { target: '~/.claude/skills', state: 'not-installed' },
          { target: '~/.agents/skills', state: 'external' },
        ],
      }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Alpha')
    const row = screen.getByRole('option')

    expect(installLevelOf(row)).toBe('none')
    expect(within(row).queryByText('Not installed')).not.toBeInTheDocument()
    expect(within(row).getByText('External')).toBeInTheDocument()
    expect(
      within(row).getByText('External in Cursor', { selector: '.sr-only' })
    ).toBeInTheDocument()
    expect(within(row).getByRole('tooltip', { hidden: true })).toHaveTextContent(
      'External in Cursor'
    )
  })

  it('shows the install level with External, and the update icon over External', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        perTarget: [
          { target: '~/.claude/skills', state: 'installed' },
          { target: '~/.agents/skills', state: 'external' },
        ],
      }),
      skill({
        id: 'beta',
        name: 'Beta',
        description: 'Second skill',
        perTarget: [
          { target: '~/.claude/skills', state: 'update-available' },
          { target: '~/.agents/skills', state: 'external' },
        ],
      }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Alpha')
    const [alpha, beta] = screen.getAllByRole('option')

    expect(installLevelOf(alpha)).toBe('partial')
    expect(within(alpha).getByText('External')).toBeInTheDocument()
    expect(
      within(alpha).getByText('Installed in Claude Code. External in Cursor', {
        selector: '.sr-only',
      })
    ).toBeInTheDocument()
    expect(installLevelOf(beta)).toBeNull()
    expect(updateIconOf(beta)).not.toBeNull()
    expect(within(beta).queryByText('External')).not.toBeInTheDocument()
    const spoken = 'Installed in Claude Code. Update ready in Claude Code. External in Cursor'
    expect(within(beta).getByText(spoken, { selector: '.sr-only' })).toBeInTheDocument()
    expect(within(beta).getByRole('tooltip', { hidden: true })).toHaveTextContent(spoken)
  })

  it('names both collision kinds while showing the higher-priority External label', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        perTarget: [
          { target: '~/.claude/skills', state: 'external' },
          { target: '~/.agents/skills', state: 'other-registry' },
        ],
      }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Alpha')
    const row = screen.getByRole('option')

    expect(within(row).getByText('External')).toBeInTheDocument()
    expect(within(row).queryByText('Other registry')).not.toBeInTheDocument()
    const spoken = 'External in Claude Code. Held by another registry in Cursor'
    expect(within(row).getByText(spoken, { selector: '.sr-only' })).toBeInTheDocument()
    expect(within(row).getByRole('tooltip', { hidden: true })).toHaveTextContent(spoken)
  })

  it('marks a row whose skill was removed from its registry', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        softDeleted: true,
        perTarget: [
          { target: '~/.claude/skills', state: 'installed' },
          { target: '~/.agents/skills', state: 'removed-from-registry' },
        ],
      }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Alpha')
    const row = screen.getByRole('option')

    expect(installLevelOf(row)).toBe('full')
    expect(within(row).getByText('Removed')).toBeInTheDocument()
    expect(within(row).getByText('×')).toBeInTheDocument()
    expect(
      within(row).getByText('Installed in Claude Code, Cursor. Removed in Cursor')
    ).toBeInTheDocument()
  })

  it("marks a row whose skill's registry was deleted", async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        orphaned: true,
        perTarget: [
          { target: '~/.claude/skills', state: 'installed' },
          { target: '~/.agents/skills', state: 'not-installed' },
        ],
      }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Alpha')
    const row = screen.getByRole('option')

    expect(installLevelOf(row)).toBe('partial')
    expect(within(row).getByText('Orphaned')).toBeInTheDocument()
    expect(within(row).getByText('⊘')).toBeInTheDocument()
    expect(
      within(row).getByText('Installed in Claude Code. Orphaned in Claude Code')
    ).toBeInTheDocument()
  })

  it('shows Repair over Update when a row has both', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        perTarget: [
          { target: '~/.claude/skills', state: 'update-available' },
          { target: '~/.agents/skills', state: 'needs-repair' },
        ],
      }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Alpha')
    const row = screen.getByRole('option')

    expect(within(row).getByText('Repair')).toBeInTheDocument()
    expect(updateIconOf(row)).toBeNull()
    expect(
      within(row).getByText('Installed in Claude Code, Cursor. Needs repair in Cursor')
    ).toBeInTheDocument()
  })

  it('hides the column header from assistive tech', async () => {
    const skills = [skill({ id: 'alpha', name: 'Alpha', description: 'First skill' })]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Alpha')

    expect(isInaccessible(document.querySelector('.catalogue-head')!)).toBe(true)
  })

  it('judges and lists only the visible targets from detection results', async () => {
    const hidden: InstallTargetStatus = {
      id: '~/.codeium/windsurf/skills',
      label: 'Windsurf',
      shared: false,
      visible: false,
      agents: [{ id: 'windsurf', displayName: 'Windsurf', detected: false }],
    }
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        perTarget: [
          { target: '~/.claude/skills', state: 'installed' },
          { target: '~/.agents/skills', state: 'not-installed' },
          { target: '~/.codeium/windsurf/skills', state: 'installed' },
        ],
      }),
    ]
    render(
      <App
        api={fakeApi(syncStatus({ registries: [reg()] }), skills, {
          detectTargets: vi
            .fn()
            .mockResolvedValue(detection([CLAUDE_CODE_TARGET, CURSOR_SHARED_TARGET, hidden])),
        })}
      />
    )
    await screen.findByText('Alpha')

    const row = screen.getByRole('option')
    expect(installLevelOf(row)).toBe('partial')
    expect(within(row).getByRole('tooltip', { hidden: true })).toHaveTextContent(/^Claude Code$/)

    fireEvent.click(screen.getByText('Alpha'))
    const onThisMac = await screen.findByRole('region', { name: 'On this Mac' })
    expect(within(onThisMac).getByText('Claude Code')).toBeInTheDocument()
    expect(within(onThisMac).getByText('Cursor')).toBeInTheDocument()
    expect(within(onThisMac).queryByText('Windsurf')).not.toBeInTheDocument()

    const detail = screen.getByRole('region', { name: 'Skill detail' })
    expect(within(detail).queryByRole('button', { name: /Choose .* target/ })).toBeNull()
    expect(within(detail).queryByRole('menu')).toBeNull()
    expect(detail.textContent).not.toMatch(/\bapps\b/)
  })

  it('makes the main button Install to all for the lacking targets no one else holds', async () => {
    const zencoder: InstallTargetStatus = {
      id: '~/.zencoder/skills',
      label: 'Zencoder',
      shared: false,
      visible: true,
      agents: [],
    }
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        perTarget: [
          { target: '~/.claude/skills', state: 'other-registry' },
          { target: '~/.config/goose/skills', state: 'external' },
          { target: '~/.agents/skills', state: 'not-installed' },
          { target: '~/.zencoder/skills', state: 'update-available', installedVersion: 'abc1234' },
        ],
      }),
    ]
    const api = fakeApi(syncStatus({ registries: [reg()] }), skills, {
      install: vi.fn().mockResolvedValue({
        registryId: REG,
        folderName: 'alpha',
        skillId: `${REG}/alpha`,
        mirrorRevision: 'deadbeef',
        contentHash: 'hash',
        provenanceSha: 'deadbeef',
        cliVersion: '1.7.0',
        perTarget: [],
        installedAt: new Date().toISOString(),
      }),
      detectTargets: vi
        .fn()
        .mockResolvedValue(
          detection([CLAUDE_CODE_TARGET, GOOSE_TARGET, WIDE_SHARED_TARGET, zencoder])
        ),
    })
    render(<App api={api} />)
    fireEvent.click(await screen.findByText('Alpha'))

    const actions = document.querySelector('.detail-actions') as HTMLElement
    expect(
      within(actions)
        .getAllByRole('button')
        .map((button) => button.textContent)
    ).toEqual(['Install to all', 'Review changes', 'Remove'])
    await act(async () => {
      within(actions).getByRole('button', { name: 'Install to all' }).click()
    })
    expect(api.install).toHaveBeenLastCalledWith({
      registryId: REG,
      folderName: 'alpha',
      mirrorRevision: 'deadbeef',
      targets: ['~/.agents/skills'],
    })
    expect(api.repair).not.toHaveBeenCalled()
  })

  it('shows a target held by another registry and leaves it out of Install to all', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        perTarget: [
          { target: '~/.claude/skills', state: 'other-registry' },
          { target: '~/.config/goose/skills', state: 'not-installed' },
          { target: '~/.agents/skills', state: 'not-installed' },
        ],
      }),
    ]
    const api = fakeApi(syncStatus({ registries: [reg()] }), skills, {
      install: vi.fn().mockResolvedValue({
        registryId: REG,
        folderName: 'alpha',
        skillId: `${REG}/alpha`,
        mirrorRevision: 'deadbeef',
        contentHash: 'hash',
        provenanceSha: 'deadbeef',
        cliVersion: '1.7.0',
        perTarget: [],
        installedAt: new Date().toISOString(),
      }),
      detectTargets: vi
        .fn()
        .mockResolvedValue(detection([CLAUDE_CODE_TARGET, GOOSE_TARGET, WIDE_SHARED_TARGET])),
    })
    render(<App api={api} />)
    fireEvent.click(await screen.findByText('Alpha'))

    expect(within(screen.getByRole('option')).queryByText('Other registry')).not.toBeInTheDocument()
    const onThisMac = await screen.findByRole('region', { name: 'On this Mac' })
    expect(within(onThisMac).getByText('Held by another registry')).toBeInTheDocument()
    expect(
      within(onThisMac).queryByRole('button', { name: 'Install to Claude Code' })
    ).not.toBeInTheDocument()

    await act(async () => {
      screen.getByRole('button', { name: 'Install to all' }).click()
    })
    expect(api.install).toHaveBeenLastCalledWith({
      registryId: REG,
      folderName: 'alpha',
      mirrorRevision: 'deadbeef',
      targets: ['~/.config/goose/skills', '~/.agents/skills'],
    })
  })

  it('gives every visible target its own actions in the detail panel, plus Install to all', async () => {
    const zencoder: InstallTargetStatus = {
      id: '~/.zencoder/skills',
      label: 'Zencoder, Zenflow',
      shared: false,
      visible: true,
      agents: [],
    }
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        perTarget: [
          { target: '~/.claude/skills', state: 'installed' },
          { target: '~/.config/goose/skills', state: 'update-available' },
          { target: '~/.agents/skills', state: 'not-installed' },
          { target: '~/.zencoder/skills', state: 'not-installed' },
        ],
      }),
    ]
    const result = {
      registryId: REG,
      folderName: 'alpha',
      skillId: `${REG}/alpha`,
      mirrorRevision: 'deadbeef',
      contentHash: 'hash',
      provenanceSha: 'deadbeef',
      cliVersion: '1.7.0',
      perTarget: [],
      installedAt: new Date().toISOString(),
    }
    const api = fakeApi(syncStatus({ registries: [reg()] }), skills, {
      install: vi.fn().mockResolvedValue(result),
      repair: vi.fn().mockResolvedValue(result),
      uninstall: vi
        .fn()
        .mockResolvedValue({ registryId: REG, folderName: 'alpha', skillId: '', perTarget: [] }),
      detectTargets: vi
        .fn()
        .mockResolvedValue(
          detection([CLAUDE_CODE_TARGET, GOOSE_TARGET, WIDE_SHARED_TARGET, zencoder])
        ),
    })
    render(<App api={api} />)
    fireEvent.click(await screen.findByText('Alpha'))
    const onThisMac = await screen.findByRole('region', { name: 'On this Mac' })

    expect(
      within(onThisMac)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label') ?? button.textContent)
    ).toEqual([
      'Remove from Claude Code',
      'Update Goose',
      'Remove from Goose',
      'Install to Cline, Codex, Cursor, Zed',
      'Install to Zencoder, Zenflow',
    ])

    const request = { registryId: REG, folderName: 'alpha', mirrorRevision: 'deadbeef' }
    await act(async () => {
      screen.getByRole('button', { name: 'Install to all' }).click()
    })
    expect(api.install).toHaveBeenLastCalledWith({
      ...request,
      targets: ['~/.agents/skills', '~/.zencoder/skills'],
    })

    await act(async () => {
      within(onThisMac).getByRole('button', { name: 'Install to Zencoder, Zenflow' }).click()
    })
    expect(api.install).toHaveBeenLastCalledWith({ ...request, targets: ['~/.zencoder/skills'] })

    await act(async () => {
      within(onThisMac).getByRole('button', { name: 'Update Goose' }).click()
    })
    expect(api.repair).toHaveBeenLastCalledWith({ ...request, targets: ['~/.config/goose/skills'] })

    await act(async () => {
      within(onThisMac).getByRole('button', { name: 'Remove from Goose' }).click()
    })
    expect(api.uninstall).not.toHaveBeenCalled()
    await act(async () => {
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }).click()
    })
    expect(api.uninstall).toHaveBeenCalledWith({
      registryId: REG,
      folderName: 'alpha',
      targets: ['~/.config/goose/skills'],
    })
  })

  it('stops counting a target once removing its last install hides it', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        perTarget: [{ target: '~/.config/goose/skills', state: 'installed' }],
      }),
    ]
    const undetectedGoose = { ...GOOSE_TARGET, label: 'Goose' }
    const api = fakeApi(syncStatus({ registries: [reg()] }), skills, {
      uninstall: vi
        .fn()
        .mockResolvedValue({ registryId: REG, folderName: 'alpha', skillId: '', perTarget: [] }),
      detectTargets: vi
        .fn()
        .mockResolvedValueOnce(detection([CLAUDE_CODE_TARGET, undetectedGoose]))
        .mockResolvedValue(detection([CLAUDE_CODE_TARGET, { ...undetectedGoose, visible: false }])),
    })
    render(<App api={api} />)
    fireEvent.click(await screen.findByText('Alpha'))
    const row = screen.getByRole('option')
    expect(within(row).getByText('Installed in Goose')).toBeInTheDocument()

    await act(async () => {
      screen.getByRole('button', { name: 'Remove from Goose' }).click()
    })
    await act(async () => {
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }).click()
    })

    expect(within(row).getByText('Not installed')).toBeInTheDocument()
  })

  it('names the Shared Target by its detected label', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        perTarget: [{ target: '~/.agents/skills', state: 'installed' }],
      }),
    ]
    render(
      <App
        api={fakeApi(syncStatus(), skills, {
          detectTargets: vi
            .fn()
            .mockResolvedValue(
              detection([CLAUDE_CODE_TARGET, { ...CURSOR_SHARED_TARGET, label: 'Shared folder' }])
            ),
        })}
      />
    )
    await screen.findByText('Alpha')

    expect(
      within(screen.getByRole('option')).getByRole('tooltip', { hidden: true })
    ).toHaveTextContent(/^Shared folder$/)
  })

  it.each([
    ['installed', 'full'],
    ['needs-repair', 'full'],
    ['removed-from-registry', 'full'],
    ['external', 'none'],
    ['orphaned', 'none'],
    ['other-registry', 'none'],
    ['not-installed', 'none'],
  ] as const)('shows %s on both targets as the %s glyph', async (state, level) => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        perTarget: [
          { target: '~/.claude/skills', state },
          { target: '~/.agents/skills', state },
        ],
      }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Alpha')

    expect(installLevelOf(screen.getByRole('option'))).toBe(level)
  })

  it('shows the update icon in place of the install glyph', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        perTarget: [
          { target: '~/.claude/skills', state: 'update-available' },
          { target: '~/.agents/skills', state: 'update-available' },
        ],
      }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Alpha')
    const row = screen.getByRole('option')

    expect(updateIconOf(row)).not.toBeNull()
    expect(installLevelOf(row)).toBeNull()
  })

  it('never shows Other registry as text on a row', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        perTarget: [
          { target: '~/.claude/skills', state: 'other-registry' },
          { target: '~/.agents/skills', state: 'not-installed' },
        ],
      }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Alpha')
    const row = screen.getByRole('option')

    expect(within(row).queryByText('Other registry')).not.toBeInTheDocument()
    expect(
      within(row).getByText('Held by another registry in Claude Code', { selector: '.sr-only' })
    ).toBeInTheDocument()
  })

  it('treats a target with no reported state as not installed', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        perTarget: [{ target: '~/.claude/skills', state: 'installed' }],
      }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Alpha')

    expect(installLevelOf(screen.getByRole('option'))).toBe('partial')
  })

  it('has no Revision column', async () => {
    const skills = [
      skill({ id: 'alpha', name: 'Alpha', description: 'First skill', latestVersion: '9f8e7d6' }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Alpha')

    expect(screen.queryByText('Revision')).not.toBeInTheDocument()
    expect(within(screen.getByRole('option')).queryByText('9f8e7d6')).not.toBeInTheDocument()
  })

  it('shows the Registry colour dot, named for the Registry, on each row', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        registryLabel: 'team/skills',
      }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Alpha')

    expect(
      within(screen.getByRole('option')).getByRole('img', { name: 'team/skills' })
    ).toBeInTheDocument()
  })

  it('shows a chosen Registry Colour on the sidebar and catalogue dots', async () => {
    const skills = [
      skill({ id: 'alpha', name: 'Alpha', description: 'First skill', registryId: 'default' }),
    ]
    render(
      <App
        api={fakeApi(syncStatus(), skills, {
          listRegistries: vi.fn().mockResolvedValue([registryRecord({ colour: '#aabbcc' })]),
        })}
      />
    )
    await screen.findByText('Alpha')

    expect(registryButton('anthropics/skills').querySelector('.dot')).toHaveStyle({
      background: '#aabbcc',
    })
    expect(
      within(screen.getByRole('option')).getByRole('img', { name: 'anthropics/skills' })
    ).toHaveStyle({ background: '#aabbcc' })
  })

  it('shows a disabled Registry grey even when it has a chosen colour', async () => {
    render(
      <App
        api={fakeApi(syncStatus(), [], {
          listRegistries: vi
            .fn()
            .mockResolvedValue([registryRecord({ enabled: false, colour: '#aabbcc' })]),
        })}
      />
    )
    await screen.findByRole('navigation', { name: 'Registries' })

    expect(registryButton('anthropics/skills').querySelector('.dot')).toHaveStyle({
      background: '#5b5b64',
    })
    await openSettings()
    const [row] = within(screen.getByRole('main', { name: 'Settings' })).getAllByRole('listitem')
    expect(row.querySelector('.dot')).toHaveStyle({ background: '#5b5b64' })
  })
})

describe('Catalogue empty states', () => {
  const installedSkill = skill({
    id: 'alpha',
    name: 'Alpha',
    description: 'Up to date',
    perTarget: [{ target: '~/.claude/skills', state: 'installed' }],
  })
  const availableSkill = skill({
    id: 'beta',
    name: 'Beta',
    description: 'Not installed yet',
    perTarget: [{ target: '~/.claude/skills', state: 'not-installed' }],
  })

  it('says there are no updates in the Updates view', async () => {
    render(<App api={fakeApi(syncStatus(), [installedSkill])} />)
    await screen.findByText('Alpha')

    fireEvent.click(viewButton('Updates'))
    expect(screen.getByText('No updates available.')).toBeInTheDocument()
  })

  it('says there are no installed skills in the Installed view', async () => {
    render(<App api={fakeApi(syncStatus(), [availableSkill])} />)
    await screen.findByText('Beta')

    fireEvent.click(viewButton('Installed'))
    expect(screen.getByText('No installed skills.')).toBeInTheDocument()
  })

  it('says there are no skills yet for an empty catalogue', async () => {
    render(<App api={fakeApi(syncStatus(), [])} />)
    expect(await screen.findByText('No skills yet.')).toBeInTheDocument()
  })

  it('says the catalogue is syncing while a sync is in flight', async () => {
    render(<App api={fakeApi(syncStatus({ phase: 'syncing' }), [])} />)
    expect(await screen.findByText('Syncing catalogue…')).toBeInTheDocument()
  })

  it('points at Settings when the registry has no skills', async () => {
    render(<App api={fakeApi(syncStatus({ phase: 'failed', reason: 'empty' }), [])} />)
    expect(
      await screen.findByText('No skills found — check the repo URL in Settings')
    ).toBeInTheDocument()
  })

  it('says there are no skills from a registry that supplies none', async () => {
    const secondRegistry = registryRecord({
      id: 'reg-2',
      url: 'https://github.com/example/skills',
      githubOwner: 'example',
      githubRepo: 'skills',
    })
    render(
      <App
        api={fakeApi(syncStatus(), [installedSkill], {
          listRegistries: vi.fn().mockResolvedValue([DEFAULT_REGISTRY_RECORD, secondRegistry]),
        })}
      />
    )
    await screen.findByText('Alpha')

    fireEvent.click(registryButton('example/skills'))
    expect(screen.getByText('No skills from this registry.')).toBeInTheDocument()
  })
})

const BOTH_TARGETS = [CLAUDE_CODE_TARGET, CURSOR_SHARED_TARGET]

function registryRecord(overrides: Partial<RegistryRecord> = {}): RegistryRecord {
  return { ...DEFAULT_REGISTRY_RECORD, ...overrides }
}

async function openSettings(): Promise<void> {
  await act(async () => {
    screen.getByRole('button', { name: 'Settings' }).click()
  })
  await screen.findByRole('main', { name: 'Settings' })
}

function openAddMenu(): void {
  fireEvent.click(screen.getByRole('button', { name: '+ Add registry' }))
}

function startGitAdd(): void {
  openAddMenu()
  fireEvent.click(screen.getByRole('menuitem', { name: /Git repository/ }))
}

describe('Settings registry list', () => {
  it('lists each registry as a row with url, branch, skill count, and sync state', async () => {
    const registries = [
      registryRecord({
        id: 'default',
        syncStatus: {
          registryId: 'default',
          phase: 'synced',
          lastSyncedAt: new Date().toISOString(),
          visibleSkillCount: 5,
        },
      }),
      registryRecord({
        id: 'team',
        url: 'https://github.com/team/skills',
        branch: 'release',
        enabled: false,
        githubOwner: 'team',
        githubRepo: 'skills',
        syncStatus: { registryId: 'team', phase: 'synced', lastSyncedAt: null },
      }),
    ]
    const api = fakeApi(syncStatus(), [], {
      listRegistries: vi.fn().mockResolvedValue(registries),
    })
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openSettings()
    const settings = screen.getByRole('main', { name: 'Settings' })

    expect(
      within(settings).getByText(/Registries supply skills to the combined catalogue/)
    ).toBeInTheDocument()
    const [anthropics, team] = within(settings).getAllByRole('listitem')

    expect(within(anthropics).getByText('anthropics/skills')).toBeInTheDocument()
    expect(within(anthropics).getByText(DEFAULT_REGISTRY_RECORD.url)).toBeInTheDocument()
    expect(within(anthropics).getByText('main')).toBeInTheDocument()
    expect(within(anthropics).getByText('5 skills')).toBeInTheDocument()
    expect(within(anthropics).getByText('Synced')).toBeInTheDocument()

    expect(within(team).getByText('team/skills')).toBeInTheDocument()
    expect(within(team).getByText('https://github.com/team/skills')).toBeInTheDocument()
    expect(within(team).getByText('release')).toBeInTheDocument()
    expect(within(team).getByText(/^Disabled/)).toBeInTheDocument()
    expect(within(team).getByRole('button', { name: 'Sync team/skills' })).toBeDisabled()
    expect(within(team).getByRole('button', { name: 'Edit team/skills' })).toBeEnabled()
  })

  it('calls out an access-required failure with its guidance and keeps Sync available', async () => {
    const registries = [
      registryRecord({ id: 'default' }),
      registryRecord({
        id: 'team',
        url: 'https://github.com/team/skills',
        githubOwner: 'team',
        githubRepo: 'skills',
        syncStatus: {
          registryId: 'team',
          phase: 'failed',
          lastSyncedAt: null,
          reason: 'access-required',
          stale: true,
        },
      }),
    ]
    const api = fakeApi(syncStatus(), [], {
      listRegistries: vi.fn().mockResolvedValue(registries),
    })
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openSettings()
    const [anthropics, team] = within(screen.getByRole('main', { name: 'Settings' })).getAllByRole(
      'listitem'
    )

    expect(within(team).getByText('Repository not found or access required')).toBeInTheDocument()
    expect(
      within(team).getByText(/Verify you can clone it over HTTPS using system Git/)
    ).toBeInTheDocument()
    expect(within(team).getByText('Sync failed — showing last snapshot')).toBeInTheDocument()
    expect(
      within(anthropics).queryByText('Repository not found or access required')
    ).not.toBeInTheDocument()

    await act(async () => {
      within(team).getByRole('button', { name: 'Sync team/skills' }).click()
    })
    expect(api.syncRegistry).toHaveBeenCalledWith('team')
  })

  it('offers a Git repository or a folder from the add menu at the foot of the registry list', async () => {
    render(<App api={fakeApi(syncStatus())} />)
    await screen.findByText('Synced')
    await openSettings()
    expect(screen.queryByRole('menu', { name: 'Add registry' })).not.toBeInTheDocument()

    openAddMenu()
    const menu = screen.getByRole('menu', { name: 'Add registry' })
    expect(within(menu).getByRole('menuitem', { name: /Git repository/ })).toBeInTheDocument()
    expect(within(menu).getByRole('menuitem', { name: /Folder on this Mac/ })).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('menu', { name: 'Add registry' })).not.toBeInTheDocument()
  })

  it('opens a Git row whose Add waits for a URL and whose branch defaults until changed', async () => {
    render(<App api={fakeApi(syncStatus())} />)
    await screen.findByText('Synced')
    await openSettings()
    startGitAdd()
    const add = screen.getByRole('form', { name: 'Add registry' })

    expect(within(add).getByRole('button', { name: 'Add' })).toBeDisabled()
    expect(screen.queryByLabelText('Repository branch')).not.toBeInTheDocument()

    fireEvent.change(within(add).getByLabelText('Repository URL'), {
      target: { value: 'https://github.com/example/team-skills' },
    })
    expect(within(add).getByRole('button', { name: 'Add' })).toBeEnabled()

    fireEvent.click(screen.getByRole('button', { name: /Branch: default/ }))
    expect(screen.getByLabelText('Repository branch')).toHaveAttribute(
      'placeholder',
      'default branch'
    )

    fireEvent.click(within(add).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('form', { name: 'Add registry' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '+ Add registry' })).toBeInTheDocument()
  })

  it('closes the add row when Escape is pressed in the expanded Branch field', async () => {
    render(<App api={fakeApi(syncStatus())} />)
    await screen.findByText('Synced')
    await openSettings()
    startGitAdd()
    fireEvent.click(screen.getByRole('button', { name: /Branch: default/ }))

    const branch = screen.getByLabelText('Repository branch')
    branch.focus()
    fireEvent.keyDown(branch, { key: 'Escape' })

    expect(screen.queryByRole('form', { name: 'Add registry' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Repository branch')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '+ Add registry' })).toBeInTheDocument()
  })

  it('hides branch controls for folder paths typed into the Git row and keeps them for Git URLs', async () => {
    render(<App api={fakeApi(syncStatus())} />)
    await screen.findByText('Synced')
    await openSettings()
    startGitAdd()
    for (const value of ['/Users/me/skills', '~/skills']) {
      fireEvent.change(screen.getByLabelText('Repository URL'), { target: { value } })
      expect(screen.queryByRole('button', { name: /Branch: default/ })).not.toBeInTheDocument()
    }
    fireEvent.change(screen.getByLabelText('Repository URL'), {
      target: { value: 'file:///skills' },
    })
    expect(screen.getByRole('button', { name: /Branch: default/ })).toBeInTheDocument()
  })

  it('adds a picked folder from its own row and leaves the menu closed when the picker is cancelled', async () => {
    const api = fakeApi(syncStatus(), [], {
      chooseRegistryFolder: vi.fn().mockResolvedValue(null),
      addRegistry: vi.fn().mockResolvedValue(registryRecord({ id: 'local' })),
    })
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openSettings()

    openAddMenu()
    await act(async () => {
      screen.getByRole('menuitem', { name: /Folder on this Mac/ }).click()
    })
    expect(screen.queryByRole('form', { name: 'Add registry' })).not.toBeInTheDocument()
    expect(screen.queryByRole('menu', { name: 'Add registry' })).not.toBeInTheDocument()

    vi.mocked(api.chooseRegistryFolder).mockResolvedValue('/Users/me/skills')
    openAddMenu()
    await act(async () => {
      screen.getByRole('menuitem', { name: /Folder on this Mac/ }).click()
    })
    const add = screen.getByRole('form', { name: 'Add registry' })
    expect(within(add).getByText('/Users/me/skills')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Branch: default/ })).not.toBeInTheDocument()

    await act(async () => {
      within(add).getByRole('button', { name: 'Add' }).click()
    })
    expect(api.addRegistry).toHaveBeenCalledWith({ url: '/Users/me/skills' })
    expect(screen.queryByRole('form', { name: 'Add registry' })).not.toBeInTheDocument()
  })

  it('fills the edit URL from the folder picker and hides its Branch field', async () => {
    const api = fakeApi(syncStatus(), [], {
      chooseRegistryFolder: vi.fn().mockResolvedValue('~/other-skills'),
    })
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Edit anthropics/skills' }))
    const edit = screen.getByRole('form', { name: 'Edit anthropics/skills' })
    await act(async () => {
      within(edit).getByRole('button', { name: 'Choose folder…' }).click()
    })
    expect(within(edit).getByLabelText('Registry URL')).toHaveValue('~/other-skills')
    expect(within(edit).queryByLabelText('Branch')).not.toBeInTheDocument()
  })

  it('opens an existing local registry with its path and no Branch field', async () => {
    const local = registryRecord({
      source: 'local',
      url: '/Users/me/skills',
      branch: '',
      automaticName: '~/skills',
      githubOwner: null,
      githubRepo: null,
    })
    render(
      <App
        api={fakeApi(syncStatus(), [], { listRegistries: vi.fn().mockResolvedValue([local]) })}
      />
    )
    await screen.findByText('Synced')
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Edit ~/skills' }))
    expect(screen.getByLabelText('Registry URL')).toHaveValue('/Users/me/skills')
    expect(screen.queryByLabelText('Branch')).not.toBeInTheDocument()
  })

  it('adds a registry with an optional branch', async () => {
    const added = registryRecord({ id: 'new', url: 'https://github.com/example/team-skills' })
    const api = fakeApi(syncStatus(), [], {
      addRegistry: vi.fn().mockResolvedValue(added),
    })
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openSettings()

    startGitAdd()
    fireEvent.change(screen.getByLabelText('Repository URL'), {
      target: { value: 'https://github.com/example/team-skills' },
    })
    await act(async () => {
      screen.getByRole('button', { name: 'Add' }).click()
    })
    expect(api.addRegistry).toHaveBeenCalledWith({
      url: 'https://github.com/example/team-skills',
    })
  })

  it('surfaces a credential-bearing url rejection from the backend', async () => {
    const api = fakeApi(syncStatus(), [], {
      addRegistry: vi
        .fn()
        .mockRejectedValue(new Error('Registry URL must not contain embedded credentials')),
    })
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openSettings()

    startGitAdd()
    fireEvent.change(screen.getByLabelText('Repository URL'), {
      target: { value: 'https://user:tok@github.com/example/secret' },
    })
    await act(async () => {
      screen.getByRole('button', { name: 'Add' }).click()
    })
    expect(
      await screen.findByText(/Registry URL must not contain embedded credentials/)
    ).toBeInTheDocument()
  })

  it('shows a branch-required add error while keeping the branch field available', async () => {
    const api = fakeApi(syncStatus(), [], {
      addRegistry: vi
        .fn()
        .mockRejectedValue(
          new Error('Could not detect the default branch; specify a branch for this registry.')
        ),
    })
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openSettings()

    startGitAdd()
    fireEvent.change(screen.getByLabelText('Repository URL'), {
      target: { value: 'https://example.com/private/skills' },
    })
    await act(async () => {
      screen.getByRole('button', { name: 'Add' }).click()
    })
    expect(await screen.findByText(/specify a branch for this registry/)).toBeInTheDocument()
    expect(screen.getByLabelText('Repository branch')).toBeInTheDocument()
  })

  it('shows stored Auto Update switches and saves either flipped value before reloading', async () => {
    const registries = [registryRecord({ autoUpdate: false })]
    const api = fakeApi(syncStatus(), [], {
      listRegistries: vi.fn().mockImplementation(async () => registries),
      updateRegistry: vi.fn().mockImplementation(async (req) => {
        registries[0] = registryRecord({ autoUpdate: req.autoUpdate })
        return registries[0]
      }),
    })
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openSettings()
    const toggle = screen.getByRole('switch', { name: 'anthropics/skills auto update' })
    expect(toggle).not.toBeChecked()
    expect(screen.getByText('Auto-update')).toBeVisible()
    const catalogueReads = vi.mocked(api.getCatalogue).mock.calls.length
    const registryReads = vi.mocked(api.listRegistries).mock.calls.length
    await act(async () => {
      toggle.click()
    })
    expect(api.updateRegistry).toHaveBeenCalledWith({ id: 'default', autoUpdate: true })
    expect(toggle).toBeChecked()
    expect(vi.mocked(api.getCatalogue).mock.calls.length).toBeGreaterThan(catalogueReads)
    expect(vi.mocked(api.listRegistries).mock.calls.length).toBeGreaterThan(registryReads)
    await act(async () => {
      toggle.click()
    })
    expect(api.updateRegistry).toHaveBeenLastCalledWith({ id: 'default', autoUpdate: false })
    expect(toggle).not.toBeChecked()
  })

  it('previews a picked Registry Colour on the Settings dot without saving it', async () => {
    const api = fakeApi(syncStatus(), [], {
      listRegistries: vi.fn().mockResolvedValue([registryRecord({ colour: '#aabbcc' })]),
    })
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openSettings()
    const button = screen.getByRole('button', { name: 'Change colour for anthropics/skills' })
    const input = screen.getByLabelText<HTMLInputElement>('Colour for anthropics/skills')
    const opened = vi.fn()
    input.addEventListener('click', opened)

    fireEvent.click(button)
    expect(opened).toHaveBeenCalledOnce()
    expect(input).toHaveValue('#aabbcc')

    fireEvent.input(input, { target: { value: '#112233' } })
    expect(button.querySelector('.dot')).toHaveStyle({ background: '#112233' })
    expect(api.updateRegistry).not.toHaveBeenCalled()
  })

  it('saves a picked Registry Colour once when the wheel settles and shows it everywhere', async () => {
    const registries = [registryRecord()]
    const skills = [
      skill({ id: 'alpha', name: 'Alpha', description: 'First skill', registryId: 'default' }),
    ]
    const api = fakeApi(syncStatus(), skills, {
      listRegistries: vi.fn().mockImplementation(async () => registries),
      updateRegistry: vi.fn().mockImplementation(async (req) => {
        registries[0] = registryRecord({ colour: req.colour })
        return registries[0]
      }),
    })
    render(<App api={api} />)
    await screen.findByText('Alpha')
    await openSettings()
    const input = screen.getByLabelText('Colour for anthropics/skills')
    const registryReads = vi.mocked(api.listRegistries).mock.calls.length

    fireEvent.input(input, { target: { value: '#112233' } })
    fireEvent.input(input, { target: { value: '#445566' } })
    fireEvent.change(input, { target: { value: '#445566' } })

    await waitFor(() => expect(api.updateRegistry).toHaveBeenCalledOnce())
    expect(api.updateRegistry).toHaveBeenCalledWith({ id: 'default', colour: '#445566' })
    await waitFor(() =>
      expect(registryButton('anthropics/skills').querySelector('.dot')).toHaveStyle({
        background: '#445566',
      })
    )
    expect(vi.mocked(api.listRegistries).mock.calls.length).toBeGreaterThan(registryReads)
    expect(
      screen
        .getByRole('button', { name: 'Change colour for anthropics/skills' })
        .querySelector('.dot')
    ).toHaveStyle({ background: '#445566' })
    expect(registryButton('anthropics/skills').querySelector('.dot')).toHaveStyle({
      background: '#445566',
    })
    fireEvent.click(viewButton('Catalogue'))
    expect(
      within(await screen.findByRole('option')).getByRole('img', { name: 'anthropics/skills' })
    ).toHaveStyle({ background: '#445566' })
  })

  it('keeps the Registry row mounted and enabled while dragging on the colour wheel', async () => {
    const registries = [registryRecord()]
    const api = fakeApi(syncStatus(), [], {
      listRegistries: vi.fn().mockImplementation(async () => registries),
      updateRegistry: vi.fn().mockImplementation(async (req) => {
        registries[0] = registryRecord({ colour: req.colour })
        return registries[0]
      }),
    })
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openSettings()
    const input = screen.getByLabelText('Colour for anthropics/skills')
    const sync = screen.getByRole('button', { name: 'Sync anthropics/skills' })

    for (const value of ['#111111', '#222222', '#333333']) {
      fireEvent.input(input, { target: { value } })
      fireEvent.change(input, { target: { value } })
      await act(async () => {})
      expect(sync).toBeEnabled()
      expect(screen.getByRole('button', { name: 'Sync all' })).toBeEnabled()
    }
    expect(api.updateRegistry).not.toHaveBeenCalled()

    await waitFor(() => expect(api.updateRegistry).toHaveBeenCalledOnce())
    expect(api.updateRegistry).toHaveBeenCalledWith({ id: 'default', colour: '#333333' })
    await waitFor(() => expect(registries[0].colour).toBe('#333333'))
    await act(async () => {})
    expect(sync).toBeEnabled()
    expect(sync).toBeInTheDocument()
    expect(screen.getByLabelText('Colour for anthropics/skills')).toBe(input)
  })

  it('saves a pending Registry Colour when leaving the row before the wheel settles', async () => {
    const api = fakeApi(syncStatus())
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openSettings()
    const input = screen.getByLabelText('Colour for anthropics/skills')

    fireEvent.change(input, { target: { value: '#112233' } })
    fireEvent.click(screen.getByRole('button', { name: 'Edit anthropics/skills' }))

    await waitFor(() =>
      expect(api.updateRegistry).toHaveBeenCalledWith({ id: 'default', colour: '#112233' })
    )
    expect(api.updateRegistry).toHaveBeenCalledOnce()
  })

  it('shows a rejected Registry Colour save and puts the saved colour back', async () => {
    const api = fakeApi(syncStatus(), [], {
      listRegistries: vi.fn().mockResolvedValue([registryRecord({ colour: '#aabbcc' })]),
      updateRegistry: vi.fn().mockRejectedValue(new Error('Colour must be #rrggbb hex')),
    })
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openSettings()
    const input = screen.getByLabelText('Colour for anthropics/skills')

    fireEvent.input(input, { target: { value: '#112233' } })
    fireEvent.change(input, { target: { value: '#112233' } })

    expect(
      await within(screen.getByRole('region', { name: 'Registries' })).findByRole('alert')
    ).toHaveTextContent('Colour must be #rrggbb hex')
    expect(
      screen
        .getByRole('button', { name: 'Change colour for anthropics/skills' })
        .querySelector('.dot')
    ).toHaveStyle({ background: '#aabbcc' })
    expect(input).toHaveValue('#aabbcc')
  })

  it('offers no colour button on a disabled Registry or the edit row', async () => {
    const api = fakeApi(syncStatus(), [], {
      listRegistries: vi.fn().mockResolvedValue([
        registryRecord({ id: 'default', colour: '#aabbcc' }),
        registryRecord({
          id: 'team',
          url: 'https://github.com/team/skills',
          enabled: false,
          colour: '#aabbcc',
          githubOwner: 'team',
          githubRepo: 'skills',
        }),
      ]),
    })
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openSettings()

    expect(screen.queryByRole('button', { name: 'Change colour for team/skills' })).toBeNull()
    expect(screen.queryByLabelText('Colour for team/skills')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Edit anthropics/skills' }))
    expect(screen.queryByRole('button', { name: /^Change colour for/ })).toBeNull()
    expect(screen.queryByLabelText(/^Colour for/)).toBeNull()
  })

  it('keeps a disabled Registry Auto Update value visible and unchangeable', async () => {
    const api = fakeApi(syncStatus(), [], {
      listRegistries: vi
        .fn()
        .mockResolvedValue([registryRecord({ enabled: false, autoUpdate: true })]),
    })
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openSettings()
    const toggle = screen.getByRole('switch', { name: 'anthropics/skills auto update' })
    expect(toggle).toBeChecked()
    expect(toggle).toBeDisabled()
    fireEvent.click(toggle)
    expect(api.updateRegistry).not.toHaveBeenCalled()
  })

  it('disables Auto Update switches while a Registry operation is pending', async () => {
    let finish!: () => void
    const pending = new Promise<void>((resolve) => {
      finish = resolve
    })
    const api = fakeApi(syncStatus(), [], {
      listRegistries: vi.fn().mockResolvedValue([registryRecord({ autoUpdate: true })]),
      syncRegistry: vi.fn().mockImplementation(async () => {
        await pending
        return DEFAULT_REGISTRY_RECORD.syncStatus
      }),
    })
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Sync anthropics/skills' }))
    const toggle = screen.getByRole('switch', { name: 'anthropics/skills auto update' })
    expect(toggle).toBeChecked()
    expect(toggle).toBeDisabled()
    fireEvent.click(toggle)
    expect(api.updateRegistry).not.toHaveBeenCalled()
    await act(async () => {
      finish()
    })
    expect(toggle).toBeEnabled()
  })

  it('shows an enabled switch per registry that toggles it through the registry update', async () => {
    const api = fakeApi(syncStatus(), [], {
      listRegistries: vi.fn().mockResolvedValue([
        registryRecord({ id: 'default', enabled: true }),
        registryRecord({
          id: 'team',
          url: 'https://github.com/team/skills',
          enabled: false,
          githubOwner: 'team',
          githubRepo: 'skills',
        }),
      ]),
    })
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openSettings()

    const enabledSwitch = screen.getByRole('switch', { name: 'anthropics/skills enabled' })
    const disabledSwitch = screen.getByRole('switch', { name: 'team/skills enabled' })
    expect(enabledSwitch).toBeChecked()
    expect(disabledSwitch).not.toBeChecked()
    expect(screen.getAllByText('Enabled')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /^(Enable|Disable) / })).not.toBeInTheDocument()

    await act(async () => {
      disabledSwitch.click()
    })
    expect(api.updateRegistry).toHaveBeenCalledWith({ id: 'team', enabled: true })
  })

  it('disables, syncs, and removes a registry through the seam', async () => {
    const api = fakeApi(syncStatus(), [], {
      listRegistries: vi.fn().mockResolvedValue([registryRecord({ id: 'default', enabled: true })]),
    })
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openSettings()

    await act(async () => {
      screen.getByRole('switch', { name: 'anthropics/skills enabled' }).click()
    })
    expect(api.updateRegistry).toHaveBeenCalledWith({ id: 'default', enabled: false })

    await act(async () => {
      screen.getByRole('button', { name: 'Sync anthropics/skills' }).click()
    })
    expect(api.syncRegistry).toHaveBeenCalledWith('default')

    await act(async () => {
      screen.getByRole('button', { name: 'Remove anthropics/skills' }).click()
    })
    await act(async () => {
      within(screen.getByRole('alertdialog'))
        .getByRole('button', { name: 'Remove registry' })
        .click()
    })
    expect(api.removeRegistry).toHaveBeenCalledWith('default')
  })

  it('asks for confirmation before removing a registry', async () => {
    const api = fakeApi(syncStatus(), [], {
      listRegistries: vi.fn().mockResolvedValue([registryRecord({ id: 'default' })]),
    })
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openSettings()

    fireEvent.click(screen.getByRole('button', { name: 'Remove anthropics/skills' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Remove registry?' })
    expect(dialog).toHaveAccessibleDescription(/anthropics\/skills/)
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Remove anthropics/skills' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Remove anthropics/skills' }))
    fireEvent.keyDown(document, { key: 'k', metaKey: true })
    expect(screen.getByRole('main', { name: 'Settings' })).toBeInTheDocument()
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()

    expect(api.removeRegistry).not.toHaveBeenCalled()

    await act(async () => {
      within(screen.getByRole('alertdialog'))
        .getByRole('button', { name: 'Remove registry' })
        .click()
    })
    expect(api.removeRegistry).toHaveBeenCalledWith('default')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('warns before a branch change when the registry supplied installed skills', async () => {
    const skills = [
      skill({
        registryId: 'default',
        id: 'default/alpha',
        folderName: 'alpha',
        name: 'Alpha',
        description: 'Installed from default',
        perTarget: [{ target: '~/.claude/skills', state: 'installed' }],
      }),
    ]
    const api = fakeApi(syncStatus(), skills, {
      listRegistries: vi.fn().mockResolvedValue([registryRecord({ id: 'default' })]),
    })
    render(<App api={api} />)
    await screen.findByText('Alpha')
    await openSettings()

    await act(async () => {
      screen.getByRole('button', { name: 'Edit anthropics/skills' }).click()
    })
    fireEvent.change(screen.getByLabelText('Branch'), { target: { value: 'next' } })
    await act(async () => {
      screen.getByRole('button', { name: 'Save' }).click()
    })
    expect(api.updateRegistry).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(/update source/i)

    await act(async () => {
      screen.getByRole('button', { name: /Change branch anyway/i }).click()
    })
    expect(api.updateRegistry).toHaveBeenCalledWith({
      id: 'default',
      url: DEFAULT_REGISTRY_RECORD.url,
      branch: 'next',
      name: '',
    })
  })

  it('cancelling the branch-change warning leaves the registry untouched', async () => {
    const skills = [
      skill({
        registryId: 'default',
        id: 'default/alpha',
        folderName: 'alpha',
        name: 'Alpha',
        description: 'Installed from default',
        perTarget: [{ target: '~/.claude/skills', state: 'installed' }],
      }),
    ]
    const api = fakeApi(syncStatus(), skills, {
      listRegistries: vi.fn().mockResolvedValue([registryRecord({ id: 'default' })]),
    })
    render(<App api={api} />)
    await screen.findByText('Alpha')
    await openSettings()

    await act(async () => {
      screen.getByRole('button', { name: 'Edit anthropics/skills' }).click()
    })
    fireEvent.change(screen.getByLabelText('Branch'), { target: { value: 'next' } })
    await act(async () => {
      screen.getByRole('button', { name: 'Save' }).click()
    })
    expect(screen.getByRole('alert')).toHaveTextContent(/update source/i)
    expect(api.updateRegistry).not.toHaveBeenCalled()

    await act(async () => {
      screen.getByRole('button', { name: 'Cancel' }).click()
    })
    expect(api.updateRegistry).not.toHaveBeenCalled()
    expect(screen.queryByText(/update source/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Branch')).not.toBeInTheDocument()
  })
})

describe('Registry Name', () => {
  it('shows the friendly name in the sidebar, Settings and catalogue rows, with owner/repo on hover', async () => {
    const skills = [
      skill({
        id: 'default/alpha',
        registryId: 'default',
        folderName: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        registryLabel: 'Team skills',
      }),
    ]
    const api = fakeApi(syncStatus(), skills, {
      listRegistries: vi.fn().mockResolvedValue([registryRecord({ name: 'Team skills' })]),
    })
    render(<App api={api} />)
    await screen.findByText('Alpha')

    expect(registryButton('Team skills')).toHaveAttribute(
      'title',
      'Team skills — anthropics/skills'
    )
    expect(
      within(screen.getByRole('option')).getByRole('img', { name: 'Team skills' })
    ).toBeInTheDocument()

    await openSettings()
    expect(screen.getByRole('button', { name: 'Edit Team skills' })).toBeInTheDocument()
  })

  it('edits the name from the Settings edit form', async () => {
    const api = fakeApi(syncStatus(), [], {
      listRegistries: vi.fn().mockResolvedValue([registryRecord({ name: 'Team skills' })]),
    })
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openSettings()
    await act(async () => {
      screen.getByRole('button', { name: 'Edit Team skills' }).click()
    })

    const field = screen.getByLabelText('Name')
    expect(field).toHaveValue('Team skills')
    expect(field).toHaveAttribute('placeholder', 'anthropics/skills')

    fireEvent.change(field, { target: { value: 'Shared skills' } })
    await act(async () => {
      screen.getByRole('button', { name: 'Save' }).click()
    })
    expect(api.updateRegistry).toHaveBeenCalledWith({
      id: 'default',
      url: DEFAULT_REGISTRY_RECORD.url,
      branch: 'main',
      name: 'Shared skills',
    })
  })

  it('starts the Name field empty without a friendly name and sends an empty name to clear it', async () => {
    const api = fakeApi(syncStatus(), [], {
      listRegistries: vi.fn().mockResolvedValue([registryRecord()]),
    })
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openSettings()
    await act(async () => {
      screen.getByRole('button', { name: 'Edit anthropics/skills' }).click()
    })

    expect(screen.getByLabelText('Name')).toHaveValue('')
    await act(async () => {
      screen.getByRole('button', { name: 'Save' }).click()
    })
    expect(api.updateRegistry).toHaveBeenCalledWith(expect.objectContaining({ name: '' }))
  })
})

describe('Catalogue provenance and conflict', () => {
  it('shows registry provenance on skill rows', async () => {
    const skills = [
      skill({
        id: 'r1/alpha',
        folderName: 'alpha',
        name: 'Alpha',
        description: 'A',
        registryLabel: 'team/skills',
      }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Alpha')
    expect(screen.getByRole('img', { name: 'team/skills' })).toBeInTheDocument()
  })

  it('marks same-name skills from different registries as a Skill Conflict', async () => {
    const skills = [
      skill({
        registryId: 'r1',
        id: 'r1/dup',
        folderName: 'dup',
        name: 'Duplicate',
        description: 'from one',
        registryLabel: 'org/one',
        conflict: true,
      }),
      skill({
        registryId: 'r2',
        id: 'r2/dup',
        folderName: 'dup',
        name: 'Duplicate',
        description: 'from two',
        registryLabel: 'org/two',
        conflict: true,
      }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findAllByText('Duplicate')
    expect(screen.getAllByTitle('Skill Conflict').length).toBeGreaterThan(0)
  })

  it('names the other registries on each conflict row, and nothing on other rows', async () => {
    const skills = [
      skill({
        registryId: 'r1',
        id: 'r1/dup',
        folderName: 'dup',
        name: 'Duplicate',
        description: 'from one',
        registryLabel: 'org/one',
        conflict: true,
      }),
      skill({
        registryId: 'r2',
        id: 'r2/dup',
        folderName: 'dup',
        name: 'Duplicate',
        description: 'from two',
        registryLabel: 'org/two',
        conflict: true,
      }),
      skill({
        registryId: 'r3',
        id: 'r3/solo',
        folderName: 'solo',
        name: 'Solo',
        description: 'only here',
        registryLabel: 'org/three',
      }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findByText('Solo')
    const rows = within(screen.getByRole('region', { name: 'Catalogue' })).getAllByRole('option')
    const rowFor = (description: string): HTMLElement =>
      rows.find((row) => within(row).queryByText(description) !== null)!
    expect(within(rowFor('from one')).getByText('org/two')).toBeVisible()
    expect(within(rowFor('from one')).queryByText('org/one')).not.toBeInTheDocument()
    expect(within(rowFor('from two')).getByText('org/one')).toBeVisible()
    expect(within(rowFor('from two')).queryByText('org/two')).not.toBeInTheDocument()
    expect(within(rowFor('only here')).queryByText('Also supplied by')).not.toBeInTheDocument()
  })

  it('flags only the conflict entry that is not installed and tags the one that is', async () => {
    const skills = [
      skill({
        registryId: 'r1',
        id: 'r1/dup',
        folderName: 'dup',
        name: 'Duplicate',
        description: 'from one',
        registryLabel: 'org/one',
        conflict: true,
        perTarget: [
          { target: '~/.claude/skills', state: 'installed' },
          { target: '~/.agents/skills', state: 'installed' },
        ],
      }),
      skill({
        registryId: 'r2',
        id: 'r2/dup',
        folderName: 'dup',
        name: 'Duplicate',
        description: 'from two',
        registryLabel: 'org/two',
        conflict: true,
        perTarget: [
          { target: '~/.claude/skills', state: 'other-registry' },
          { target: '~/.agents/skills', state: 'other-registry' },
        ],
      }),
    ]
    render(<App api={fakeApi(syncStatus(), skills)} />)
    await screen.findAllByText('Duplicate')
    const rows = within(screen.getByRole('region', { name: 'Catalogue' })).getAllByRole('option')
    const rowFor = (description: string): HTMLElement =>
      rows.find((row) => within(row).queryByText(description) !== null)!
    const installed = rowFor('from one')
    const other = rowFor('from two')

    expect(within(installed).queryByTitle('Skill Conflict')).not.toBeInTheDocument()
    expect(within(installed).queryByText('✓ installed')).not.toBeInTheDocument()
    expect(within(installed).getByText('org/two')).toBeVisible()
    expect(within(other).getByTitle('Skill Conflict')).toBeInTheDocument()
    expect(within(other).getByText('✓ installed')).toBeInTheDocument()
    expect(within(other).queryByText('Other registry')).not.toBeInTheDocument()
  })

  it('leaves a disabled registry out of the registries a conflict names', async () => {
    const skills = [
      skill({
        registryId: 'r1',
        id: 'r1/dup',
        folderName: 'dup',
        name: 'Duplicate',
        description: 'from one',
        registryLabel: 'org/one',
        conflict: true,
      }),
      skill({
        registryId: 'r2',
        id: 'r2/dup',
        folderName: 'dup',
        name: 'Duplicate',
        description: 'from two',
        registryLabel: 'org/two',
        conflict: true,
      }),
    ]
    render(
      <App
        api={fakeApi(syncStatus(), skills, {
          listRegistries: vi
            .fn()
            .mockResolvedValue([
              registryRecord({ id: 'r1' }),
              registryRecord({ id: 'r2', enabled: false }),
            ]),
        })}
      />
    )
    await screen.findAllByText('Duplicate')

    expect(screen.queryByText('org/two')).not.toBeInTheDocument()
  })

  it('gates install of a stale skill behind acknowledgement', async () => {
    const skills = [
      skill({
        id: 'r1/alpha',
        folderName: 'alpha',
        name: 'Alpha',
        description: 'Stale snapshot',
        stale: true,
        latestVersion: 'abc1234',
        updatedAt: '2026-07-10T00:00:00Z',
        perTarget: [
          { target: '~/.claude/skills', state: 'not-installed' },
          { target: '~/.agents/skills', state: 'not-installed' },
        ],
      }),
    ]
    const api = fakeApi(
      syncStatus({ lastSyncedAt: new Date().toISOString(), registries: [reg({ stale: true })] }),
      skills,
      { detectTargets: vi.fn().mockResolvedValue(detection(BOTH_TARGETS)) }
    )
    render(<App api={api} />)
    await screen.findByText('Alpha')
    fireEvent.click(screen.getByText('Alpha'))

    expect(await screen.findByText(/Stale snapshot after a failed sync/)).toBeInTheDocument()
    const install = await screen.findByRole('button', { name: 'Install to all' })
    expect(install).toBeDisabled()

    await act(async () => {
      fireEvent.click(screen.getByLabelText(/Acknowledge/i))
    })
    const enabledInstall = screen.getByRole('button', { name: 'Install to all' })
    expect(enabledInstall).toBeEnabled()
    await act(async () => {
      enabledInstall.click()
    })
    expect(api.install).toHaveBeenCalledWith({
      registryId: REG,
      folderName: 'alpha',
      targets: ['~/.claude/skills', '~/.agents/skills'],
      mirrorRevision: 'deadbeef',
      acknowledgeStale: true,
    })
  })

  it('explains an installation collision and how to resolve it', async () => {
    const skills = [
      skill({
        id: 'r1/alpha',
        folderName: 'alpha',
        name: 'Alpha',
        description: 'Collides',
        latestVersion: 'abc1234',
        perTarget: [{ target: '~/.agents/skills', state: 'not-installed' }],
      }),
    ]
    const install = vi
      .fn()
      .mockRejectedValue(
        new InstallationCollisionError(
          '"alpha" is already installed for cursor from another registry. Uninstall it first.',
          'managed',
          'alpha',
          '~/.agents/skills'
        )
      )
    const api = fakeApi(
      syncStatus({ lastSyncedAt: new Date().toISOString(), registries: [reg()] }),
      skills,
      {
        install,
        detectTargets: vi.fn().mockResolvedValue(detection([CURSOR_SHARED_TARGET])),
      }
    )
    render(<App api={api} />)
    await screen.findByText('Alpha')
    fireEvent.click(screen.getByText('Alpha'))
    await act(async () => {
      ;(await screen.findByRole('button', { name: 'Install to all' })).click()
    })
    expect(await screen.findByRole('alert')).toHaveTextContent(/Uninstall it first/i)
  })

  it('offers uninstall but not install or update for an orphaned installation', async () => {
    const skills = [
      skill({
        registryId: 'gone',
        id: 'gone/alpha',
        folderName: 'alpha',
        name: 'Alpha',
        description: 'Orphaned',
        registryLabel: 'gone/repo',
        orphaned: true,
        perTarget: [
          { target: '~/.claude/skills', state: 'installed', installedVersion: 'abc1234' },
        ],
      }),
    ]
    const api = fakeApi(syncStatus(), skills, {
      listRegistries: vi.fn().mockResolvedValue([]),
      detectTargets: vi.fn().mockResolvedValue(detection([CLAUDE_CODE_TARGET])),
    })
    render(<App api={api} />)
    await screen.findByText('Alpha')
    fireEvent.click(screen.getByText('Alpha'))

    expect(screen.queryByRole('button', { name: 'Install to all' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Update' })).not.toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Remove' })).toBeInTheDocument()
  })

  it('treats a disabled registry’s installed skill as installed-only', async () => {
    const skills = [
      skill({
        registryId: 'default',
        id: 'default/alpha',
        folderName: 'alpha',
        name: 'Alpha',
        description: 'From disabled source',
        perTarget: [
          { target: '~/.claude/skills', state: 'installed', installedVersion: 'abc1234' },
        ],
      }),
    ]
    const api = fakeApi(syncStatus(), skills, {
      listRegistries: vi
        .fn()
        .mockResolvedValue([registryRecord({ id: 'default', enabled: false })]),
      detectTargets: vi.fn().mockResolvedValue(detection([CLAUDE_CODE_TARGET])),
    })
    render(<App api={api} />)
    await screen.findByText('Alpha')
    fireEvent.click(screen.getByText('Alpha'))

    expect(screen.queryByRole('button', { name: 'Install to all' })).not.toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Remove' })).toBeInTheDocument()
  })
})

function installResult(overrides: Partial<InstallResult> = {}): InstallResult {
  return {
    registryId: REG,
    folderName: 'alpha',
    skillId: `${REG}/alpha`,
    mirrorRevision: 'deadbeef',
    contentHash: 'hash',
    provenanceSha: 'deadbeef',
    cliVersion: '1.5.15',
    perTarget: [{ target: '~/.claude/skills', outcome: 'installed', method: 'symlink', paths: [] }],
    installedAt: new Date().toISOString(),
    ...overrides,
  }
}

/** A promise plus its resolvers, for driving a mocked `repair` call by hand. */
function deferred<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason: unknown) => void
} {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('Update all', () => {
  it('is absent when nothing is behind', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'Up to date',
        perTarget: [
          { target: '~/.claude/skills', state: 'installed', installedVersion: 'abc1234' },
        ],
      }),
    ]
    render(<App api={fakeApi(syncStatus({ registries: [reg()] }), skills)} />)
    await screen.findByText('Alpha')
    expect(screen.queryByRole('region', { name: 'Update all' })).not.toBeInTheDocument()
  })

  it('renders grammatical singular copy when exactly one Skill is behind', async () => {
    const skills = [
      skill({
        id: 'alpha',
        registryId: REG,
        name: 'Alpha',
        description: 'Behind',
        perTarget: [
          { target: '~/.claude/skills', state: 'update-available', installedVersion: 'a1' },
        ],
      }),
    ]
    render(<App api={fakeApi(syncStatus({ registries: [reg()] }), skills)} />)
    await screen.findByText('Alpha')
    expect(screen.getByText('1 skill has an update')).toBeInTheDocument()
  })

  it('shows the count and an enabled action when Skills are behind, unaffected by search, registry filter, or view', async () => {
    const secondRegistry: RegistryRecord = {
      source: 'git',
      automaticName: '',
      id: 'reg-2',
      url: 'https://github.com/example-org/skills',
      branch: 'main',
      enabled: true,
      autoUpdate: false,
      githubOwner: 'example-org',
      githubRepo: 'skills',
      colour: null,
      name: null,
      syncStatus: { registryId: 'reg-2', phase: 'synced', lastSyncedAt: null },
    }
    const skills = [
      skill({
        id: 'alpha',
        registryId: REG,
        name: 'Alpha',
        description: 'Behind',
        perTarget: [
          { target: '~/.claude/skills', state: 'update-available', installedVersion: 'a1' },
        ],
      }),
      skill({
        id: 'beta',
        registryId: 'reg-2',
        registryLabel: 'example-org/skills',
        name: 'Beta',
        description: 'Current',
        perTarget: [{ target: '~/.claude/skills', state: 'installed', installedVersion: 'b1' }],
      }),
    ]
    render(
      <App
        api={fakeApi(syncStatus({ registries: [reg()] }), skills, {
          listRegistries: vi.fn().mockResolvedValue([DEFAULT_REGISTRY_RECORD, secondRegistry]),
        })}
      />
    )
    await screen.findByText('Alpha')

    expect(screen.getByRole('button', { name: 'Update all (1)' })).toBeEnabled()

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search skills' }), {
      target: { value: 'Beta' },
    })
    expect(screen.queryByText('Alpha')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Update all (1)' })).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search skills' }), {
      target: { value: '' },
    })

    fireEvent.click(registryButton('example-org/skills'))
    expect(screen.queryByText('Alpha')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Update all (1)' })).toBeInTheDocument()
    fireEvent.click(registryButton('example-org/skills'))

    fireEvent.click(viewButton('Installed'))
    expect(screen.getByRole('button', { name: 'Update all (1)' })).toBeInTheDocument()
  })

  it('refreshes and re-derives the work set before dispatching, runs sequentially against only the behind targets, suppresses catalogue reloads mid-run, disables per-Skill controls, and reports a partial-failure summary that leaves the failed Skill update-available', async () => {
    const alpha = skill({
      id: 'alpha',
      registryId: REG,
      name: 'Alpha',
      description: 'Behind on claude-code only',
      perTarget: [
        { target: '~/.claude/skills', state: 'update-available', installedVersion: 'a1' },
        { target: '~/.agents/skills', state: 'installed', installedVersion: 'a1' },
      ],
    })
    const gamma = skill({
      id: 'gamma',
      registryId: REG,
      name: 'Gamma',
      description: 'Behind on cursor',
      perTarget: [
        { target: '~/.agents/skills', state: 'update-available', installedVersion: 'g1' },
      ],
    })
    const alphaUpdated = skill({
      id: 'alpha',
      registryId: REG,
      name: 'Alpha',
      description: 'Behind on claude-code only',
      perTarget: [
        { target: '~/.claude/skills', state: 'installed', installedVersion: 'a2' },
        { target: '~/.agents/skills', state: 'installed', installedVersion: 'a1' },
      ],
    })

    let catalogueCalls = 0
    const getCatalogue = vi.fn(() => {
      catalogueCalls += 1
      const skills = catalogueCalls <= 2 ? [alpha, gamma] : [alphaUpdated, gamma]
      return Promise.resolve({ skills, syncStatus: syncStatus({ registries: [reg()] }) })
    })

    let pushCatalogueUpdated: (() => void) | undefined
    const refresh = deferred<SyncAllResult>()
    const first = deferred<InstallResult>()
    const second = deferred<InstallResult>()
    const repair = vi
      .fn()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise)

    const api = fakeApi(syncStatus({ registries: [reg()] }), [], {
      getCatalogue,
      repair,
      refresh: vi.fn().mockReturnValue(refresh.promise),
      detectTargets: vi.fn().mockResolvedValue(detection(BOTH_TARGETS)),
      onCatalogueUpdated: vi.fn((cb: () => void) => {
        pushCatalogueUpdated = cb
        return () => {}
      }),
    })

    render(<App api={api} />)
    await screen.findByText('Alpha')
    expect(catalogueCalls).toBe(1)

    fireEvent.click(screen.getByText('Alpha'))
    const alphaUpdateBtn = await screen.findByRole('button', { name: 'Update' })
    expect(alphaUpdateBtn).toBeEnabled()

    fireEvent.click(screen.getByRole('button', { name: 'Update all (2)' }))

    expect(await screen.findByText('Checking for updates…')).toBeInTheDocument()
    expect(repair).not.toHaveBeenCalled()
    expect(catalogueCalls).toBe(1)
    expect(screen.getByRole('button', { name: 'Update' })).toBeDisabled()

    await act(async () => {
      refresh.resolve({ registries: [reg()] })
      await refresh.promise
    })

    expect(await screen.findByText('Updating Alpha — 1 of 2')).toBeInTheDocument()
    expect(repair).toHaveBeenNthCalledWith(1, {
      registryId: REG,
      folderName: 'alpha',
      targets: ['~/.claude/skills'],
      mirrorRevision: 'deadbeef',
    })
    expect(catalogueCalls).toBe(2)

    act(() => pushCatalogueUpdated?.())
    expect(catalogueCalls).toBe(2)

    await act(async () => {
      first.resolve(installResult({ folderName: 'alpha' }))
      await first.promise
    })

    expect(await screen.findByText('Updating Gamma — 2 of 2')).toBeInTheDocument()
    expect(repair).toHaveBeenNthCalledWith(2, {
      registryId: REG,
      folderName: 'gamma',
      targets: ['~/.agents/skills'],
      mirrorRevision: 'deadbeef',
    })

    act(() => pushCatalogueUpdated?.())
    expect(catalogueCalls).toBe(2)

    await act(async () => {
      second.reject(new Error('collision: external skill occupies this folder'))
      try {
        await second.promise
      } catch {}
    })

    expect(await screen.findByText('1 updated · 1 failed')).toBeInTheDocument()
    expect(
      screen.getByText('Gamma: collision: external skill occupies this folder')
    ).toBeInTheDocument()

    expect(catalogueCalls).toBe(3)

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.getByRole('button', { name: 'Update all (1)' })).toBeInTheDocument()
  })

  it('includes a Skill that only became behind during the refresh, and excludes one that stopped being behind, even though the button showed a different count at click time', async () => {
    const alpha = skill({
      id: 'alpha',
      registryId: REG,
      name: 'Alpha',
      description: 'Behind at click time',
      perTarget: [
        { target: '~/.claude/skills', state: 'update-available', installedVersion: 'a1' },
      ],
    })
    const alphaResolved = skill({
      id: 'alpha',
      registryId: REG,
      name: 'Alpha',
      description: 'Behind at click time',
      perTarget: [{ target: '~/.claude/skills', state: 'installed', installedVersion: 'a2' }],
    })
    const beta = skill({
      id: 'beta',
      registryId: REG,
      name: 'Beta',
      description: 'Newly behind after refresh',
      perTarget: [{ target: '~/.claude/skills', state: 'installed', installedVersion: 'b1' }],
    })
    const betaBehind = skill({
      id: 'beta',
      registryId: REG,
      name: 'Beta',
      description: 'Newly behind after refresh',
      perTarget: [
        { target: '~/.claude/skills', state: 'update-available', installedVersion: 'b1' },
      ],
    })

    let catalogueCalls = 0
    const getCatalogue = vi.fn(() => {
      catalogueCalls += 1
      const skills = catalogueCalls === 1 ? [alpha, beta] : [alphaResolved, betaBehind]
      return Promise.resolve({ skills, syncStatus: syncStatus({ registries: [reg()] }) })
    })
    const repair = vi.fn().mockResolvedValue(installResult({ folderName: 'beta' }))
    const api = fakeApi(syncStatus({ registries: [reg()] }), [], {
      getCatalogue,
      repair,
      detectTargets: vi.fn().mockResolvedValue(detection(BOTH_TARGETS)),
    })

    render(<App api={api} />)
    await screen.findByText('Alpha')
    expect(screen.getByRole('button', { name: 'Update all (1)' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Update all (1)' }))

    expect(await screen.findByText('1 updated')).toBeInTheDocument()
    expect(repair).toHaveBeenCalledTimes(1)
    expect(repair).toHaveBeenCalledWith({
      registryId: REG,
      folderName: 'beta',
      targets: ['~/.claude/skills'],
      mirrorRevision: 'deadbeef',
    })
  })

  it('recovers to an offer-to-run state, surfacing the error, when the refresh call itself rejects', async () => {
    const alpha = skill({
      id: 'alpha',
      registryId: REG,
      name: 'Alpha',
      description: 'Behind',
      perTarget: [
        { target: '~/.claude/skills', state: 'update-available', installedVersion: 'a1' },
      ],
    })

    const refresh = deferred<SyncAllResult>()
    const repair = vi.fn()
    const api = fakeApi(syncStatus({ registries: [reg()] }), [alpha], {
      repair,
      refresh: vi.fn().mockReturnValue(refresh.promise),
      detectTargets: vi.fn().mockResolvedValue(detection(BOTH_TARGETS)),
    })

    render(<App api={api} />)
    await screen.findByText('Alpha')

    fireEvent.click(screen.getByRole('button', { name: 'Update all (1)' }))
    expect(await screen.findByText('Checking for updates…')).toBeInTheDocument()

    await act(async () => {
      refresh.reject(new Error('network down'))
      try {
        await refresh.promise
      } catch {}
    })

    expect(screen.getByRole('alert')).toHaveTextContent('network down')
    expect(screen.queryByText('Checking for updates…')).not.toBeInTheDocument()
    expect(repair).not.toHaveBeenCalled()
    expect(await screen.findByRole('button', { name: 'Update all (1)' })).toBeEnabled()
  })

  it('offers Cancel only while a run is in flight, and cancelling during the refresh phase dispatches nothing', async () => {
    const alpha = skill({
      id: 'alpha',
      registryId: REG,
      name: 'Alpha',
      description: 'Behind',
      perTarget: [
        { target: '~/.claude/skills', state: 'update-available', installedVersion: 'a1' },
      ],
    })

    const refresh = deferred<SyncAllResult>()
    const repair = vi.fn()
    const api = fakeApi(syncStatus({ registries: [reg()] }), [alpha], {
      repair,
      refresh: vi.fn().mockReturnValue(refresh.promise),
      detectTargets: vi.fn().mockResolvedValue(detection(BOTH_TARGETS)),
    })

    render(<App api={api} />)
    await screen.findByText('Alpha')

    expect(screen.queryByRole('button', { name: 'Cancel run' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Update all (1)' }))
    expect(await screen.findByText('Checking for updates…')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel run' }))

    await act(async () => {
      refresh.resolve({ registries: [reg()] })
      await refresh.promise
    })

    expect(await screen.findByText('Run cancelled')).toBeInTheDocument()
    expect(screen.getByText('0 updated')).toBeInTheDocument()
    expect(repair).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Cancel run' })).not.toBeInTheDocument()
  })

  it('cancelling during an item lets it finish, dispatches nothing further, and leaves the undispatched Skill behind for the next run', async () => {
    const alpha = skill({
      id: 'alpha',
      registryId: REG,
      name: 'Alpha',
      description: 'Behind',
      perTarget: [
        { target: '~/.claude/skills', state: 'update-available', installedVersion: 'a1' },
      ],
    })
    const gamma = skill({
      id: 'gamma',
      registryId: REG,
      name: 'Gamma',
      description: 'Also behind',
      perTarget: [
        { target: '~/.claude/skills', state: 'update-available', installedVersion: 'g1' },
      ],
    })
    const alphaUpdated = skill({
      id: 'alpha',
      registryId: REG,
      name: 'Alpha',
      description: 'Behind',
      perTarget: [{ target: '~/.claude/skills', state: 'installed', installedVersion: 'a2' }],
    })

    let catalogueCalls = 0
    const getCatalogue = vi.fn(() => {
      catalogueCalls += 1
      const skills = catalogueCalls <= 2 ? [alpha, gamma] : [alphaUpdated, gamma]
      return Promise.resolve({ skills, syncStatus: syncStatus({ registries: [reg()] }) })
    })

    const first = deferred<InstallResult>()
    const repair = vi.fn().mockImplementationOnce(() => first.promise)
    const api = fakeApi(syncStatus({ registries: [reg()] }), [], {
      getCatalogue,
      repair,
      detectTargets: vi.fn().mockResolvedValue(detection(BOTH_TARGETS)),
    })

    render(<App api={api} />)
    await screen.findByText('Alpha')

    fireEvent.click(screen.getByRole('button', { name: 'Update all (2)' }))
    expect(await screen.findByText('Updating Alpha — 1 of 2')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel run' }))

    await act(async () => {
      first.resolve(installResult({ folderName: 'alpha' }))
      await first.promise
    })

    expect(await screen.findByText('Run cancelled')).toBeInTheDocument()
    expect(screen.getByText('1 updated')).toBeInTheDocument()
    expect(repair).toHaveBeenCalledTimes(1)
    expect(repair).toHaveBeenCalledWith({
      registryId: REG,
      folderName: 'alpha',
      targets: ['~/.claude/skills'],
      mirrorRevision: 'deadbeef',
    })

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.getByRole('button', { name: 'Update all (1)' })).toBeInTheDocument()
  })

  it('holds back stale-Registry Skills by default: discloses the Registry, dispatches none of them, and reports them held back in the summary', async () => {
    const lastSynced = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString()
    const alpha = skill({
      id: 'alpha',
      registryId: REG,
      name: 'Alpha',
      description: 'Behind, healthy registry',
      perTarget: [
        { target: '~/.claude/skills', state: 'update-available', installedVersion: 'a1' },
      ],
    })
    const gamma = skill({
      id: 'gamma',
      registryId: 'reg-stale',
      registryLabel: 'example-org/skills',
      name: 'Gamma',
      description: 'Behind, stale registry',
      stale: true,
      perTarget: [
        { target: '~/.claude/skills', state: 'update-available', installedVersion: 'g1' },
      ],
    })
    const alphaUpdated = skill({
      id: 'alpha',
      registryId: REG,
      name: 'Alpha',
      description: 'Behind, healthy registry',
      perTarget: [{ target: '~/.claude/skills', state: 'installed', installedVersion: 'a2' }],
    })

    const staleReg: RegistrySyncStatus = {
      registryId: 'reg-stale',
      phase: 'failed',
      stale: true,
      lastSyncedAt: lastSynced,
      revision: 'cafebabe',
      reason: 'offline',
    }
    const status = syncStatus({ registries: [reg(), staleReg] })

    let catalogueCalls = 0
    const getCatalogue = vi.fn(() => {
      catalogueCalls += 1
      const skills = catalogueCalls <= 2 ? [alpha, gamma] : [alphaUpdated, gamma]
      return Promise.resolve({ skills, syncStatus: status })
    })
    const repair = vi.fn((req: InstallRequest) =>
      Promise.resolve(installResult({ registryId: req.registryId, folderName: req.folderName }))
    )
    const api = fakeApi(status, [], {
      getCatalogue,
      repair,
      detectTargets: vi.fn().mockResolvedValue(detection(BOTH_TARGETS)),
    })

    render(<App api={api} />)
    await screen.findByText('Alpha')

    const region = screen.getByRole('region', { name: 'Update all' })
    expect(within(region).getByRole('button', { name: 'Update all (2)' })).toBeInTheDocument()
    expect(
      within(region).getByText(/example-org\/skills — last synced 3h ago — 1 skill held back/)
    ).toBeInTheDocument()
    const ack = within(region).getByRole('checkbox', {
      name: 'Include held-back skills from stale registries',
    })
    expect(ack).not.toBeChecked()

    fireEvent.click(screen.getByRole('button', { name: 'Update all (2)' }))

    expect(await screen.findByText('1 updated · 1 held back')).toBeInTheDocument()
    expect(repair).toHaveBeenCalledTimes(1)
    expect(repair).toHaveBeenCalledWith({
      registryId: REG,
      folderName: 'alpha',
      targets: ['~/.claude/skills'],
      mirrorRevision: 'deadbeef',
    })
    expect(screen.getByText(/Gamma: held back — stale Registry snapshot/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.getByRole('button', { name: 'Update all (1)' })).toBeInTheDocument()
    expect(
      screen.getByRole('checkbox', { name: 'Include held-back skills from stale registries' })
    ).not.toBeChecked()
  })

  it('never updates a flagged skill, even from a stale registry with the acknowledgement on', async () => {
    const behind: SkillSummary['perTarget'] = [
      { target: '~/.claude/skills', state: 'update-available', installedVersion: 'a1' },
    ]
    const flaggedScan: SkillScan = { state: 'done', findings: [finding()], unscannedFiles: [] }
    const stale = {
      registryId: 'reg-stale',
      registryLabel: 'example-org/skills',
      stale: true,
      perTarget: behind,
    }
    const skills = [
      skill({ id: 'alpha', name: 'Alpha', description: 'a', perTarget: behind, scan: flaggedScan }),
      skill({ id: 'beta', name: 'Beta', description: 'b', ...stale }),
      skill({ id: 'gamma', name: 'Gamma', description: 'c', ...stale, scan: flaggedScan }),
    ]
    const staleReg = reg({ registryId: 'reg-stale', phase: 'failed', stale: true })
    const repair = vi.fn().mockResolvedValue(installResult())
    render(<App api={fakeApi(syncStatus({ registries: [reg(), staleReg] }), skills, { repair })} />)
    await screen.findByText('Alpha')
    const region = screen.getByRole('region', { name: 'Update all' })
    expect(region).toHaveTextContent('3 skills have updates · 2 need review')
    expect(region).toHaveTextContent('1 skill held back')
    fireEvent.click(within(region).getByRole('checkbox'))
    fireEvent.click(within(region).getByRole('button', { name: 'Update all (1)' }))

    expect(await screen.findByText('1 updated · 2 held back')).toBeInTheDocument()
    expect(repair.mock.calls.map(([req]) => req.folderName)).toEqual(['beta'])
    expect(
      within(region)
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    ).toEqual(['Alpha: held back, needs review', 'Gamma: held back, needs review'])
  })

  it('says that skills need review when those are the only updates', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'a',
        perTarget: [{ target: '~/.claude/skills', state: 'update-available' }],
        scan: { state: 'done', findings: [finding()], unscannedFiles: [] },
      }),
    ]
    render(<App api={fakeApi(syncStatus({ registries: [reg()] }), skills)} />)
    await screen.findByText('Alpha')
    const region = screen.getByRole('region', { name: 'Update all' })
    expect(region).toHaveTextContent('1 skill has an update · 1 needs review')
    expect(within(region).getByRole('button', { name: 'Update all (0)' })).toBeDisabled()
  })

  it('does not carry the acknowledgement invisibly into a retry after the run fails outright', async () => {
    const gamma = skill({
      id: 'gamma',
      registryId: 'reg-stale',
      registryLabel: 'example-org/skills',
      name: 'Gamma',
      description: 'Behind, stale registry',
      stale: true,
      perTarget: [
        { target: '~/.claude/skills', state: 'update-available', installedVersion: 'g1' },
      ],
    })
    const staleReg: RegistrySyncStatus = {
      registryId: 'reg-stale',
      phase: 'failed',
      stale: true,
      lastSyncedAt: new Date().toISOString(),
      revision: 'cafebabe',
      reason: 'offline',
    }
    const status = syncStatus({ registries: [staleReg] })
    const getCatalogue = vi.fn(() => Promise.resolve({ skills: [gamma], syncStatus: status }))
    const repair = vi.fn()
    const refresh = vi
      .fn()
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValue({ registries: [staleReg] })
    const api = fakeApi(status, [], {
      getCatalogue,
      repair,
      refresh,
      detectTargets: vi.fn().mockResolvedValue(detection(BOTH_TARGETS)),
    })

    render(<App api={api} />)
    await screen.findByText('Gamma')

    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Include held-back skills from stale registries' })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Update all (1)' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('network down')
    expect(
      screen.queryByRole('checkbox', { name: 'Include held-back skills from stale registries' })
    ).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Update all (1)' }))
    expect(await screen.findByText('0 updated · 1 held back')).toBeInTheDocument()
    expect(repair).not.toHaveBeenCalled()
  })

  it('with the run-level acknowledgement on, dispatches held-back Skills carrying the stale flag — and healthy items never carry it', async () => {
    const alpha = skill({
      id: 'alpha',
      registryId: REG,
      name: 'Alpha',
      description: 'Behind, healthy registry',
      perTarget: [
        { target: '~/.claude/skills', state: 'update-available', installedVersion: 'a1' },
      ],
    })
    const gamma = skill({
      id: 'gamma',
      registryId: 'reg-stale',
      registryLabel: 'example-org/skills',
      name: 'Gamma',
      description: 'Behind, stale registry',
      stale: true,
      perTarget: [
        { target: '~/.claude/skills', state: 'update-available', installedVersion: 'g1' },
      ],
    })

    const staleReg: RegistrySyncStatus = {
      registryId: 'reg-stale',
      phase: 'failed',
      stale: true,
      lastSyncedAt: new Date().toISOString(),
      revision: 'cafebabe',
      reason: 'offline',
    }
    const status = syncStatus({ registries: [reg(), staleReg] })
    const getCatalogue = vi.fn(() =>
      Promise.resolve({ skills: [alpha, gamma], syncStatus: status })
    )
    const repair = vi.fn((req: InstallRequest) =>
      Promise.resolve(installResult({ registryId: req.registryId, folderName: req.folderName }))
    )
    const api = fakeApi(status, [], {
      getCatalogue,
      repair,
      detectTargets: vi.fn().mockResolvedValue(detection(BOTH_TARGETS)),
    })

    render(<App api={api} />)
    await screen.findByText('Alpha')

    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Include held-back skills from stale registries' })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Update all (2)' }))

    expect(await screen.findByText('2 updated')).toBeInTheDocument()
    expect(repair).toHaveBeenCalledTimes(2)
    expect(repair).toHaveBeenNthCalledWith(1, {
      registryId: REG,
      folderName: 'alpha',
      targets: ['~/.claude/skills'],
      mirrorRevision: 'deadbeef',
    })
    expect(repair).toHaveBeenNthCalledWith(2, {
      registryId: 'reg-stale',
      folderName: 'gamma',
      targets: ['~/.claude/skills'],
      mirrorRevision: 'cafebabe',
      acknowledgeStale: true,
    })
  })
})

describe('Skill files section', () => {
  const FILES = [
    { path: 'SKILL.md', sizeBytes: 512, viewable: true },
    { path: 'scripts/run.sh', sizeBytes: 64, viewable: true },
    { path: 'logo.png', sizeBytes: 2048, viewable: false },
  ]

  function filesApi(
    skills: SkillSummary[],
    listSkillFiles: RendererApi['listSkillFiles']
  ): RendererApi {
    return fakeApi(syncStatus(), skills, { listSkillFiles })
  }

  it('shows every listed file as a relative path with its size in the detail pane', async () => {
    const skills = [skill({ id: 'alpha', name: 'Alpha', description: 'First skill' })]
    const api = filesApi(skills, vi.fn().mockResolvedValue({ files: FILES }))
    render(<App api={api} />)

    fireEvent.click(await screen.findByText('Alpha'))
    const section = screen.getByRole('region', { name: 'Files' })
    expect(await within(section).findByText('SKILL.md')).toBeInTheDocument()
    expect(within(section).getByText('512 B')).toBeInTheDocument()
    expect(within(section).getByText('scripts/run.sh')).toBeInTheDocument()
    expect(within(section).getByText('64 B')).toBeInTheDocument()
    expect(within(section).getByText('logo.png')).toBeInTheDocument()
    expect(within(section).getByText('2.0 KB')).toBeInTheDocument()
    expect(api.listSkillFiles).toHaveBeenCalledWith({ registryId: REG, folderName: 'alpha' })
  })

  it('renders nested paths with visible directory indentation', async () => {
    const skills = [skill({ id: 'alpha', name: 'Alpha', description: 'First skill' })]
    const api = filesApi(skills, vi.fn().mockResolvedValue({ files: FILES }))
    render(<App api={api} />)

    fireEvent.click(await screen.findByText('Alpha'))
    const nested = await screen.findByText('scripts/run.sh')
    expect(nested.closest('li')?.style.paddingLeft).toBe('1.25rem')
    expect(screen.getByText('SKILL.md').closest('li')?.style.paddingLeft).toBe('0rem')
  })

  it('marks binary files as not viewable', async () => {
    const skills = [skill({ id: 'alpha', name: 'Alpha', description: 'First skill' })]
    const api = filesApi(skills, vi.fn().mockResolvedValue({ files: FILES }))
    render(<App api={api} />)

    fireEvent.click(await screen.findByText('Alpha'))
    const binary = await screen.findByText('logo.png')
    const row = binary.closest('li')!
    expect(within(row).getByText('not viewable')).toBeInTheDocument()
    expect(
      within(screen.getByText('SKILL.md').closest('li')!).queryByText('not viewable')
    ).toBeNull()
  })

  it('shows an explicit "Files unavailable" state for a missing listing', async () => {
    const skills = [skill({ id: 'ghost', name: 'Ghost', description: 'Gone skill' })]
    const api = filesApi(skills, vi.fn().mockResolvedValue({ files: [], unavailable: 'missing' }))
    render(<App api={api} />)

    fireEvent.click(await screen.findByText('Ghost'))
    const section = screen.getByRole('region', { name: 'Files' })
    expect(await within(section).findByText('Files unavailable')).toBeInTheDocument()
    expect(within(section).queryByRole('list')).toBeNull()
  })

  it('shows the current-mirror notice alongside the list for a stale entry', async () => {
    const skills = [skill({ id: 'alpha', name: 'Alpha', description: 'First skill', stale: true })]
    const api = filesApi(skills, vi.fn().mockResolvedValue({ files: FILES }))
    render(<App api={api} />)

    fireEvent.click(await screen.findByText('Alpha'))
    const section = screen.getByRole('region', { name: 'Files' })
    expect(await within(section).findByText('SKILL.md')).toBeInTheDocument()
    expect(
      within(section).getByText(
        'Files reflect the current mirror and may be newer than the catalogue entry.'
      )
    ).toBeInTheDocument()
  })

  it('shows the current-mirror notice for an installed-only entry', async () => {
    const skills = [
      skill({ id: 'alpha', name: 'Alpha', description: 'First skill', orphaned: true }),
    ]
    const api = filesApi(skills, vi.fn().mockResolvedValue({ files: FILES }))
    render(<App api={api} />)

    fireEvent.click(await screen.findByText('Alpha'))
    const section = screen.getByRole('region', { name: 'Files' })
    expect(await within(section).findByText('SKILL.md')).toBeInTheDocument()
    expect(
      within(section).getByText(
        'Files reflect the current mirror and may be newer than the catalogue entry.'
      )
    ).toBeInTheDocument()
  })

  it('clears and reloads the file list when the selected skill changes', async () => {
    const skills = [
      skill({ id: 'alpha', name: 'Alpha', description: 'First skill' }),
      skill({ id: 'beta', name: 'Beta', description: 'Second skill' }),
    ]
    const listSkillFiles = vi
      .fn()
      .mockResolvedValueOnce({ files: FILES })
      .mockResolvedValueOnce({
        files: [{ path: 'OTHER.md', sizeBytes: 10, viewable: true }],
      })
    const api = filesApi(skills, listSkillFiles)
    render(<App api={api} />)

    fireEvent.click(await screen.findByText('Alpha'))
    expect(await screen.findByText('SKILL.md')).toBeInTheDocument()

    fireEvent.click(screen.getByText('Beta'))
    expect(await screen.findByText('OTHER.md')).toBeInTheDocument()
    expect(screen.queryByText('SKILL.md')).toBeNull()
    expect(listSkillFiles).toHaveBeenNthCalledWith(1, { registryId: REG, folderName: 'alpha' })
    expect(listSkillFiles).toHaveBeenNthCalledWith(2, { registryId: REG, folderName: 'beta' })
  })
})

describe('Skill file viewer', () => {
  const FILES = [
    { path: 'SKILL.md', sizeBytes: 512, viewable: true },
    { path: 'scripts/run.sh', sizeBytes: 64, viewable: true },
    { path: 'logo.png', sizeBytes: 2048, viewable: false },
  ]

  function viewerApi(readSkillFile: RendererApi['readSkillFile'], files = FILES): RendererApi {
    return fakeApi(
      syncStatus(),
      [skill({ id: 'alpha', name: 'Alpha', description: 'First skill' })],
      { listSkillFiles: vi.fn().mockResolvedValue({ files }), readSkillFile }
    )
  }

  async function openFile(path: string): Promise<void> {
    fireEvent.click(await screen.findByText('Alpha'))
    fireEvent.click(await screen.findByText(path))
  }

  it('clicking a file swaps the section into a viewer showing the file name and size', async () => {
    const readSkillFile = vi.fn().mockResolvedValue({
      path: 'SKILL.md',
      sizeBytes: 512,
      kind: 'text',
      content: '# Hello\n',
    })
    render(<App api={viewerApi(readSkillFile)} />)

    await openFile('SKILL.md')
    const section = screen.getByRole('region', { name: 'Files' })
    expect(await within(section).findByRole('heading', { name: 'Hello' })).toBeInTheDocument()
    expect(within(section).getByText('SKILL.md')).toBeInTheDocument()
    expect(within(section).getByText('512 B')).toBeInTheDocument()
    expect(within(section).queryByRole('list')).toBeNull()
    expect(readSkillFile).toHaveBeenCalledWith({
      registryId: REG,
      folderName: 'alpha',
      path: 'SKILL.md',
    })
  })

  it('renders markdown as sanitised HTML by default; a script in source never appears', async () => {
    const readSkillFile = vi.fn().mockResolvedValue({
      path: 'SKILL.md',
      sizeBytes: 512,
      kind: 'text',
      content: '# Title\n\nSome **bold** text.\n\n<script>alert(1)</script>\n',
    })
    const { container } = render(<App api={viewerApi(readSkillFile)} />)

    await openFile('SKILL.md')
    expect(await screen.findByRole('heading', { name: 'Title' })).toBeInTheDocument()
    expect(screen.getByText('bold').tagName).toBe('STRONG')
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('.skill-file-markdown')?.innerHTML).not.toContain('<script>')
  })

  function markdownApi(content: string): RendererApi {
    return viewerApi(
      vi.fn().mockResolvedValue({ path: 'SKILL.md', sizeBytes: 512, kind: 'text', content })
    )
  }

  it('leaves frontmatter out of the rendered document', async () => {
    const { container } = render(
      <App api={markdownApi('---\nname: alpha\ndescription: First skill\n---\n\n# Title\n')} />
    )

    await openFile('SKILL.md')
    expect(await screen.findByRole('heading', { name: 'Title' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Document' })).toHaveAttribute('aria-selected', 'true')
    const rendered = container.querySelector('.skill-file-markdown')
    expect(rendered?.textContent).not.toContain('name: alpha')
    expect(rendered?.querySelector('hr')).toBeNull()
  })

  it('shows frontmatter as name and value pairs on the Metadata tab', async () => {
    render(
      <App
        api={markdownApi(
          '---\nname: alpha\ndescription: First skill\ntags: [a, b]\n---\n# Title\n'
        )}
      />
    )

    await openFile('SKILL.md')
    fireEvent.click(await screen.findByRole('tab', { name: 'Metadata' }))
    const panel = screen.getByRole('tabpanel', { name: 'Metadata' })
    const terms = within(panel)
      .getAllByRole('term')
      .map((term) => term.textContent)
    const values = within(panel)
      .getAllByRole('definition')
      .map((value) => value.textContent)
    expect(terms).toEqual(['name', 'description', 'tags'])
    expect(values).toEqual(['alpha', 'First skill', '["a","b"]'])
    expect(screen.queryByRole('heading', { name: 'Title' })).toBeNull()
  })

  it('shows frontmatter that is not a mapping as its YAML source on the Metadata tab', async () => {
    render(<App api={markdownApi('---\n- one\n- two\n---\n# Title\n')} />)

    await openFile('SKILL.md')
    fireEvent.click(await screen.findByRole('tab', { name: 'Metadata' }))
    const panel = screen.getByRole('tabpanel', { name: 'Metadata' })
    expect(panel.querySelector('pre')?.textContent).toBe('- one\n- two')
  })

  it('shows the whole file, frontmatter included, on the Raw tab', async () => {
    render(<App api={markdownApi('---\nname: alpha\n---\n\n# Title\n')} />)

    await openFile('SKILL.md')
    fireEvent.click(await screen.findByRole('tab', { name: 'Raw' }))
    const source = screen.getByRole('tabpanel', { name: 'Raw' }).querySelector('pre')
    expect(source?.textContent).toBe('---\nname: alpha\n---\n\n# Title\n')
    expect(screen.queryByRole('heading', { name: 'Title' })).toBeNull()

    fireEvent.click(screen.getByRole('tab', { name: 'Document' }))
    expect(await screen.findByRole('heading', { name: 'Title' })).toBeInTheDocument()
  })

  it('offers no Metadata tab for markdown without frontmatter', async () => {
    render(<App api={markdownApi('# Title\n\n---\n\nAfter a rule\n')} />)

    await openFile('SKILL.md')
    expect(await screen.findByRole('heading', { name: 'Title' })).toBeInTheDocument()
    expect(screen.getByText('After a rule')).toBeInTheDocument()
    const tabs = screen.getAllByRole('tab').map((tab) => tab.textContent)
    expect(tabs).toEqual(['Document', 'Raw'])
  })

  it('shows non-markdown text files as plain preformatted source without a toggle', async () => {
    const readSkillFile = vi.fn().mockResolvedValue({
      path: 'scripts/run.sh',
      sizeBytes: 64,
      kind: 'text',
      content: '#!/bin/sh\necho hi\n',
    })
    render(<App api={viewerApi(readSkillFile)} />)

    await openFile('scripts/run.sh')
    const section = screen.getByRole('region', { name: 'Files' })
    const source = await within(section).findByText(/echo hi/)
    expect(source.closest('pre')).not.toBeNull()
    expect(within(section).queryByRole('tablist')).toBeNull()
  })

  it('shows a not viewable message for binary files instead of content', async () => {
    const readSkillFile = vi.fn().mockResolvedValue({
      path: 'logo.png',
      sizeBytes: 2048,
      kind: 'binary',
    })
    render(<App api={viewerApi(readSkillFile)} />)

    await openFile('logo.png')
    const section = screen.getByRole('region', { name: 'Files' })
    expect(await within(section).findByText('This file is not viewable.')).toBeInTheDocument()
    expect(section.querySelector('pre')).toBeNull()
  })

  it('shows the unavailable state for a missing content outcome', async () => {
    const readSkillFile = vi.fn().mockResolvedValue({
      path: 'SKILL.md',
      sizeBytes: 0,
      kind: 'missing',
    })
    render(<App api={viewerApi(readSkillFile)} />)

    await openFile('SKILL.md')
    const section = screen.getByRole('region', { name: 'Files' })
    expect(await within(section).findByText('Files unavailable')).toBeInTheDocument()
  })

  it('shows an explicit truncation indicator for truncated content', async () => {
    const readSkillFile = vi.fn().mockResolvedValue({
      path: 'SKILL.md',
      sizeBytes: 600000,
      kind: 'text',
      content: '# Big\n',
      truncated: true,
    })
    render(<App api={viewerApi(readSkillFile)} />)

    await openFile('SKILL.md')
    expect(await screen.findByText(/File truncated/)).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Big' })).toBeInTheDocument()
  })

  it('returns to the file list with the same skill still selected via the back control', async () => {
    const readSkillFile = vi.fn().mockResolvedValue({
      path: 'SKILL.md',
      sizeBytes: 512,
      kind: 'text',
      content: '# Hello\n',
    })
    render(<App api={viewerApi(readSkillFile)} />)

    await openFile('SKILL.md')
    expect(await screen.findByRole('heading', { name: 'Hello' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Back to files' }))
    const section = screen.getByRole('region', { name: 'Files' })
    expect(await within(section).findByRole('list')).toBeInTheDocument()
    expect(within(section).getByText('scripts/run.sh')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Alpha' })).toBeInTheDocument()
  })
})

describe('Full-pane file preview', () => {
  const FILES = [{ path: 'SKILL.md', sizeBytes: 512, viewable: true }]

  async function openFile(skillName: string, path: string): Promise<void> {
    fireEvent.click(await screen.findByText(skillName))
    fireEvent.click(await screen.findByText(path))
  }

  it('keeps the hero header but hides the file list, On this Mac, and the stale/installed-only notices while a file is open', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        stale: true,
        orphaned: true,
      }),
    ]
    const readSkillFile = vi.fn().mockResolvedValue({
      path: 'SKILL.md',
      sizeBytes: 512,
      kind: 'text',
      content: '# Hello\n',
    })
    const api = fakeApi(syncStatus(), skills, {
      listSkillFiles: vi.fn().mockResolvedValue({ files: FILES }),
      readSkillFile,
    })
    render(<App api={api} />)

    fireEvent.click(await screen.findByText('Alpha'))
    expect(screen.getByRole('region', { name: 'On this Mac' })).toBeInTheDocument()
    expect(screen.getByText(/registry was removed/)).toBeInTheDocument()

    const detailBeforeOpen = screen.getByRole('region', { name: 'Skill detail' })
    expect(
      within(detailBeforeOpen).getByLabelText('Acknowledge stale snapshot')
    ).toBeInTheDocument()
    expect(within(detailBeforeOpen).getByLabelText('Skill identity')).toBeInTheDocument()
    expect(
      within(detailBeforeOpen).queryByRole('button', { name: /install|update/i })
    ).not.toBeInTheDocument()

    fireEvent.click(await screen.findByText('SKILL.md'))
    expect(await screen.findByRole('heading', { name: 'Hello' })).toBeInTheDocument()

    const detail = screen.getByRole('region', { name: 'Skill detail' })
    expect(within(detail).getByRole('heading', { name: 'Alpha' })).toBeInTheDocument()
    expect(within(detail).getByText('First skill')).toBeInTheDocument()
    expect(within(detail).queryByRole('region', { name: 'On this Mac' })).not.toBeInTheDocument()
    expect(within(detail).queryByText(/registry was removed/)).not.toBeInTheDocument()
    expect(within(detail).queryByLabelText('Acknowledge stale snapshot')).not.toBeInTheDocument()
    expect(within(detail).getByLabelText('Skill identity')).toBeInTheDocument()
    expect(
      within(detail).queryByRole('button', { name: /install|update/i })
    ).not.toBeInTheDocument()
    const section = screen.getByRole('region', { name: 'Files' })
    expect(within(section).queryByRole('list')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Back to files' }))
    expect(await screen.findByRole('region', { name: 'On this Mac' })).toBeInTheDocument()
    expect(screen.getByText(/registry was removed/)).toBeInTheDocument()
  })

  it('hides the install-result notice while a file is open and restores it on back', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        perTarget: [{ target: '~/.claude/skills', state: 'not-installed' }],
      }),
    ]
    const install = vi.fn().mockResolvedValue({
      registryId: REG,
      folderName: 'alpha',
      skillId: `${REG}/alpha`,
      mirrorRevision: 'deadbeef',
      contentHash: 'hash',
      provenanceSha: 'deadbeef',
      cliVersion: '1.5.15',
      perTarget: [
        { target: '~/.claude/skills', outcome: 'installed', method: 'symlink', paths: [] },
      ],
      installedAt: new Date().toISOString(),
    })
    const readSkillFile = vi.fn().mockResolvedValue({
      path: 'SKILL.md',
      sizeBytes: 512,
      kind: 'text',
      content: '# Hello\n',
    })
    const api = fakeApi(
      syncStatus({ lastSyncedAt: new Date().toISOString(), registries: [reg()] }),
      skills,
      {
        install,
        detectTargets: vi.fn().mockResolvedValue(detection([CLAUDE_CODE_TARGET])),
        listSkillFiles: vi.fn().mockResolvedValue({ files: FILES }),
        readSkillFile,
      }
    )
    render(<App api={api} />)

    fireEvent.click(await screen.findByText('Alpha'))
    await act(async () => {
      screen.getByRole('button', { name: 'Install to all' }).click()
    })
    expect(await screen.findByRole('list', { name: 'Install results' })).toBeInTheDocument()

    const detailBeforeOpen = screen.getByRole('region', { name: 'Skill detail' })
    const installButtonBeforeOpen = detailBeforeOpen.querySelector('.install-primary')
    expect(installButtonBeforeOpen).not.toBeNull()
    const installLabelBeforeOpen = installButtonBeforeOpen?.textContent
    const installDisabledBeforeOpen = installButtonBeforeOpen?.hasAttribute('disabled')

    fireEvent.click(screen.getByText('SKILL.md'))
    expect(await screen.findByRole('heading', { name: 'Hello' })).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Install results' })).not.toBeInTheDocument()

    const detail = screen.getByRole('region', { name: 'Skill detail' })
    const installButtonWhileOpen = detail.querySelector('.install-primary')
    expect(installButtonWhileOpen).not.toBeNull()
    expect(installButtonWhileOpen?.textContent).toBe(installLabelBeforeOpen)
    expect(installButtonWhileOpen?.hasAttribute('disabled')).toBe(installDisabledBeforeOpen)

    fireEvent.click(screen.getByRole('button', { name: 'Back to files' }))
    expect(await screen.findByRole('list', { name: 'Install results' })).toBeInTheDocument()
  })

  it('returns to the full detail view for the newly selected skill when switching while a file is open', async () => {
    const skills = [
      skill({ id: 'alpha', name: 'Alpha', description: 'First skill' }),
      skill({ id: 'beta', name: 'Beta', description: 'Second skill' }),
    ]
    const listSkillFiles = vi
      .fn()
      .mockResolvedValueOnce({ files: FILES })
      .mockResolvedValueOnce({
        files: [{ path: 'OTHER.md', sizeBytes: 10, viewable: true }],
      })
    const readSkillFile = vi.fn().mockResolvedValue({
      path: 'SKILL.md',
      sizeBytes: 512,
      kind: 'text',
      content: '# Hello\n',
    })
    const api = fakeApi(syncStatus(), skills, { listSkillFiles, readSkillFile })
    render(<App api={api} />)

    await openFile('Alpha', 'SKILL.md')
    expect(await screen.findByRole('heading', { name: 'Hello' })).toBeInTheDocument()

    fireEvent.click(screen.getByText('Beta'))
    expect(await screen.findByRole('heading', { name: 'Beta' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Hello' })).not.toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'On this Mac' })).toBeInTheDocument()
    const section = screen.getByRole('region', { name: 'Files' })
    expect(await within(section).findByText('OTHER.md')).toBeInTheDocument()
  })
})

describe('Auto update notices', () => {
  function renderWithAutoUpdates(): (result: AutoUpdateResult) => void {
    let receive: (result: AutoUpdateResult) => void = () => {}
    render(
      <App
        api={fakeApi(syncStatus(), [], {
          onAutoUpdateResult: vi.fn((cb) => {
            receive = cb
            return () => {}
          }),
        })}
      />
    )
    return (result) => act(() => receive(result))
  }

  it('shows the Registry, updated skill count and failure reasons above the Catalogue rows', async () => {
    const receive = renderWithAutoUpdates()
    await screen.findByText('Synced')
    receive({
      registryId: 'r1',
      registryLabel: 'owner/skills',
      updated: [
        { folderName: 'alpha', name: 'Alpha', targets: ['~/.claude/skills', '~/.agents/skills'] },
        { folderName: 'beta', name: 'Beta', targets: ['~/.agents/skills'] },
      ],
      failed: [{ folderName: 'gamma', name: 'Gamma', reason: 'Permission denied' }],
      held: [],
    })
    const notice = screen.getByRole('region', { name: 'Auto update from owner/skills' })
    expect(within(notice).getByText('Auto-updated 2 skills from owner/skills')).toBeInTheDocument()
    expect(within(notice).getByText('Gamma: Permission denied')).toBeInTheDocument()
    const catalogue = screen.getByRole('region', { name: 'Catalogue' })
    expect(
      notice.compareDocumentPosition(catalogue) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })

  it('shows a failure-only notice and removes it when Dismiss is clicked', async () => {
    const receive = renderWithAutoUpdates()
    await screen.findByText('Synced')
    receive({
      registryId: 'r1',
      registryLabel: 'owner/skills',
      updated: [],
      failed: [{ folderName: 'alpha', name: 'Alpha', reason: 'Disk full' }],
      held: [],
    })
    const notice = screen.getByRole('region', { name: 'Auto update from owner/skills' })
    expect(within(notice).getByText('Auto-updated 0 skills from owner/skills')).toBeInTheDocument()
    expect(within(notice).getByText('Alpha: Disk full')).toBeInTheDocument()
    fireEvent.click(within(notice).getByRole('button', { name: 'Dismiss' }))
    expect(
      screen.queryByRole('region', { name: 'Auto update from owner/skills' })
    ).not.toBeInTheDocument()
  })

  it('lists held skills, also when nothing was updated', async () => {
    const receive = renderWithAutoUpdates()
    await screen.findByText('Synced')
    receive({
      registryId: 'r1',
      registryLabel: 'owner/skills',
      updated: [],
      failed: [],
      held: [{ folderName: 'alpha', name: 'Alpha' }],
    })
    const notice = screen.getByRole('region', { name: 'Auto update from owner/skills' })
    expect(within(notice).getByText('Alpha: held back, needs review')).toBeInTheDocument()
  })

  it('replaces a notice that only listed held skills when the registry reports again', async () => {
    const receive = renderWithAutoUpdates()
    await screen.findByText('Synced')
    const held = { folderName: 'alpha', name: 'Alpha' }
    const updated = { folderName: 'beta', name: 'Beta', targets: ['~/.claude/skills'] }
    const result = { registryId: 'r1', registryLabel: 'owner/skills', failed: [], held: [held] }
    receive({ ...result, updated: [updated] })
    receive({ ...result, updated: [] })
    receive({ ...result, updated: [] })
    receive({ ...result, registryId: 'r2', registryLabel: 'owner/other', updated: [] })
    const names = screen
      .getAllByRole('region', { name: /^Auto update from/ })
      .map((notice) => within(notice).getByText(/^Auto-updated/).textContent)
    expect(names).toEqual([
      'Auto-updated 0 skills from owner/other',
      'Auto-updated 0 skills from owner/skills',
      'Auto-updated 1 skill from owner/skills',
    ])
  })

  it('keeps runs from different Registries newest first and dismisses only the chosen notice', async () => {
    const receive = renderWithAutoUpdates()
    await screen.findByText('Synced')
    receive({
      registryId: 'r1',
      registryLabel: 'owner/first',
      failed: [],
      held: [],
      updated: [{ folderName: 'alpha', name: 'Alpha', targets: ['~/.agents/skills'] }],
    })
    receive({
      registryId: 'r2',
      registryLabel: 'owner/second',
      failed: [],
      held: [],
      updated: [{ folderName: 'beta', name: 'Beta', targets: ['~/.claude/skills'] }],
    })
    const notices = screen.getAllByRole('region', { name: /^Auto update from/ })
    expect(notices).toHaveLength(2)
    expect(
      within(notices[0]).getByText('Auto-updated 1 skill from owner/second')
    ).toBeInTheDocument()
    expect(
      within(notices[1]).getByText('Auto-updated 1 skill from owner/first')
    ).toBeInTheDocument()
    fireEvent.click(within(notices[0]).getByRole('button', { name: 'Dismiss' }))
    expect(
      screen.queryByRole('region', { name: 'Auto update from owner/second' })
    ).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Auto update from owner/first' })).toBeInTheDocument()
  })

  it('keeps repeated runs from the same Registry as separate notices', async () => {
    const receive = renderWithAutoUpdates()
    await screen.findByText('Synced')
    const result: AutoUpdateResult = {
      registryId: 'r1',
      registryLabel: 'owner/skills',
      failed: [],
      held: [],
      updated: [{ folderName: 'alpha', name: 'Alpha', targets: ['~/.agents/skills'] }],
    }
    receive(result)
    receive(result)
    const notices = screen.getAllByRole('region', { name: 'Auto update from owner/skills' })
    expect(notices).toHaveLength(2)
    fireEvent.click(within(notices[1]).getByRole('button', { name: 'Dismiss' }))
    expect(screen.getAllByRole('region', { name: 'Auto update from owner/skills' })).toHaveLength(1)
  })

  it('unsubscribes when the renderer closes and starts with no notices on remount', async () => {
    let receive: (result: AutoUpdateResult) => void = () => {}
    const unsubscribe = vi.fn()
    const api = fakeApi(syncStatus(), [], {
      onAutoUpdateResult: vi.fn((cb) => {
        receive = cb
        return unsubscribe
      }),
    })
    const first = render(<App api={api} />)
    await screen.findByText('Synced')
    act(() =>
      receive({
        registryId: 'r1',
        registryLabel: 'owner/skills',
        failed: [],
        held: [],
        updated: [{ folderName: 'alpha', name: 'Alpha', targets: ['~/.agents/skills'] }],
      })
    )
    expect(screen.getByText('Auto-updated 1 skill from owner/skills')).toBeInTheDocument()
    first.unmount()
    expect(unsubscribe).toHaveBeenCalledOnce()
    render(<App api={api} />)
    await screen.findByText('Synced')
    expect(screen.queryByRole('region', { name: /^Auto update from/ })).not.toBeInTheDocument()
  })
})
describe('App Update banner', () => {
  it('offers restart when a release is ready', () => {
    const restart = vi.fn()
    render(<AppUpdateBanner state={ready()} onRestart={restart} onDownload={vi.fn()} />)
    expect(screen.getByRole('status')).toHaveTextContent(
      'Version 0.0.7 is ready — Restart to update'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Restart to update' }))
    expect(restart).toHaveBeenCalledOnce()
  })
  it('shows download progress', () => {
    render(
      <AppUpdateBanner
        state={{ kind: 'downloading', currentVersion: '0.0.6', version: '0.0.7', percent: 42 }}
        onRestart={vi.fn()}
        onDownload={vi.fn()}
      />
    )
    expect(screen.getByRole('status')).toHaveTextContent('Downloading version 0.0.7: 42%')
    expect(screen.getByRole('progressbar', { name: 'App Update download' })).toHaveAttribute(
      'value',
      '42'
    )
  })
  it('shows nothing while idle', () => {
    const { container } = render(
      <AppUpdateBanner
        state={{ kind: 'idle', currentVersion: '0.0.6' }}
        onRestart={vi.fn()}
        onDownload={vi.fn()}
      />
    )
    expect(container).toBeEmptyDOMElement()
  })
  it('offers Download for an available update and Retry for a failed download', () => {
    const download = vi.fn()
    const { rerender } = render(
      <AppUpdateBanner
        state={{ kind: 'available', currentVersion: '0.0.6', version: '0.0.7' }}
        onRestart={vi.fn()}
        onDownload={download}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Download' }))
    expect(download).toHaveBeenCalledOnce()
    rerender(
      <AppUpdateBanner
        state={{
          kind: 'download-failed',
          currentVersion: '0.0.6',
          version: '0.0.7',
          message: 'Offline',
        }}
        onRestart={vi.fn()}
        onDownload={download}
      />
    )
    expect(screen.getByRole('status')).toHaveTextContent('Offline')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(download).toHaveBeenCalledTimes(2)
  })
  it('receives App Update state independently of registry Auto Update and calls restart', async () => {
    const api = fakeApi(syncStatus())
    const callbacks = captureAppUpdateState(api)
    await act(async () => {
      render(<App api={api} />)
    })
    act(() => callbacks[0](ready()))
    fireEvent.click(screen.getByRole('button', { name: 'Restart to update' }))
    expect(api.restartForAppUpdate).toHaveBeenCalledOnce()
    expect(screen.getByRole('region', { name: 'App Update' })).toBeInTheDocument()
  })
})

describe('Settings Appearance', () => {
  function themeOption(name: string): HTMLElement {
    const section = screen.getByRole('region', { name: 'Appearance' })
    return within(within(section).getByRole('radiogroup', { name: 'Theme' })).getByRole('radio', {
      name,
    })
  }

  it('is the first Settings section and shows Dark with nothing stored', async () => {
    render(<App api={fakeApi(syncStatus())} />)
    await openSettings()
    const settings = screen.getByRole('main', { name: 'Settings' })
    expect(within(settings).getAllByRole('region')[0]).toHaveAccessibleName('Appearance')
    expect(themeOption('Dark')).toBeChecked()
    expect(themeOption('Light')).not.toBeChecked()
    expect(themeOption('System')).not.toBeChecked()
  })

  it('saves and selects Light when chosen', async () => {
    const api = fakeApi(syncStatus())
    render(<App api={api} />)
    await openSettings()
    await act(async () => {
      fireEvent.click(themeOption('Light'))
    })
    expect(api.setTheme).toHaveBeenCalledWith('light')
    expect(themeOption('Light')).toBeChecked()
  })

  it('shows the stored theme', async () => {
    render(
      <App
        api={fakeApi(syncStatus(), [], {
          getAppearance: vi.fn().mockResolvedValue({ theme: 'system', fontSize: 'default' }),
        })}
      />
    )
    await openSettings()
    expect(themeOption('System')).toBeChecked()
  })

  it('shows an error under Appearance when saving fails', async () => {
    const api = fakeApi(syncStatus(), [], {
      setTheme: vi.fn().mockRejectedValue(new Error('disk full')),
    })
    render(<App api={api} />)
    await openSettings()
    await act(async () => {
      fireEvent.click(themeOption('Light'))
    })
    const section = screen.getByRole('region', { name: 'Appearance' })
    expect(within(section).getByRole('alert')).toHaveTextContent('disk full')
    expect(themeOption('Dark')).toBeChecked()
  })
})

describe('Settings font size', () => {
  function fontSizeSelect(): HTMLElement {
    const section = screen.getByRole('region', { name: 'Appearance' })
    return within(section).getByRole('combobox', { name: 'Font size' })
  }

  afterEach(() => {
    document.documentElement.style.fontSize = ''
  })

  it('shows Default with nothing stored and leaves the root font size alone', async () => {
    render(<App api={fakeApi(syncStatus())} />)
    await openSettings()
    expect(fontSizeSelect()).toHaveValue('default')
    expect(fontSizeSelect()).toHaveDisplayValue('Default')
    expect(document.documentElement.style.fontSize).toBe('100%')
  })

  it('saves Large and sets the root font size to 115% at once', async () => {
    const api = fakeApi(syncStatus())
    render(<App api={api} />)
    await openSettings()
    await act(async () => {
      fireEvent.change(fontSizeSelect(), { target: { value: 'large' } })
    })
    expect(api.setFontSize).toHaveBeenCalledWith('large')
    expect(fontSizeSelect()).toHaveValue('large')
    expect(document.documentElement.style.fontSize).toBe('115%')
  })

  it('applies the stored font size when the app opens', async () => {
    await act(async () => {
      render(
        <App
          api={fakeApi(syncStatus(), [], {
            getAppearance: vi.fn().mockResolvedValue({ theme: 'dark', fontSize: 'larger' }),
          })}
        />
      )
    })
    expect(document.documentElement.style.fontSize).toBe('130%')
  })

  it('shows an error under Appearance when saving fails', async () => {
    const api = fakeApi(syncStatus(), [], {
      setFontSize: vi.fn().mockRejectedValue(new Error('disk full')),
    })
    render(<App api={api} />)
    await openSettings()
    await act(async () => {
      fireEvent.change(fontSizeSelect(), { target: { value: 'small' } })
    })
    const section = screen.getByRole('region', { name: 'Appearance' })
    expect(within(section).getByRole('alert')).toHaveTextContent('disk full')
    expect(fontSizeSelect()).toHaveValue('default')
    expect(document.documentElement.style.fontSize).toBe('100%')
  })
})

describe('Settings App Update', () => {
  it('shows the running version and checks for updates', async () => {
    const api = fakeApi(syncStatus())
    render(<App api={api} />)
    await openSettings()
    const section = screen.getByRole('region', { name: 'App Update settings' })
    expect(within(section).getByText('Current version: 0.0.6')).toBeInTheDocument()
    await act(async () => {
      within(section).getByRole('button', { name: 'Check for updates' }).click()
    })
    expect(api.checkAppUpdate).toHaveBeenCalledOnce()
  })
})

describe('Settings App Update availability', () => {
  it.each([
    { kind: 'downloading', currentVersion: '0.0.6', version: '0.0.7', percent: 10 },
    ready(),
  ] as const)('disables the manual check while a release is %#', async (state) => {
    const api = fakeApi(syncStatus(), [], {
      getAppUpdateState: vi.fn().mockResolvedValue(state),
    })
    render(<App api={api} />)
    await openSettings()
    const section = screen.getByRole('region', { name: 'App Update settings' })
    expect(await within(section).findByRole('button', { name: 'Check for updates' })).toBeDisabled()
  })

  it('allows a manual check while a release waits to be downloaded', async () => {
    const api = fakeApi(syncStatus(), [], {
      getAppUpdateState: vi
        .fn()
        .mockResolvedValue({ kind: 'available', currentVersion: '0.0.6', version: '0.0.7' }),
    })
    render(<App api={api} />)
    await screen.findByRole('button', { name: 'Download' })
    await openSettings()
    const section = screen.getByRole('region', { name: 'App Update settings' })
    expect(within(section).getByRole('button', { name: 'Check for updates' })).toBeEnabled()
  })
})

describe('Settings App Update results', () => {
  it('shows a manual check result beside its button', async () => {
    let publish: ((state: import('../../shared/ipc').AppUpdateState) => void) | undefined
    const api = fakeApi(syncStatus(), [], {
      onAppUpdateState: vi.fn((callback) => {
        publish = callback
        return () => {}
      }),
    })
    render(<App api={api} />)
    await openSettings()
    await act(async () => {
      publish?.({
        kind: 'idle',
        currentVersion: '0.0.6',
        lastCheck: { at: '2026-10-06', result: 'up-to-date' },
      })
    })
    expect(
      within(screen.getByRole('region', { name: 'App Update settings' })).getByRole('status')
    ).toHaveTextContent('You’re up to date')
  })
})

describe('Settings App Update errors', () => {
  it('shows a manual check error next to the button', async () => {
    const api = fakeApi(syncStatus(), [], {
      getAppUpdateState: vi.fn().mockResolvedValue({
        kind: 'idle',
        currentVersion: '0.0.6',
        lastCheck: { at: '2026-10-06', result: 'error', message: 'Offline' },
      }),
    })
    render(<App api={api} />)
    await openSettings()
    expect(
      within(screen.getByRole('region', { name: 'App Update settings' })).getByRole('status')
    ).toHaveTextContent('Offline')
  })
  it('remembers the automatic download preference when Settings reopens', async () => {
    const api = fakeApi(syncStatus())
    vi.mocked(api.setAutoDownloadAppUpdates).mockImplementation(async (enabled) => {
      vi.mocked(api.getAutoDownloadAppUpdates).mockResolvedValue(enabled)
    })
    render(<App api={api} />)
    await openSettings()
    const toggle = await screen.findByRole('switch', { name: 'Download app updates automatically' })
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    await act(async () => {
      toggle.click()
    })
    expect(api.setAutoDownloadAppUpdates).toHaveBeenCalledWith(false)
    await act(async () => {
      screen.getByRole('button', { name: 'Catalogue 0' }).click()
    })
    await openSettings()
    expect(
      await screen.findByRole('switch', { name: 'Download app updates automatically' })
    ).toHaveAttribute('aria-checked', 'false')
  })
})

describe('Start at login', () => {
  it('is off until it is turned on in Settings', async () => {
    const api = fakeApi(syncStatus())
    render(<App api={api} />)
    await openSettings()
    const toggle = await screen.findByRole('switch', { name: 'Start at login' })
    await waitFor(() => expect(toggle).toBeEnabled())
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(toggle)
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'))
    expect(api.setStartAtLogin).toHaveBeenCalledWith(true)
  })

  it('stays as it was and says why when it cannot be changed', async () => {
    const api = fakeApi(syncStatus(), [], {
      setStartAtLogin: vi.fn().mockRejectedValue(new Error('No permission')),
    })
    render(<App api={api} />)
    await openSettings()
    const toggle = await screen.findByRole('switch', { name: 'Start at login' })
    await waitFor(() => expect(toggle).toBeEnabled())
    fireEvent.click(toggle)
    const section = screen.getByRole('region', { name: 'General settings' })
    expect(await within(section).findByRole('alert')).toHaveTextContent('No permission')
    expect(toggle).toHaveAttribute('aria-checked', 'false')
  })
})

describe('App Update manual download', () => {
  it('downloads an available release when its banner action is clicked', async () => {
    const api = fakeApi(syncStatus(), [], {
      getAppUpdateState: vi
        .fn()
        .mockResolvedValue({ kind: 'available', currentVersion: '0.0.6', version: '0.0.7' }),
    })
    render(<App api={api} />)
    const button = await screen.findByRole('button', { name: 'Download' })
    fireEvent.click(button)
    expect(api.downloadAppUpdate).toHaveBeenCalledOnce()
  })
})

describe('App Update busy guard', () => {
  it('waits for the App Update restart guard to clear before offering restart', async () => {
    const api = fakeApi(syncStatus())
    const callbacks = captureAppUpdateState(api)
    await act(async () => {
      render(<App api={api} />)
    })
    act(() => callbacks[0](ready({ waiting: true })))
    const waiting = screen.getByRole('button', { name: 'Finishing current task…' })
    expect(waiting).toBeDisabled()
    fireEvent.click(waiting)
    expect(api.restartForAppUpdate).not.toHaveBeenCalled()
    act(() => callbacks[0](ready()))
    const restart = screen.getByRole('button', { name: 'Restart to update' })
    expect(restart).toBeEnabled()
    fireEvent.click(restart)
    expect(api.restartForAppUpdate).toHaveBeenCalledOnce()
  })

  it('waits for a sync to finish before offering restart', async () => {
    let receive: (status: SyncStatus) => void = () => {}
    const api = fakeApi(syncStatus({ phase: 'syncing' }), [], {
      getAppUpdateState: vi.fn().mockResolvedValue(ready()),
      onSyncStatus: vi.fn((callback) => {
        receive = callback
        return () => {}
      }),
    })
    render(<App api={api} />)
    const waiting = await screen.findByRole('button', { name: 'Finishing current task…' })
    expect(waiting).toBeDisabled()
    act(() => receive(syncStatus()))
    expect(screen.getByRole('button', { name: 'Restart to update' })).toBeEnabled()
  })
})

it('keeps catalogue controls available while only the App Update restart waits', async () => {
  const api = fakeApi(syncStatus(), [], {
    getAppUpdateState: vi.fn().mockResolvedValue(ready({ waiting: true })),
  })
  render(<App api={api} />)
  expect(await screen.findByRole('button', { name: 'Finishing current task…' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Refresh catalogue' })).toBeEnabled()
})

it('waits for registry addition to finish before allowing App Update restart', async () => {
  let complete!: (registry: RegistryRecord) => void
  const api = fakeApi(syncStatus(), [], {
    getAppUpdateState: vi.fn().mockResolvedValue(ready()),
    addRegistry: vi.fn(
      () =>
        new Promise<RegistryRecord>((resolve) => {
          complete = resolve
        })
    ),
  })
  render(<App api={api} />)
  await screen.findByRole('button', { name: 'Restart to update' })
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
  startGitAdd()
  fireEvent.change(screen.getByLabelText('Repository URL'), {
    target: { value: 'https://github.com/example/skills' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  expect(screen.getByRole('button', { name: 'Finishing current task…' })).toBeDisabled()
  await act(async () => complete(DEFAULT_REGISTRY_RECORD))
  expect(screen.getByRole('button', { name: 'Restart to update' })).toBeEnabled()
})

it('waits for a skill install to finish before allowing App Update restart', async () => {
  let complete!: (result: InstallResult) => void
  const api = fakeApi(
    syncStatus({ registries: [reg()] }),
    [skill({ id: 'alpha', name: 'Alpha', description: 'First skill' })],
    {
      getAppUpdateState: vi.fn().mockResolvedValue(ready()),
      install: vi.fn(
        () =>
          new Promise<InstallResult>((resolve) => {
            complete = resolve
          })
      ),
    }
  )
  render(<App api={api} />)
  fireEvent.click(await screen.findByText('Alpha'))
  fireEvent.click(screen.getByRole('button', { name: 'Install to all' }))
  expect(screen.getByRole('button', { name: 'Finishing current task…' })).toBeDisabled()
  await act(async () =>
    complete({
      registryId: REG,
      folderName: 'alpha',
      skillId: `${REG}/alpha`,
      mirrorRevision: 'deadbeef',
      contentHash: 'hash',
      provenanceSha: 'deadbeef',
      cliVersion: '1.5.15',
      perTarget: [],
      installedAt: '2026-10-07T00:00:00.000Z',
    })
  )
  expect(screen.getByRole('button', { name: 'Restart to update' })).toBeEnabled()
})

describe('Catalogue multi-selection', () => {
  const FIVE = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon'].map((name) =>
    skill({ id: name.toLowerCase(), name, description: `${name} skill` })
  )
  const BEHIND = skill({
    id: 'zeta',
    name: 'Zeta',
    description: 'Behind',
    perTarget: [{ target: '~/.claude/skills', state: 'update-available', installedVersion: 'z1' }],
  })

  function row(name: string): HTMLElement {
    const match = screen
      .getAllByRole('option')
      .find((option) => within(option).queryByText(name, { selector: '.skill-name' }))
    if (!match) throw new Error(`No row for ${name}`)
    return match
  }

  function selectionCount(): HTMLElement {
    return within(screen.getByRole('region', { name: 'Selection' })).getByRole('status')
  }

  async function renderList(skills: SkillSummary[] = FIVE, overrides: Partial<RendererApi> = {}) {
    const api = fakeApi(syncStatus({ registries: [reg()] }), skills, overrides)
    render(<App api={api} />)
    await screen.findByText('Alpha')
    return api
  }

  it('declares a multi-selectable list and shows no bar for zero or one selected', async () => {
    await renderList()
    expect(screen.getByRole('listbox', { name: 'Skills' })).toHaveAttribute(
      'aria-multiselectable',
      'true'
    )
    fireEvent.click(row('Alpha'), { metaKey: true })
    expect(row('Alpha')).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('region', { name: 'Selection' })).not.toBeInTheDocument()
  })

  it('⌘-click takes the open skill in first, shows the bar with the count, and hides Update all', async () => {
    await renderList([...FIVE, BEHIND])
    expect(screen.getByRole('region', { name: 'Update all' })).toBeInTheDocument()
    fireEvent.click(row('Alpha'))
    expect(await screen.findByRole('region', { name: 'Skill detail' })).toBeInTheDocument()
    fireEvent.click(row('Gamma'), { metaKey: true })

    const bar = screen.getByRole('region', { name: 'Selection' })
    expect(within(bar).getByRole('status')).toHaveTextContent('2 selected')
    expect(row('Alpha')).toHaveAttribute('aria-selected', 'true')
    expect(row('Gamma')).toHaveAttribute('aria-selected', 'true')
    expect(row('Beta')).toHaveAttribute('aria-selected', 'false')
    expect(screen.queryByRole('region', { name: 'Update all' })).not.toBeInTheDocument()
    expect(
      within(screen.getByRole('region', { name: 'Skill detail' })).getByRole('heading', {
        name: 'Gamma',
      })
    ).toBeInTheDocument()
  })

  it('⇧-click selects a range and ⌘⇧-click adds another', async () => {
    await renderList()
    fireEvent.click(row('Alpha'))
    fireEvent.click(row('Gamma'), { shiftKey: true })
    expect(selectionCount()).toHaveTextContent('3 selected')
    fireEvent.click(row('Epsilon'), { metaKey: true })
    fireEvent.click(row('Delta'), { metaKey: true, shiftKey: true })
    expect(selectionCount()).toHaveTextContent('5 selected')
  })

  it('Clear, Esc, a plain click and a view change each clear the selection', async () => {
    await renderList([...FIVE, BEHIND])
    const select = (): void => {
      fireEvent.click(row('Alpha'))
      fireEvent.click(row('Beta'), { shiftKey: true })
      expect(screen.getByRole('region', { name: 'Selection' })).toBeInTheDocument()
    }

    select()
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(screen.queryByRole('region', { name: 'Selection' })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Update all' })).toBeInTheDocument()

    select()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('region', { name: 'Selection' })).not.toBeInTheDocument()

    select()
    fireEvent.click(row('Gamma'))
    expect(screen.queryByRole('region', { name: 'Selection' })).not.toBeInTheDocument()

    select()
    fireEvent.click(viewButton('Installed'))
    fireEvent.click(viewButton('Catalogue'))
    expect(screen.queryByRole('region', { name: 'Selection' })).not.toBeInTheDocument()

    select()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search skills' }), {
      target: { value: 'a' },
    })
    expect(screen.queryByRole('region', { name: 'Selection' })).not.toBeInTheDocument()
  })

  it('a catalogue reload keeps listed skills and drops vanished ones', async () => {
    let push: (() => void) | undefined
    let current = FIVE
    await renderList(FIVE, {
      getCatalogue: vi.fn(() =>
        Promise.resolve({ skills: current, syncStatus: syncStatus({ registries: [reg()] }) })
      ),
      onCatalogueUpdated: vi.fn((cb: () => void) => {
        push = cb
        return () => {}
      }),
    })
    fireEvent.click(row('Alpha'))
    fireEvent.click(row('Gamma'), { shiftKey: true })
    expect(selectionCount()).toHaveTextContent('3 selected')

    current = FIVE.filter((s) => s.id !== 'beta')
    await act(async () => {
      push?.()
    })
    await vi.waitFor(() => expect(screen.queryByText('Beta')).not.toBeInTheDocument())
    expect(selectionCount()).toHaveTextContent('2 selected')
  })

  it('ignores ⌘ and ⇧ clicks while an Update all run is in flight', async () => {
    const refresh = deferred<SyncAllResult>()
    await renderList([...FIVE, BEHIND], { refresh: vi.fn().mockReturnValue(refresh.promise) })
    fireEvent.click(screen.getByRole('button', { name: 'Update all (1)' }))
    expect(await screen.findByText('Checking for updates…')).toBeInTheDocument()
    fireEvent.click(row('Alpha'), { metaKey: true })
    fireEvent.click(row('Gamma'), { shiftKey: true })
    expect(row('Alpha')).toHaveAttribute('aria-selected', 'false')
    expect(screen.queryByRole('region', { name: 'Selection' })).not.toBeInTheDocument()
    await act(async () => {
      refresh.resolve({ registries: [reg()] })
      await refresh.promise
    })
  })

  describe('installing the selection', () => {
    const BOTH: SkillSummary['perTarget'] = [
      { target: '~/.claude/skills', state: 'not-installed' },
      { target: '~/.agents/skills', state: 'not-installed' },
    ]
    const INSTALLABLE = [
      skill({ id: 'alpha', name: 'Alpha', description: 'a', perTarget: BOTH }),
      skill({
        id: 'beta',
        name: 'Beta',
        description: 'b',
        perTarget: [
          { target: '~/.claude/skills', state: 'installed' },
          { target: '~/.agents/skills', state: 'not-installed' },
        ],
      }),
      skill({
        id: 'gamma',
        name: 'Gamma',
        description: 'c',
        perTarget: [
          { target: '~/.claude/skills', state: 'installed' },
          { target: '~/.agents/skills', state: 'installed' },
        ],
      }),
      skill({ id: 'delta', name: 'Delta', description: 'd', perTarget: BOTH }),
    ]

    function bar(): HTMLElement {
      return screen.getByRole('region', { name: 'Selection' })
    }

    function selectAlphaToGamma(): void {
      fireEvent.click(row('Alpha'))
      fireEvent.click(row('Gamma'), { shiftKey: true })
    }

    it('counts what will install and what is skipped, and chips change the requested targets', async () => {
      const install = vi.fn().mockResolvedValue({})
      const api = await renderList(INSTALLABLE, {
        install,
        repair: vi.fn(),
        refresh: vi.fn().mockResolvedValue({ registries: [] }),
      })
      selectAlphaToGamma()
      expect(selectionCount()).toHaveTextContent('3 selected · 1 skipped')
      expect(within(bar()).getByRole('button', { name: 'Install (2)' })).toBeEnabled()

      fireEvent.click(within(bar()).getByRole('checkbox', { name: 'Cursor' }))
      expect(selectionCount()).toHaveTextContent('3 selected · 2 skipped')
      await act(async () => {
        within(bar()).getByRole('button', { name: 'Install (1)' }).click()
      })

      expect(install.mock.calls.map(([req]) => req)).toEqual([
        {
          registryId: REG,
          folderName: 'alpha',
          targets: ['~/.claude/skills'],
          mirrorRevision: 'deadbeef',
        },
      ])
      expect(api.repair).not.toHaveBeenCalled()
      expect(api.refresh).not.toHaveBeenCalled()
    })

    it('counts a removed skill as skipped', async () => {
      await renderList([
        ...INSTALLABLE,
        skill({
          id: 'epsilon',
          name: 'Epsilon',
          description: 'e',
          softDeleted: true,
          perTarget: BOTH,
        }),
      ])
      fireEvent.click(row('Delta'))
      fireEvent.click(row('Epsilon'), { metaKey: true })
      expect(selectionCount()).toHaveTextContent('2 selected · 1 skipped')
      expect(within(bar()).getByRole('button', { name: 'Install (1)' })).toBeEnabled()
    })

    it('disables Install with no chip on', async () => {
      await renderList(INSTALLABLE)
      selectAlphaToGamma()
      fireEvent.click(within(bar()).getByRole('checkbox', { name: 'Claude Code' }))
      fireEvent.click(within(bar()).getByRole('checkbox', { name: 'Cursor' }))
      expect(within(bar()).getByRole('button', { name: 'Install (0)' })).toBeDisabled()
    })

    it('runs one skill at a time with progress, then shows the summary and clears the selection', async () => {
      const first = deferred<InstallResult>()
      const install = vi
        .fn()
        .mockReturnValueOnce(first.promise)
        .mockRejectedValueOnce(new Error('Already exists'))
      await renderList(INSTALLABLE, { install })
      fireEvent.click(row('Alpha'))
      fireEvent.click(row('Delta'), { shiftKey: true })
      fireEvent.click(within(bar()).getByRole('button', { name: 'Install (3)' }))

      expect(await within(bar()).findByText('Installing Alpha — 1 of 3')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Refresh catalogue' })).toBeDisabled()
      await act(async () => {
        first.resolve({} as InstallResult)
        await first.promise
      })

      expect(
        await within(bar()).findByText('2 installed · 1 failed · 0 held back')
      ).toBeInTheDocument()
      expect(within(bar()).getByText('Beta: Already exists')).toBeInTheDocument()
      expect(install.mock.calls.map(([req]) => req.folderName)).toEqual(['alpha', 'beta', 'delta'])
      expect(row('Alpha')).toHaveAttribute('aria-selected', 'false')

      fireEvent.click(within(bar()).getByRole('button', { name: 'Dismiss' }))
      expect(screen.queryByRole('region', { name: 'Selection' })).not.toBeInTheDocument()
    })

    it('leaves flagged skills out, says so, and lists them for review', async () => {
      const flaggedScan: SkillScan = { state: 'done', findings: [finding()], unscannedFiles: [] }
      const [alpha, , , delta] = INSTALLABLE
      const install = vi.fn((req: InstallRequest) =>
        req.folderName === 'delta'
          ? Promise.reject(new FlaggedSkillError('held back', REG, 'delta'))
          : Promise.resolve({} as InstallResult)
      )
      await renderList(
        [
          alpha,
          skill({ id: 'beta', name: 'Beta', description: 'b', perTarget: BOTH, scan: flaggedScan }),
          delta,
        ],
        { install }
      )
      fireEvent.click(row('Alpha'))
      fireEvent.click(row('Delta'), { shiftKey: true })
      expect(selectionCount()).toHaveTextContent('3 selected · 0 skipped · 1 needs review')
      expect(within(bar()).queryByRole('checkbox', { name: /held-back/ })).not.toBeInTheDocument()
      await act(async () => {
        within(bar()).getByRole('button', { name: 'Install (2)' }).click()
      })

      expect(install.mock.calls.map(([req]) => req.folderName)).toEqual(['alpha', 'delta'])
      expect(within(bar()).getByText('1 installed · 0 failed · 2 held back')).toBeInTheDocument()
      expect(
        within(bar())
          .getAllByRole('listitem')
          .map((item) => item.textContent)
      ).toEqual(['Beta: held back, needs review', 'Delta: held back, needs review'])
    })

    it('names the stale Registry and its last sync for held-back skills in the summary', async () => {
      const lastSynced = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString()
      const staleReg: RegistrySyncStatus = {
        registryId: 'reg-stale',
        phase: 'failed',
        stale: true,
        lastSyncedAt: lastSynced,
        revision: 'cafebabe',
        reason: 'offline',
      }
      const skills = [
        skill({ id: 'alpha', name: 'Alpha', description: 'a', perTarget: BOTH }),
        skill({
          id: 'gamma',
          registryId: 'reg-stale',
          registryLabel: 'example-org/skills',
          name: 'Gamma',
          description: 'c',
          stale: true,
          perTarget: BOTH,
        }),
      ]
      const api = fakeApi(syncStatus({ registries: [reg(), staleReg] }), skills, {
        install: vi.fn().mockResolvedValue({}),
      })
      render(<App api={api} />)
      await screen.findByText('Alpha')
      fireEvent.click(row('Alpha'))
      fireEvent.click(row('Gamma'), { shiftKey: true })
      await act(async () => {
        within(bar()).getByRole('button', { name: 'Install (1)' }).click()
      })

      expect(
        await within(bar()).findByText(
          'Gamma: held back — stale Registry snapshot (example-org/skills, last synced 3h ago)'
        )
      ).toBeInTheDocument()
    })

    describe('over Installation Collisions', () => {
      const COLLIDED = [
        skill({
          id: 'alpha',
          name: 'Alpha',
          description: 'a',
          perTarget: [
            { target: '~/.claude/skills', state: 'external', occupant: { kind: 'symlink' } },
            { target: '~/.agents/skills', state: 'not-installed' },
          ],
        }),
        skill({
          id: 'beta',
          name: 'Beta',
          description: 'b',
          perTarget: [
            {
              target: '~/.claude/skills',
              state: 'other-registry',
              occupant: { kind: 'registry', registryLabel: 'Team skills' },
            },
            { target: '~/.agents/skills', state: 'external', occupant: { kind: 'folder' } },
          ],
        }),
      ]

      function selectBoth(): void {
        fireEvent.click(row('Alpha'))
        fireEvent.click(row('Beta'), { shiftKey: true })
      }

      it('skips collided targets and says how many until Replace existing skills is on', async () => {
        await renderList(COLLIDED)
        selectBoth()
        const replace = within(bar()).getByRole('checkbox', { name: 'Replace existing skills' })
        expect(replace).not.toBeChecked()
        expect(selectionCount()).toHaveTextContent(
          '2 selected · 1 skipped · 3 targets skipped as collisions'
        )
        expect(within(bar()).getByRole('button', { name: 'Install (1)' })).toBeEnabled()

        fireEvent.click(replace)
        expect(selectionCount()).toHaveTextContent('2 selected · 0 skipped')
        expect(selectionCount()).not.toHaveTextContent('collisions')
        expect(within(bar()).getByRole('button', { name: 'Install (2)' })).toBeEnabled()
      })

      it('asks before replacing, naming each skill and target, then sends the targets to replace', async () => {
        const api = await renderList(COLLIDED, { install: vi.fn().mockResolvedValue({}) })
        selectBoth()
        fireEvent.click(within(bar()).getByRole('checkbox', { name: 'Replace existing skills' }))

        fireEvent.click(within(bar()).getByRole('button', { name: 'Install (2)' }))
        const dialog = screen.getByRole('alertdialog', { name: 'Replace skills?' })
        expect(
          within(dialog)
            .getAllByRole('listitem')
            .map((item) => item.textContent)
        ).toEqual([
          'Alpha: Claude Code — link removed',
          'Beta: Claude Code — replaces the copy from Team skills',
          'Beta: Cursor — moved to the Trash',
        ])
        await act(async () => {
          within(dialog).getByRole('button', { name: 'Cancel' }).click()
        })
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
        expect(api.install).not.toHaveBeenCalled()
        expect(within(bar()).getByRole('button', { name: 'Install (2)' })).toBeInTheDocument()

        fireEvent.click(within(bar()).getByRole('button', { name: 'Install (2)' }))
        await act(async () => {
          within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Replace' }).click()
        })
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
        expect(vi.mocked(api.install).mock.calls.map(([req]) => req)).toEqual([
          {
            registryId: REG,
            folderName: 'alpha',
            targets: ['~/.claude/skills', '~/.agents/skills'],
            replaceTargets: ['~/.claude/skills'],
            mirrorRevision: 'deadbeef',
          },
          {
            registryId: REG,
            folderName: 'beta',
            targets: ['~/.claude/skills', '~/.agents/skills'],
            replaceTargets: ['~/.claude/skills', '~/.agents/skills'],
            mirrorRevision: 'deadbeef',
          },
        ])
      })
    })

    it('a reload that marks a selected skill installed lowers the count', async () => {
      let push: (() => void) | undefined
      let current = INSTALLABLE
      await renderList(INSTALLABLE, {
        getCatalogue: vi.fn(() =>
          Promise.resolve({ skills: current, syncStatus: syncStatus({ registries: [reg()] }) })
        ),
        onCatalogueUpdated: vi.fn((cb: () => void) => {
          push = cb
          return () => {}
        }),
      })
      selectAlphaToGamma()
      expect(within(bar()).getByRole('button', { name: 'Install (2)' })).toBeInTheDocument()

      current = INSTALLABLE.map((s) =>
        s.id === 'alpha'
          ? { ...s, perTarget: BOTH.map((p) => ({ ...p, state: 'installed' as const })) }
          : s
      )
      await act(async () => {
        push?.()
      })
      expect(await within(bar()).findByRole('button', { name: 'Install (1)' })).toBeInTheDocument()
      expect(selectionCount()).toHaveTextContent('3 selected · 2 skipped')
    })
  })

  describe('uninstalling the selection', () => {
    const INSTALLED = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'a',
        perTarget: [
          { target: '~/.claude/skills', state: 'not-installed' },
          { target: '~/.agents/skills', state: 'external', occupant: { kind: 'folder' } },
        ],
      }),
      skill({
        id: 'beta',
        name: 'Beta',
        description: 'b',
        perTarget: [
          { target: '~/.claude/skills', state: 'installed' },
          { target: '~/.agents/skills', state: 'not-installed' },
        ],
      }),
      skill({
        id: 'gamma',
        name: 'Gamma',
        description: 'c',
        orphaned: true,
        perTarget: [
          { target: '~/.claude/skills', state: 'update-available' },
          { target: '~/.agents/skills', state: 'installed' },
        ],
      }),
    ]

    function bar(): HTMLElement {
      return screen.getByRole('region', { name: 'Selection' })
    }

    function selectAll(): void {
      fireEvent.click(row('Alpha'))
      fireEvent.click(row('Gamma'), { shiftKey: true })
    }

    it('counts the selected skills installed in a chosen target, leaving collisions alone', async () => {
      await renderList(INSTALLED)
      selectAll()
      expect(within(bar()).getByRole('button', { name: 'Uninstall (2)' })).toBeEnabled()

      fireEvent.click(within(bar()).getByRole('checkbox', { name: 'Claude Code' }))
      expect(within(bar()).getByRole('button', { name: 'Uninstall (1)' })).toBeEnabled()

      fireEvent.click(within(bar()).getByRole('checkbox', { name: 'Cursor' }))
      expect(within(bar()).getByRole('button', { name: 'Uninstall (0)' })).toBeDisabled()
    })

    it('asks first, then uninstalls one skill at a time and shows the summary', async () => {
      const first = deferred<UninstallResult>()
      const uninstall = vi
        .fn()
        .mockReturnValueOnce(first.promise)
        .mockResolvedValueOnce({
          registryId: REG,
          folderName: 'gamma',
          skillId: `${REG}/gamma`,
          perTarget: [
            { target: '~/.claude/skills', outcome: 'installed', paths: [] },
            {
              target: '~/.agents/skills',
              outcome: 'failed',
              paths: [],
              error: 'Permission denied',
            },
          ],
        })
      await renderList(INSTALLED, { uninstall })
      selectAll()

      fireEvent.click(within(bar()).getByRole('button', { name: 'Uninstall (2)' }))
      const dialog = screen.getByRole('alertdialog', { name: 'Uninstall skills?' })
      expect(within(dialog).queryByRole('list')).not.toBeInTheDocument()
      expect(dialog).toHaveTextContent('Uninstall 2 skills from Claude Code, Cursor?')
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      expect(uninstall).not.toHaveBeenCalled()

      fireEvent.click(within(bar()).getByRole('button', { name: 'Uninstall (2)' }))
      fireEvent.click(
        within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Uninstall' })
      )
      expect(await within(bar()).findByText('Uninstalling Beta — 1 of 2')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Refresh catalogue' })).toBeDisabled()
      await act(async () => {
        first.resolve({
          registryId: REG,
          folderName: 'beta',
          skillId: `${REG}/beta`,
          perTarget: [],
        })
        await first.promise
      })

      expect(await within(bar()).findByText('1 uninstalled · 1 failed')).toBeInTheDocument()
      expect(within(bar()).getByText('Gamma: Permission denied')).toBeInTheDocument()
      expect(uninstall.mock.calls.map(([req]) => req)).toEqual([
        { registryId: REG, folderName: 'beta', targets: ['~/.claude/skills'] },
        { registryId: REG, folderName: 'gamma', targets: ['~/.claude/skills', '~/.agents/skills'] },
      ])
      expect(row('Beta')).toHaveAttribute('aria-selected', 'false')

      fireEvent.click(within(bar()).getByRole('button', { name: 'Dismiss' }))
      expect(screen.queryByRole('region', { name: 'Selection' })).not.toBeInTheDocument()
    })
  })
})

describe('Sidebar registry menu', () => {
  function menuApi(action: RegistryMenuAction | null, registry = DEFAULT_REGISTRY_RECORD) {
    return fakeApi(syncStatus(), [], {
      listRegistries: vi.fn().mockResolvedValue([registry]),
      showRegistryMenu: vi.fn().mockResolvedValue(action),
    })
  }

  async function openMenu(init: MouseEventInit = { clientX: 40, clientY: 50 }): Promise<void> {
    await act(async () => {
      fireEvent.contextMenu(registryButton('anthropics/skills'), init)
    })
  }

  it('opens the menu for that registry without changing the filter or the toolbar', async () => {
    const api = menuApi(null)
    render(<App api={api} />)
    await screen.findByText('Synced')
    const title = screen.getByRole('heading', { level: 1 }).textContent

    const event = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 40,
      clientY: 50,
    })
    await act(async () => {
      registryButton('anthropics/skills').dispatchEvent(event)
    })

    expect(event.defaultPrevented).toBe(true)
    expect(api.showRegistryMenu).toHaveBeenCalledWith({ registryId: 'default', busy: false })
    expect(registryButton('anthropics/skills')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(title)
  })

  it('does not mark the menu busy while a skill install is running', async () => {
    const skills = [
      skill({
        id: 'alpha',
        name: 'Alpha',
        description: 'First skill',
        latestVersion: 'abc1234',
        perTarget: [{ target: '~/.claude/skills', state: 'not-installed' }],
      }),
    ]
    const api = fakeApi(
      syncStatus({ lastSyncedAt: new Date().toISOString(), registries: [reg()] }),
      skills,
      {
        install: vi.fn(() => new Promise<InstallResult>(() => {})),
        detectTargets: vi.fn().mockResolvedValue(detection([CLAUDE_CODE_TARGET])),
      }
    )
    render(<App api={api} />)
    await screen.findByText('Alpha')
    await act(async () => {
      screen.getByText('Alpha').click()
    })
    const installButton = await screen.findByRole('button', { name: 'Install to all' })
    await act(async () => {
      installButton.click()
    })
    expect(api.install).toHaveBeenCalled()

    await openMenu()

    expect(api.showRegistryMenu).toHaveBeenCalledWith({ registryId: 'default', busy: false })
  })

  it('opens the menu at the button when the keyboard menu key opens it', async () => {
    const api = menuApi(null)
    render(<App api={api} />)
    await screen.findByText('Synced')
    const button = registryButton('anthropics/skills')
    button.getBoundingClientRect = () =>
      ({ left: 10, top: 20, bottom: 44, right: 200, width: 190, height: 24 }) as DOMRect

    await openMenu({ clientX: 0, clientY: 0 })

    expect(api.showRegistryMenu).toHaveBeenCalledWith({
      registryId: 'default',
      busy: false,
      position: { x: 10, y: 44 },
    })
  })

  it('outlines the row while its menu is open', async () => {
    let close: (action: RegistryMenuAction | null) => void = () => {}
    const api = fakeApi(syncStatus(), [], {
      showRegistryMenu: vi.fn(() => new Promise<RegistryMenuAction | null>((r) => (close = r))),
    })
    render(<App api={api} />)
    await screen.findByText('Synced')

    await openMenu()
    expect(registryButton('anthropics/skills')).toHaveClass('menu-open')
    await act(async () => close(null))
    expect(registryButton('anthropics/skills')).not.toHaveClass('menu-open')
  })

  it('toggles Enabled through the registry update and refreshes registries', async () => {
    const api = menuApi('toggle-enabled')
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openMenu()
    expect(api.updateRegistry).toHaveBeenCalledWith({ id: 'default', enabled: false })
    expect(api.listRegistries).toHaveBeenCalledTimes(2)
  })

  it('toggles Auto Update through the registry update', async () => {
    const api = menuApi('toggle-auto-update')
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openMenu()
    expect(api.updateRegistry).toHaveBeenCalledWith({ id: 'default', autoUpdate: true })
  })

  it('syncs the registry', async () => {
    const api = menuApi('sync')
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openMenu()
    expect(api.syncRegistry).toHaveBeenCalledWith('default')
  })

  it('asks to confirm Remove with the existing dialog', async () => {
    const api = menuApi('remove')
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openMenu()
    expect(screen.getByRole('alertdialog', { name: 'Remove registry?' })).toBeInTheDocument()
    expect(api.removeRegistry).not.toHaveBeenCalled()
  })

  it('shows the registry in Settings, highlighted and scrolled into view, without the edit form', async () => {
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    const api = menuApi('show-settings')
    render(<App api={api} />)
    await screen.findByText('Synced')
    await openMenu()

    const settings = await screen.findByRole('main', { name: 'Settings' })
    const row = within(settings).getByText('https://github.com/anthropics/skills').closest('li')
    expect(row).toHaveClass('highlighted')
    expect(scrollIntoView).toHaveBeenCalled()
    expect(within(settings).queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
  })
})

describe('Inline registry rename', () => {
  function renameApi(registry = DEFAULT_REGISTRY_RECORD, overrides: Partial<RendererApi> = {}) {
    return fakeApi(syncStatus(), [], {
      listRegistries: vi.fn().mockResolvedValue([registry]),
      showRegistryMenu: vi.fn().mockResolvedValue('rename'),
      ...overrides,
    })
  }

  async function startRename(label = 'anthropics/skills'): Promise<HTMLInputElement> {
    await act(async () => {
      fireEvent.contextMenu(registryButton(label), { clientX: 40, clientY: 50 })
    })
    return screen.getByRole('textbox', { name: 'Registry name' }) as HTMLInputElement
  }

  it('shows the automatic name selected in a text input', async () => {
    render(<App api={renameApi()} />)
    await screen.findByText('Synced')
    const input = await startRename()

    expect(input).toHaveValue('anthropics/skills')
    expect(input).toHaveAttribute('maxLength', '40')
    expect(input).toHaveFocus()
    expect(input.selectionStart).toBe(0)
    expect(input.selectionEnd).toBe('anthropics/skills'.length)
  })

  it('holds the friendly name when there is one', async () => {
    render(<App api={renameApi(registryRecord({ name: 'Team skills' }))} />)
    await screen.findByText('Synced')
    expect(await startRename('Team skills')).toHaveValue('Team skills')
  })

  it('saves on Enter and shows the new name with the automatic name on hover', async () => {
    const api = renameApi()
    vi.mocked(api.listRegistries)
      .mockResolvedValueOnce([DEFAULT_REGISTRY_RECORD])
      .mockResolvedValue([registryRecord({ name: 'Team skills' })])
    render(<App api={api} />)
    await screen.findByText('Synced')
    const input = await startRename()

    fireEvent.change(input, { target: { value: 'Team skills' } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
    })

    expect(api.updateRegistry).toHaveBeenCalledWith({ id: 'default', name: 'Team skills' })
    expect(screen.queryByRole('textbox', { name: 'Registry name' })).not.toBeInTheDocument()
    expect(registryButton('Team skills')).toHaveAttribute(
      'title',
      'Team skills — anthropics/skills'
    )
  })

  it('saves on blur', async () => {
    const api = renameApi()
    render(<App api={api} />)
    await screen.findByText('Synced')
    const input = await startRename()

    fireEvent.change(input, { target: { value: 'Team skills' } })
    await act(async () => {
      fireEvent.blur(input)
    })

    expect(api.updateRegistry).toHaveBeenCalledTimes(1)
    expect(api.updateRegistry).toHaveBeenCalledWith({ id: 'default', name: 'Team skills' })
  })

  it('cancels on Esc without any call', async () => {
    const api = renameApi()
    render(<App api={api} />)
    await screen.findByText('Synced')
    const input = await startRename()

    fireEvent.change(input, { target: { value: 'Team skills' } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Escape' })
    })

    expect(api.updateRegistry).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox', { name: 'Registry name' })).not.toBeInTheDocument()
    expect(registryButton('anthropics/skills')).toBeInTheDocument()
  })

  it('makes no call when the name is unchanged', async () => {
    const api = renameApi()
    render(<App api={api} />)
    await screen.findByText('Synced')
    const input = await startRename()

    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
    })

    expect(api.updateRegistry).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox', { name: 'Registry name' })).not.toBeInTheDocument()
  })

  it('sends an empty name when cleared and shows the automatic name again', async () => {
    const api = renameApi(registryRecord({ name: 'Team skills' }))
    vi.mocked(api.listRegistries)
      .mockResolvedValueOnce([registryRecord({ name: 'Team skills' })])
      .mockResolvedValue([DEFAULT_REGISTRY_RECORD])
    render(<App api={api} />)
    await screen.findByText('Synced')
    const input = await startRename('Team skills')

    fireEvent.change(input, { target: { value: '' } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
    })

    expect(api.updateRegistry).toHaveBeenCalledWith({ id: 'default', name: '' })
    expect(registryButton('anthropics/skills')).toBeInTheDocument()
  })

  it('keeps the typed text and shows the error when the save fails, and Esc then restores the old name', async () => {
    const api = renameApi(DEFAULT_REGISTRY_RECORD, {
      updateRegistry: vi.fn().mockRejectedValue(new Error('Name is too long')),
    })
    render(<App api={api} />)
    await screen.findByText('Synced')
    const input = await startRename()

    fireEvent.change(input, { target: { value: 'Team skills' } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
    })

    const open = screen.getByRole('textbox', { name: 'Registry name' })
    expect(open).toHaveValue('Team skills')
    expect(screen.getByRole('alert')).toHaveTextContent('Name is too long')

    await act(async () => {
      fireEvent.keyDown(open, { key: 'Escape' })
    })
    expect(screen.queryByRole('textbox', { name: 'Registry name' })).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(registryButton('anthropics/skills')).toBeInTheDocument()
  })
})

describe('Simultaneous syncs', () => {
  it('loads the stored number and saves a changed value', async () => {
    const api = fakeApi(syncStatus(), [], {
      getSyncConcurrency: vi.fn().mockResolvedValue(3),
      setSyncConcurrency: vi.fn().mockResolvedValue(undefined),
    })
    render(<App api={api} />)
    await openSettings()
    const input = await screen.findByRole('spinbutton', { name: 'Simultaneous syncs' })
    expect(input).toHaveValue(3)
    await act(async () => {
      fireEvent.change(input, { target: { value: '2' } })
    })
    expect(api.setSyncConcurrency).toHaveBeenCalledWith(2)
    expect(input).toHaveValue(2)
  })
})

describe('Replacing an Installation Collision', () => {
  function installResult(): InstallResult {
    return {
      registryId: REG,
      folderName: 'alpha',
      skillId: `${REG}/alpha`,
      mirrorRevision: 'deadbeef',
      contentHash: 'hash',
      provenanceSha: 'deadbeef',
      cliVersion: '1.7.0',
      perTarget: [],
      installedAt: new Date().toISOString(),
    }
  }

  function collidedSkill(
    perTarget: SkillSummary['perTarget'],
    overrides: Partial<SkillSummary> = {}
  ): SkillSummary {
    return skill({
      id: 'alpha',
      name: 'Alpha',
      description: 'First skill',
      perTarget,
      ...overrides,
    })
  }

  function renderWith(skills: SkillSummary[]): RendererApi {
    const api = fakeApi(syncStatus({ registries: [reg()] }), skills, {
      install: vi.fn().mockResolvedValue(installResult()),
      detectTargets: vi
        .fn()
        .mockResolvedValue(detection([CLAUDE_CODE_TARGET, GOOSE_TARGET, WIDE_SHARED_TARGET])),
    })
    render(<App api={api} />)
    return api
  }

  function mainButtons(): (string | null)[] {
    const actions = document.querySelector('.detail-actions') as HTMLElement
    return within(actions)
      .getAllByRole('button')
      .map((button) => button.textContent)
  }

  it('offers Replace only on targets held outside the app or by another registry', async () => {
    renderWith([
      collidedSkill([
        { target: '~/.claude/skills', state: 'other-registry' },
        { target: '~/.config/goose/skills', state: 'external' },
        { target: '~/.agents/skills', state: 'not-installed' },
      ]),
    ])
    fireEvent.click(await screen.findByText('Alpha'))
    const onThisMac = await screen.findByRole('region', { name: 'On this Mac' })

    expect(
      within(onThisMac)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label'))
    ).toEqual([
      'Replace in Claude Code',
      'Replace in Goose',
      'Install to Cline, Codex, Cursor, Zed',
    ])
    expect(mainButtons()).toEqual(['Install to all'])
  })

  it('asks before replacing one target and sends it as a target to replace', async () => {
    const api = renderWith([
      collidedSkill([
        { target: '~/.claude/skills', state: 'installed' },
        { target: '~/.config/goose/skills', state: 'external' },
        { target: '~/.agents/skills', state: 'not-installed' },
      ]),
    ])
    fireEvent.click(await screen.findByText('Alpha'))
    const onThisMac = await screen.findByRole('region', { name: 'On this Mac' })

    await act(async () => {
      within(onThisMac).getByRole('button', { name: 'Replace in Goose' }).click()
    })
    const dialog = screen.getByRole('alertdialog', { name: 'Replace skill?' })
    expect(dialog).toHaveTextContent('Goose')
    expect(dialog).not.toHaveTextContent('Claude Code')
    await act(async () => {
      within(dialog).getByRole('button', { name: 'Cancel' }).click()
    })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(api.install).not.toHaveBeenCalled()

    await act(async () => {
      within(onThisMac).getByRole('button', { name: 'Replace in Goose' }).click()
    })
    await act(async () => {
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Replace' }).click()
    })
    expect(api.install).toHaveBeenCalledTimes(1)
    expect(api.install).toHaveBeenCalledWith({
      registryId: REG,
      folderName: 'alpha',
      mirrorRevision: 'deadbeef',
      targets: ['~/.config/goose/skills'],
      replaceTargets: ['~/.config/goose/skills'],
    })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('makes the main button Replace all once no target is empty, covering every collided target', async () => {
    const api = renderWith([
      collidedSkill([
        { target: '~/.claude/skills', state: 'other-registry' },
        { target: '~/.config/goose/skills', state: 'external' },
        { target: '~/.agents/skills', state: 'update-available', installedVersion: 'abc1234' },
      ]),
    ])
    fireEvent.click(await screen.findByText('Alpha'))
    await screen.findByRole('region', { name: 'On this Mac' })

    expect(mainButtons()).toEqual(['Replace all', 'Review changes', 'Remove'])
    await act(async () => {
      screen.getByRole('button', { name: 'Replace all' }).click()
    })
    const dialog = screen.getByRole('alertdialog', { name: 'Replace skill?' })
    expect(
      within(dialog)
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    ).toEqual(['Claude Code', 'Goose'])
    await act(async () => {
      within(dialog).getByRole('button', { name: 'Replace' }).click()
    })
    expect(api.install).toHaveBeenCalledWith({
      registryId: REG,
      folderName: 'alpha',
      mirrorRevision: 'deadbeef',
      targets: ['~/.claude/skills', '~/.config/goose/skills'],
      replaceTargets: ['~/.claude/skills', '~/.config/goose/skills'],
    })
    expect(api.repair).not.toHaveBeenCalled()
  })

  it('says what happens to what is in each target before replacing', async () => {
    renderWith([
      collidedSkill([
        {
          target: '~/.claude/skills',
          state: 'other-registry',
          occupant: { kind: 'registry', registryLabel: 'Team skills' },
        },
        { target: '~/.config/goose/skills', state: 'external', occupant: { kind: 'symlink' } },
        { target: '~/.agents/skills', state: 'external', occupant: { kind: 'folder' } },
      ]),
    ])
    fireEvent.click(await screen.findByText('Alpha'))
    await screen.findByRole('region', { name: 'On this Mac' })

    await act(async () => {
      screen.getByRole('button', { name: 'Replace all' }).click()
    })
    const dialog = screen.getByRole('alertdialog', { name: 'Replace skill?' })
    expect(
      within(dialog)
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    ).toEqual([
      'Claude Code — replaces the copy from Team skills',
      'Goose — link removed',
      'Cline, Codex, Cursor, Zed — moved to the Trash',
    ])
    expect(within(dialog).getByRole('button', { name: 'Replace' })).toBeInTheDocument()
  })

  it('keeps Install to all for empty targets only, without replacing anything', async () => {
    const api = renderWith([
      collidedSkill([
        { target: '~/.claude/skills', state: 'other-registry' },
        { target: '~/.config/goose/skills', state: 'external' },
        { target: '~/.agents/skills', state: 'not-installed' },
      ]),
    ])
    fireEvent.click(await screen.findByText('Alpha'))
    await screen.findByRole('region', { name: 'On this Mac' })

    expect(mainButtons()).toEqual(['Install to all'])
    await act(async () => {
      screen.getByRole('button', { name: 'Install to all' }).click()
    })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    const request = vi.mocked(api.install).mock.calls[0][0]
    expect(request.targets).toEqual(['~/.agents/skills'])
    expect(request).not.toHaveProperty('replaceTargets')
  })

  it.each([
    ['removed from its registry', { softDeleted: true }, true],
    ['from a removed registry', { orphaned: true }, true],
    ['from a disabled registry', {}, false],
  ])('offers no Replace for a skill %s', async (_, overrides, enabled) => {
    const api = fakeApi(
      syncStatus({ registries: [reg()] }),
      [
        collidedSkill(
          [
            { target: '~/.claude/skills', state: 'installed' },
            { target: '~/.config/goose/skills', state: 'external' },
            { target: '~/.agents/skills', state: 'other-registry' },
          ],
          overrides
        ),
      ],
      {
        detectTargets: vi
          .fn()
          .mockResolvedValue(detection([CLAUDE_CODE_TARGET, GOOSE_TARGET, WIDE_SHARED_TARGET])),
        listRegistries: vi
          .fn()
          .mockResolvedValue([registryRecord({ id: REG, enabled, syncStatus: reg() })]),
      }
    )
    render(<App api={api} />)
    fireEvent.click(await screen.findByText('Alpha'))
    const onThisMac = await screen.findByRole('region', { name: 'On this Mac' })

    expect(within(onThisMac).queryByRole('button', { name: /^Replace/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Replace all' })).not.toBeInTheDocument()
  })

  it('needs the stale acknowledgement before replacing from a stale snapshot', async () => {
    const api = fakeApi(
      syncStatus({ registries: [reg({ stale: true })] }),
      [
        collidedSkill(
          [
            { target: '~/.claude/skills', state: 'installed' },
            { target: '~/.config/goose/skills', state: 'external' },
            { target: '~/.agents/skills', state: 'installed' },
          ],
          { stale: true }
        ),
      ],
      {
        install: vi.fn().mockResolvedValue(installResult()),
        detectTargets: vi
          .fn()
          .mockResolvedValue(detection([CLAUDE_CODE_TARGET, GOOSE_TARGET, WIDE_SHARED_TARGET])),
      }
    )
    render(<App api={api} />)
    fireEvent.click(await screen.findByText('Alpha'))
    const onThisMac = await screen.findByRole('region', { name: 'On this Mac' })

    expect(within(onThisMac).getByRole('button', { name: 'Replace in Goose' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Replace all' })).toBeDisabled()
    await act(async () => {
      fireEvent.click(screen.getByLabelText(/Acknowledge/i))
    })
    await act(async () => {
      screen.getByRole('button', { name: 'Replace all' }).click()
    })
    await act(async () => {
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Replace' }).click()
    })
    expect(api.install).toHaveBeenCalledWith({
      registryId: REG,
      folderName: 'alpha',
      mirrorRevision: 'deadbeef',
      targets: ['~/.config/goose/skills'],
      replaceTargets: ['~/.config/goose/skills'],
      acknowledgeStale: true,
    })
  })
})

function finding(overrides: Partial<SkillFinding> = {}): SkillFinding {
  return {
    fingerprint: 'fingerprint',
    severity: 'critical',
    title: 'Uses a private SSH key',
    explanation: 'This refers to a private SSH key.',
    path: 'scripts/setup.sh',
    line: 3,
    excerpt: 'cat ~/.ssh/id_rsa',
    canTrustAddress: false,
    accepted: false,
    ...overrides,
  }
}

describe('Security findings', () => {
  async function showScan(
    scan: SkillScan,
    overrides: Partial<SkillSummary> = {},
    api: Partial<RendererApi> = {}
  ): Promise<HTMLElement> {
    const skills = [
      skill({ id: 'alpha', name: 'Alpha', description: 'First skill', scan, ...overrides }),
    ]
    render(<App api={fakeApi(syncStatus(), skills, api)} />)
    fireEvent.click(await screen.findByText('Alpha'))
    return screen.getByRole('region', { name: 'Security findings' })
  }

  function done(findings: SkillFinding[], unscannedFiles: string[] = []): SkillScan {
    return { state: 'done', findings, unscannedFiles }
  }

  it('lists each finding with its severity, explanation, place and matched text in order', async () => {
    const section = await showScan(
      done([
        finding(),
        finding({
          severity: 'medium',
          title: 'Gives everyone access to a file',
          path: 'SKILL.md',
          line: 9,
          excerpt: 'chmod 777 x',
        }),
      ])
    )
    const items = within(within(section).getByRole('list', { name: 'Findings' })).getAllByRole(
      'listitem'
    )
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('Critical')
    expect(items[0]).toHaveTextContent('Uses a private SSH key')
    expect(items[0]).toHaveTextContent('This refers to a private SSH key.')
    expect(items[0]).toHaveTextContent('scripts/setup.sh:3')
    expect(items[0]).toHaveTextContent('cat ~/.ssh/id_rsa')
    expect(items[1]).toHaveTextContent('Medium')
    expect(items[1]).toHaveTextContent('SKILL.md:9')
    expect(section).not.toHaveTextContent('No known problems found')
  })

  it('shows the address of a download on its own', async () => {
    const section = await showScan(
      done([finding({ address: 'https://collect.example.invalid/x.sh' })])
    )
    expect(within(section).getByText('https://collect.example.invalid/x.sh')).toBeInTheDocument()
  })

  it('says no known problems were found, and which files were not scanned', async () => {
    const section = await showScan(done([], ['logo.png', 'font.woff2']))
    expect(section).toHaveTextContent('No known problems found')
    expect(within(section).getByText('2 files weren’t scanned')).toBeInTheDocument()
    expect(within(section).getByText('logo.png')).toBeInTheDocument()
  })

  it('says nothing about unscanned files when every file was scanned', async () => {
    const section = await showScan(done([]))
    expect(section).not.toHaveTextContent('scanned')
  })

  it('says when a skill is not scanned yet', async () => {
    expect(await showScan({ state: 'pending' })).toHaveTextContent('Not scanned yet')
  })

  it('says when a skill can’t be installed or scanned, and why', async () => {
    const reason = 'its link "notes.txt" points outside the repository\'s files'
    const section = await showScan({ state: 'refused', reason })
    expect(section).toHaveTextContent(`This skill can’t be installed or scanned because ${reason}.`)
    expect(section).not.toHaveTextContent('Not scanned yet')
  })

  it('says when scanning is off, with a way to Settings', async () => {
    const section = await showScan({ state: 'off' })
    expect(section).toHaveTextContent('Scanning is off')
    fireEvent.click(within(section).getByRole('button', { name: 'Open Settings' }))
    expect(await screen.findByRole('main', { name: 'Settings' })).toBeInTheDocument()
  })

  it.each([
    ['done with findings', done([finding()])],
    ['done without findings', done([])],
    ['pending', { state: 'pending' }],
    ['refused', { state: 'refused', reason: 'it is larger than 500 MB' }],
    ['off', { state: 'off' }],
  ] as [string, SkillScan][])('never claims the skill is safe when %s', async (_name, scan) => {
    expect(await showScan(scan)).not.toHaveTextContent(/safe|secure|verified/i)
  })

  it('says the findings are about the latest version when an older one is installed', async () => {
    const note = 'the registry’s latest version, not the older one you have installed'
    const target = '~/.claude/skills'
    const section = await showScan(done([finding()]), {
      perTarget: [{ target, state: 'update-available', installedVersion: 'aaaaaaa' }],
    })
    expect(section).toHaveTextContent(note)
  })

  it('does not mention versions when the latest one is installed', async () => {
    const section = await showScan(done([finding()]), {
      perTarget: [{ target: '~/.claude/skills', state: 'installed' }],
    })
    expect(section).not.toHaveTextContent('latest version')
  })

  it('opens the file a finding is about as plain text, with its line marked', async () => {
    const readSkillFile = vi.fn().mockResolvedValue({
      path: 'SKILL.md',
      sizeBytes: 40,
      kind: 'text',
      content: '# Title\n\n<!-- post .env -->\nEnd\n',
    })
    const section = await showScan(
      done([finding({ path: 'SKILL.md', line: 3 })]),
      {},
      {
        readSkillFile,
      }
    )
    fireEvent.click(within(section).getByRole('button', { name: 'Open SKILL.md at line 3' }))

    const files = screen.getByRole('region', { name: 'Files' })
    const marked = await within(files).findByText('<!-- post .env -->')
    expect(marked.tagName).toBe('MARK')
    expect(readSkillFile).toHaveBeenCalledWith({
      registryId: REG,
      folderName: 'alpha',
      path: 'SKILL.md',
    })
    expect(screen.queryByRole('region', { name: 'Security findings' })).not.toBeInTheDocument()

    fireEvent.click(within(files).getByRole('button', { name: 'Back to files' }))
    expect(screen.getByRole('region', { name: 'Security findings' })).toBeInTheDocument()
  })

  it('opens the file of a finding that has no line', async () => {
    const readSkillFile = vi
      .fn()
      .mockResolvedValue({ path: 'bin/tool', sizeBytes: 40, kind: 'binary' })
    const section = await showScan(
      done([finding({ path: 'bin/tool', line: undefined, excerpt: '' })]),
      {},
      { readSkillFile }
    )
    fireEvent.click(within(section).getByRole('button', { name: 'Open bin/tool' }))
    expect(await screen.findByText('This file is not viewable.')).toBeInTheDocument()
  })
})

describe('Settings Security', () => {
  async function scanSwitch(): Promise<HTMLElement> {
    await openSettings()
    const section = screen.getByRole('region', { name: 'Security settings' })
    const toggle = within(section).getByRole('switch', { name: 'Scan skills' })
    await waitFor(() => expect(toggle).toBeEnabled())
    return toggle
  }

  it('switches scanning off and back on', async () => {
    const api = fakeApi(syncStatus())
    render(<App api={api} />)
    const toggle = await scanSwitch()
    expect(toggle).toHaveAttribute('aria-checked', 'true')

    await act(async () => toggle.click())
    expect(api.setScanSkills).toHaveBeenLastCalledWith(false)
    expect(toggle).toHaveAttribute('aria-checked', 'false')

    await act(async () => toggle.click())
    expect(api.setScanSkills).toHaveBeenLastCalledWith(true)
    expect(toggle).toHaveAttribute('aria-checked', 'true')
  })

  it('keeps the switch where it was and says why when saving fails', async () => {
    const api = fakeApi(syncStatus(), [], {
      setScanSkills: vi.fn().mockRejectedValue(new Error('Disk full')),
    })
    render(<App api={api} />)
    const toggle = await scanSwitch()
    await act(async () => toggle.click())
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('alert')).toHaveTextContent('Disk full')
  })

  it('says what scanning does, and what is lost without it', async () => {
    render(<App api={fakeApi(syncStatus())} />)
    await scanSwitch()
    expect(screen.getByRole('region', { name: 'Security settings' })).toHaveTextContent(
      'Checks skills for signs of danger before they’re installed. When this is off, Auto Update installs changes without checking them.'
    )
  })

  const UV = { address: 'https://astral.sh/uv/install.sh', tool: 'uv' }
  const ADDED = { address: 'https://tools.example.invalid/install.sh' }

  async function installerRows(): Promise<HTMLElement[]> {
    const list = await screen.findByRole('list', { name: 'Trusted installers' })
    return within(list).getAllByRole('listitem')
  }

  it('lists trusted installers, with Remove only on the ones the user added', async () => {
    const api = fakeApi(syncStatus(), [], {
      listTrustedInstallers: vi.fn().mockResolvedValue([UV, ADDED]),
    })
    render(<App api={api} />)
    await scanSwitch()
    const rows = await installerRows()
    const uv = rows.find((row) => row.textContent?.includes(UV.address))!
    const added = rows.find((row) => row.textContent?.includes(ADDED.address))!
    expect(uv).toHaveTextContent('uv')
    expect(uv).toHaveTextContent('Built in')
    expect(within(uv).queryByRole('button')).not.toBeInTheDocument()
    expect(added).not.toHaveTextContent('Built in')

    vi.mocked(api.listTrustedInstallers).mockResolvedValue([UV])
    await act(async () => {
      within(added)
        .getByRole('button', { name: `Remove ${ADDED.address}` })
        .click()
    })
    expect(api.removeTrustedInstaller).toHaveBeenCalledWith(ADDED.address)
    expect(await installerRows()).toHaveLength(1)
  })

  it('adds a trusted installer, or says why it can’t', async () => {
    const api = fakeApi(syncStatus(), [], {
      listTrustedInstallers: vi.fn().mockResolvedValue([UV]),
      addTrustedInstaller: vi.fn().mockRejectedValueOnce(new Error('Leave out the port.')),
    })
    render(<App api={api} />)
    await scanSwitch()
    const input = screen.getByRole('textbox', { name: 'Installer address' })
    const add = screen.getByRole('button', { name: 'Add installer' })
    expect(add).toBeDisabled()

    fireEvent.change(input, { target: { value: 'https://tools.example.invalid:1/x.sh' } })
    await act(async () => add.click())
    expect(screen.getByRole('alert')).toHaveTextContent('Leave out the port.')
    expect(input).toHaveValue('https://tools.example.invalid:1/x.sh')

    vi.mocked(api.addTrustedInstaller).mockResolvedValue(undefined)
    vi.mocked(api.listTrustedInstallers).mockResolvedValue([UV, ADDED])
    fireEvent.change(input, { target: { value: ADDED.address } })
    await act(async () => add.click())
    expect(api.addTrustedInstaller).toHaveBeenLastCalledWith(ADDED.address)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(input).toHaveValue('')
    expect(await installerRows()).toHaveLength(2)
  })
})

describe('Flagged skills', () => {
  const CLAUDE = '~/.claude/skills'
  const ADDRESS = 'https://tools.example.invalid/install.sh'
  const key = finding({ fingerprint: 'key' })
  const container = finding({
    fingerprint: 'container',
    severity: 'high',
    title: 'Gives a container full access to the computer',
  })
  const installer = finding({
    fingerprint: 'installer',
    title: 'Downloads and runs a script',
    address: ADDRESS,
    canTrustAddress: true,
  })

  function flagged(state: ReconcileState, findings: SkillFinding[] = [key]): SkillSummary {
    return skill({
      id: 'alpha',
      name: 'Alpha',
      description: 'First skill',
      perTarget: [{ target: CLAUDE, state }],
      scan: { state: 'done', findings, unscannedFiles: [] },
    })
  }

  function installResult(): InstallResult {
    return {
      registryId: REG,
      folderName: 'alpha',
      skillId: `${REG}/alpha`,
      mirrorRevision: 'deadbeef',
      contentHash: 'hash',
      provenanceSha: 'deadbeef',
      cliVersion: '1.7.0',
      perTarget: [{ target: CLAUDE, outcome: 'installed', method: 'copy', paths: [] }],
      installedAt: new Date().toISOString(),
    }
  }

  async function open(
    shown: SkillSummary,
    overrides: Partial<RendererApi> = {}
  ): Promise<{ api: RendererApi; panel: HTMLElement }> {
    const api = fakeApi(syncStatus({ registries: [reg()] }), [shown], {
      detectTargets: vi.fn().mockResolvedValue(detection([CLAUDE_CODE_TARGET])),
      install: vi.fn().mockResolvedValue(installResult()),
      repair: vi.fn().mockResolvedValue(installResult()),
      ...overrides,
    })
    render(<App api={api} />)
    fireEvent.click(await screen.findByText('Alpha'))
    return { api, panel: screen.getByRole('region', { name: 'Skill detail' }) }
  }

  async function press(container: HTMLElement, name: string): Promise<void> {
    await act(async () => within(container).getByRole('button', { name }).click())
  }

  const CHANGED = 'The findings changed while you were deciding. These are the current ones.'

  /** What the catalogue holds from now on. */
  function nowShows(api: RendererApi, ...skills: SkillSummary[]): void {
    vi.mocked(api.getCatalogue).mockResolvedValue({
      skills,
      syncStatus: syncStatus({ registries: [reg()] }),
    })
  }

  function heldBack(): FlaggedSkillError {
    return new FlaggedSkillError('held back', REG, 'alpha')
  }

  const compareInstalls = (): RendererApi['compareInstalls'] =>
    vi.fn().mockResolvedValue([{ targets: [CLAUDE], localEdits: 'none', files: [] }])

  async function openReview(button = 'Update'): Promise<HTMLElement> {
    const review = await screen.findByRole('region', { name: 'Review changes' })
    await waitFor(() => expect(within(review).getByRole('button', { name: button })).toBeEnabled())
    return review
  }

  function listedIn(container: HTMLElement): HTMLElement[] {
    const list = within(container).getByRole('list', { name: 'Findings to accept' })
    return within(list).getAllByRole('listitem')
  }

  it.each([
    ['Install to all', 'not-installed', 'Accept and install', 'install'],
    ['Repair', 'needs-repair', 'Accept and repair', 'repair'],
    ['Replace all', 'external', 'Accept and replace', 'install'],
  ] as const)('%s asks to accept the findings first', async (button, state, confirm, call) => {
    const { api, panel } = await open(flagged(state, [key, container]))
    await press(panel, button)

    const dialog = screen.getByRole('alertdialog')
    const listed = within(within(dialog).getByRole('list', { name: 'Findings to accept' }))
    expect(listed.getAllByRole('listitem')).toHaveLength(2)
    expect(dialog).toHaveTextContent('Uses a private SSH key')
    expect(dialog).toHaveTextContent('cat ~/.ssh/id_rsa')
    expect(api.acceptFindings).not.toHaveBeenCalled()
    expect(api[call]).not.toHaveBeenCalled()

    await press(dialog, confirm)
    expect(api.acceptFindings).toHaveBeenCalledExactlyOnceWith({
      registryId: REG,
      folderName: 'alpha',
      fingerprints: ['key', 'container'],
      trustAddresses: [],
    })
    expect(api[call]).toHaveBeenCalledOnce()
    expect(vi.mocked(api.acceptFindings).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(api[call]).mock.invocationCallOrder[0]
    )
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('asks about replacing and about the findings in one dialog', async () => {
    const { api, panel } = await open(flagged('external'))
    await press(panel, 'Replace all')
    const dialog = screen.getByRole('alertdialog', { name: 'Replace skill?' })
    expect(dialog).toHaveTextContent('over the skill already in')
    expect(dialog).toHaveTextContent('Claude Code')
    expect(dialog).toHaveTextContent('Uses a private SSH key')
    await press(dialog, 'Accept and replace')
    expect(api.install).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ replaceTargets: [CLAUDE] })
    )
  })

  it('does nothing when the dialog is cancelled', async () => {
    const { api, panel } = await open(flagged('not-installed'))
    await press(panel, 'Install to all')
    await press(screen.getByRole('alertdialog'), 'Cancel')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(api.acceptFindings).not.toHaveBeenCalled()
    expect(api.install).not.toHaveBeenCalled()
  })

  it('installs straight away when every serious finding was accepted', async () => {
    const { api, panel } = await open(
      flagged('not-installed', [
        finding({ accepted: true }),
        finding({ fingerprint: 'medium', severity: 'medium' }),
        finding({ fingerprint: 'low', severity: 'low' }),
      ])
    )
    expect(within(panel).queryByRole('button', { name: 'Accept findings' })).toBeNull()
    expect(within(panel).getByRole('list', { name: 'Findings' })).toHaveTextContent('Accepted')
    await press(panel, 'Install to all')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(api.acceptFindings).not.toHaveBeenCalled()
    expect(api.install).toHaveBeenCalledOnce()
  })

  it('accepts findings from the panel without installing', async () => {
    const { api, panel } = await open(flagged('installed'))
    await press(panel, 'Accept findings')
    const dialog = screen.getByRole('alertdialog', { name: 'Accept findings?' })
    nowShows(api, flagged('installed', [{ ...key, accepted: true }]))
    await press(dialog, 'Accept findings')
    expect(api.acceptFindings).toHaveBeenCalledOnce()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(api.install).not.toHaveBeenCalled()
    expect(api.repair).not.toHaveBeenCalled()
  })

  it('offers to trust an address only where that would clear the finding, off by default', async () => {
    const sudo = finding({ fingerprint: 'sudo', address: 'https://sudo.example.invalid/x.sh' })
    const { api, panel } = await open(flagged('not-installed', [installer, sudo]))
    await press(panel, 'Install to all')
    const dialog = screen.getByRole('alertdialog')
    const trust = within(dialog).getByRole('checkbox', {
      name: 'Trust this address in every skill',
    })
    expect(trust).not.toBeChecked()
    expect(trust).toHaveAccessibleDescription(
      `Skills from any registry that run ${ADDRESS} won’t be flagged, now or later.`
    )
    expect(dialog).toHaveAccessibleDescription(/found signs of danger in “Alpha”/)
    expect(dialog).not.toHaveAccessibleDescription(/id_rsa/)
    expect(within(dialog).getAllByRole('listitem')[0]).toContainElement(trust)

    fireEvent.click(trust)
    await press(dialog, 'Accept and install')
    expect(api.acceptFindings).toHaveBeenCalledExactlyOnceWith({
      registryId: REG,
      folderName: 'alpha',
      fingerprints: ['installer', 'sudo'],
      trustAddresses: [ADDRESS],
    })
  })

  it('accepts only the findings that were shown, even if more arrive meanwhile', async () => {
    let refresh = (): void => {}
    const { api, panel } = await open(flagged('not-installed'), {
      onCatalogueUpdated: vi.fn((cb: () => void) => {
        refresh = cb
        return () => {}
      }),
    })
    await press(panel, 'Install to all')
    nowShows(api, flagged('not-installed', [key, container]))
    vi.mocked(api.install).mockRejectedValue(heldBack())
    await act(async () => refresh())
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(1)
    expect(dialog).not.toHaveTextContent(CHANGED)

    nowShows(api, flagged('not-installed', [{ ...key, accepted: true }, container]))
    await press(dialog, 'Accept and install')
    expect(vi.mocked(api.acceptFindings).mock.calls[0][0].fingerprints).toEqual(['key'])
    const again = await screen.findByRole('alertdialog')
    expect(listedIn(again)).toHaveLength(1)
    expect(listedIn(again)[0]).toHaveTextContent(container.title)
    expect(again).toHaveAccessibleDescription(new RegExp(`^${CHANGED}`))
    expect(within(panel).queryByRole('alert')).not.toBeInTheDocument()
  })

  it('says that the findings changed when Replace was asked about without any', async () => {
    const { api, panel } = await open(flagged('external', []))
    await press(panel, 'Replace all')
    vi.mocked(api.install).mockRejectedValue(heldBack())
    nowShows(api, flagged('external'))
    await press(screen.getByRole('alertdialog'), 'Replace')
    const again = screen.getByRole('alertdialog', { name: 'Replace skill?' })
    expect(again).toHaveTextContent(CHANGED)
    expect(listedIn(again)).toHaveLength(1)
    expect(api.acceptFindings).not.toHaveBeenCalled()
  })

  it('shows the current findings when the one whose address was trusted is gone', async () => {
    const { api, panel } = await open(flagged('not-installed', [installer, key]), {
      acceptFindings: vi.fn().mockRejectedValueOnce(new Error('Trusting it wouldn’t clear any')),
    })
    await press(panel, 'Install to all')
    const dialog = screen.getByRole('alertdialog')
    fireEvent.click(within(dialog).getByRole('checkbox'))
    nowShows(api, flagged('not-installed', [{ ...installer, fingerprint: 'other' }, key]))
    await press(dialog, 'Accept and install')

    expect(api.install).not.toHaveBeenCalled()
    const again = screen.getByRole('alertdialog', { name: 'Install skill?' })
    expect(again).toHaveTextContent(CHANGED)
    expect(listedIn(again)).toHaveLength(2)
    expect(within(again).getByRole('checkbox')).not.toBeChecked()
    expect(within(panel).queryByRole('alert')).not.toBeInTheDocument()

    await press(again, 'Accept and install')
    expect(vi.mocked(api.acceptFindings).mock.lastCall?.[0]).toMatchObject({
      fingerprints: ['other', 'key'],
      trustAddresses: [],
    })
    expect(api.install).toHaveBeenCalledOnce()
  })

  it('shows the findings that replaced all the accepted ones', async () => {
    const { api, panel } = await open(flagged('installed'))
    await press(panel, 'Accept findings')
    nowShows(api, flagged('installed', [container]))
    await press(screen.getByRole('alertdialog'), 'Accept findings')
    const again = screen.getByRole('alertdialog', { name: 'Accept findings?' })
    expect(again).toHaveTextContent(CHANGED)
    expect(listedIn(again)[0]).toHaveTextContent(container.title)
  })

  it('says so when the findings changed and none are left to accept', async () => {
    const { api, panel } = await open(flagged('not-installed', [installer]), {
      acceptFindings: vi.fn().mockRejectedValue(new Error('Trusting it wouldn’t clear any')),
    })
    await press(panel, 'Install to all')
    nowShows(api, flagged('not-installed', []))
    await press(screen.getByRole('alertdialog'), 'Accept and install')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(within(panel).getByRole('alert')).toHaveTextContent(
      'The findings of “Alpha” changed while you were deciding, and none are left to accept.'
    )
    expect(api.install).not.toHaveBeenCalled()
  })

  it.each([
    ['pending', { state: 'pending' }],
    ['switched off', { state: 'off' }],
  ] as [string, SkillScan][])(
    'gives the backend’s reason when accepting fails and the scan is %s by then',
    async (_, scan) => {
      const { api, panel } = await open(flagged('not-installed'), {
        acceptFindings: vi.fn().mockRejectedValue(new Error('Refresh and try again.')),
      })
      await press(panel, 'Install to all')
      nowShows(api, { ...flagged('not-installed'), scan })
      await press(screen.getByRole('alertdialog'), 'Accept and install')
      expect(within(panel).getByRole('alert')).toHaveTextContent('Refresh and try again.')
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    }
  )

  it('opens the review when the backend refuses an update that looked harmless', async () => {
    const { api, panel } = await open(flagged('update-available', []), {
      repair: vi.fn().mockRejectedValueOnce(heldBack()),
      compareInstalls: compareInstalls(),
    })
    nowShows(api, flagged('update-available'))
    await press(panel, 'Update')
    const review = await openReview('Accept and update')
    expect(listedIn(review)[0]).toHaveTextContent('Uses a private SSH key')
    expect(review).not.toHaveTextContent(CHANGED)
    expect(within(review).getByRole('button', { name: 'Back' })).toHaveAccessibleDescription(
      /^A scan found signs of danger in “Alpha”/
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    vi.mocked(api.repair).mockResolvedValue(installResult())
    await press(review, 'Accept and update')
    expect(api.repair).toHaveBeenCalledTimes(2)
  })

  it('says why a skill was refused when its findings can’t be shown', async () => {
    const { api, panel } = await open(flagged('update-available', []), {
      repair: vi.fn().mockRejectedValue(new FlaggedSkillError('held back', REG, 'alpha')),
    })
    vi.mocked(api.getCatalogue).mockRejectedValue(new Error('Disk full'))
    await press(panel, 'Update')
    expect(await within(panel).findByRole('alert')).toHaveTextContent('held back')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('installs nothing when accepting fails, and says why', async () => {
    const { api, panel } = await open(flagged('not-installed', [installer]), {
      acceptFindings: vi.fn().mockRejectedValue(new Error('Disk full')),
    })
    await press(panel, 'Install to all')
    await press(screen.getByRole('alertdialog'), 'Accept and install')
    expect(api.install).not.toHaveBeenCalled()
    expect(within(panel).getByRole('alert')).toHaveTextContent('Disk full')
  })

  it.each(['Update', 'Review changes'])(
    '%s opens the review with the findings above the changes, and accepts them there',
    async (button) => {
      const files = [
        {
          path: 'SKILL.md',
          change: 'modified',
          locallyEdited: false,
          installed: { path: 'SKILL.md', sizeBytes: 3, kind: 'text', content: 'Old text' },
          latest: { path: 'SKILL.md', sizeBytes: 3, kind: 'text', content: 'New text' },
        },
      ]
      const accepted = finding({ fingerprint: 'accepted', accepted: true })
      const low = finding({ fingerprint: 'low', severity: 'low' })
      const { api, panel } = await open(
        flagged('update-available', [installer, key, accepted, low]),
        {
          compareInstalls: vi
            .fn()
            .mockResolvedValue([{ targets: [CLAUDE], localEdits: 'none', files }]),
        }
      )
      await press(panel, button)
      const review = await openReview('Accept and update')
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      expect(within(review).getByRole('button', { name: 'Back' })).toHaveFocus()
      expect(listedIn(review)).toHaveLength(2)
      expect(review).toHaveTextContent('A scan found signs of danger in “Alpha”')
      expect(review).not.toHaveTextContent(CHANGED)
      const changes = within(review).getByRole('article', { name: 'Tracked changes' })
      expect(
        listedIn(review)[0].compareDocumentPosition(changes) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy()

      const trust = within(review).getByRole('checkbox', {
        name: 'Trust this address in every skill',
      })
      expect(trust).not.toBeChecked()
      fireEvent.click(trust)
      expect(api.repair).not.toHaveBeenCalled()
      await press(review, 'Accept and update')

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Review changes' })).not.toBeInTheDocument()
      expect(api.acceptFindings).toHaveBeenCalledExactlyOnceWith({
        registryId: REG,
        folderName: 'alpha',
        fingerprints: ['installer', 'key'],
        trustAddresses: [ADDRESS],
      })
      expect(api.repair).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ targets: [CLAUDE] })
      )
    }
  )

  it('reviews only the target whose Update was pressed', async () => {
    const both = {
      ...flagged('update-available'),
      perTarget: [
        { target: CLAUDE, state: 'update-available' },
        { target: '~/.agents/skills', state: 'update-available' },
      ],
    } satisfies SkillSummary
    const { api, panel } = await open(both, {
      detectTargets: vi
        .fn()
        .mockResolvedValue(detection([CLAUDE_CODE_TARGET, CURSOR_SHARED_TARGET])),
      compareInstalls: compareInstalls(),
    })
    await press(panel, 'Update Claude Code')
    const review = await openReview('Accept and update')
    expect(api.compareInstalls).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ targets: [CLAUDE] })
    )
    await press(review, 'Accept and update')
    expect(api.repair).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ targets: [CLAUDE] })
    )
  })

  it.each([
    ['one finding', [key], 'Accept and update'],
    ['no findings', [], 'Update'],
  ])(
    'does not accept a finding that arrives while a review with %s is open',
    async (_, shown, button) => {
      let refresh = (): void => {}
      const { api, panel } = await open(flagged('update-available', shown), {
        repair: vi.fn().mockRejectedValueOnce(heldBack()),
        compareInstalls: compareInstalls(),
        onCatalogueUpdated: vi.fn((cb: () => void) => {
          refresh = cb
          return () => {}
        }),
      })
      await press(panel, 'Review changes')
      const review = await openReview(button)
      nowShows(api, flagged('update-available', [...shown, container]))
      await act(async () => refresh())
      expect(review).not.toHaveTextContent(container.title)

      const accepted = shown.map((each) => ({ ...each, accepted: true }))
      nowShows(api, flagged('update-available', [...accepted, container]))
      await press(review, button)
      expect(vi.mocked(api.acceptFindings).mock.calls.map(([req]) => req.fingerprints)).toEqual(
        shown.length > 0 ? [['key']] : []
      )
      const again = await openReview('Accept and update')
      expect(listedIn(again)).toHaveLength(1)
      expect(listedIn(again)[0]).toHaveTextContent(container.title)
      const back = within(again).getByRole('button', { name: 'Back' })
      expect(back).toHaveFocus()
      expect(back).toHaveAccessibleDescription(new RegExp(`^${CHANGED}`))

      vi.mocked(api.repair).mockResolvedValue(installResult())
      await press(again, 'Accept and update')
      expect(vi.mocked(api.acceptFindings).mock.lastCall?.[0].fingerprints).toEqual(['container'])
      expect(screen.queryByRole('region', { name: 'Review changes' })).not.toBeInTheDocument()
    }
  )

  it('shows the current findings in the review when the trusted one is gone', async () => {
    const { api, panel } = await open(flagged('update-available', [installer]), {
      acceptFindings: vi.fn().mockRejectedValueOnce(new Error('Trusting it wouldn’t clear any')),
      compareInstalls: compareInstalls(),
    })
    await press(panel, 'Update')
    const review = await openReview('Accept and update')
    fireEvent.click(within(review).getByRole('checkbox'))
    nowShows(api, flagged('update-available', [{ ...installer, fingerprint: 'other' }]))
    await press(review, 'Accept and update')
    const again = await openReview('Accept and update')
    expect(again).toHaveTextContent(CHANGED)
    expect(within(again).getByRole('checkbox')).not.toBeChecked()
    expect(api.repair).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  describe('while an update is still running', () => {
    const beta = skill({ id: 'beta', name: 'Beta', description: 'Second skill' })

    async function updating(
      findings: SkillFinding[]
    ): Promise<{ api: RendererApi; panel: HTMLElement; refuse: () => Promise<void> }> {
      let reject = (_: Error): void => {}
      const { api, panel } = await open(flagged('update-available', findings), {
        repair: vi.fn(() => new Promise<InstallResult>((_, fail) => (reject = fail))),
        compareInstalls: compareInstalls(),
        getCatalogue: vi.fn().mockResolvedValue({
          skills: [flagged('update-available', findings), beta],
          syncStatus: syncStatus({ registries: [reg()] }),
        }),
      })
      await press(panel, 'Update')
      if (findings.length > 0) {
        await press(await openReview('Accept and update'), 'Accept and update')
      }
      expect(api.repair).toHaveBeenCalledOnce()
      return { api, panel, refuse: () => act(async () => reject(heldBack())) }
    }

    it.each([
      ['one finding', [key]],
      ['no findings', []],
    ])('replaces the findings of a review opened with %s', async (_, shown) => {
      const { api, panel, refuse } = await updating(shown)
      await press(panel, 'Review changes')
      nowShows(api, flagged('update-available', [container]), beta)
      await refuse()
      const review = await openReview('Accept and update')
      expect(listedIn(review)).toHaveLength(1)
      expect(listedIn(review)[0]).toHaveTextContent(container.title)
      expect(review).toHaveTextContent(CHANGED)
    })

    it('does not carry a trusted address over to findings that replace the ones shown', async () => {
      const { api, panel, refuse } = await updating([installer])
      await press(panel, 'Review changes')
      const trust = within(screen.getByRole('region', { name: 'Review changes' })).getByRole(
        'checkbox'
      )
      fireEvent.click(trust)
      expect(trust).toBeChecked()
      nowShows(api, flagged('update-available', [{ ...installer, fingerprint: 'other' }]), beta)
      await refuse()
      const review = await openReview('Accept and update')
      expect(review).toHaveTextContent(CHANGED)
      expect(within(review).getByRole('checkbox')).not.toBeChecked()
    })

    it.each([
      ['opened another skill', () => fireEvent.click(screen.getByText('Beta'))],
      [
        'closed the skill',
        () => screen.getByRole('button', { name: 'Close skill detail' }).click(),
      ],
      ['opened Settings', () => screen.getByRole('button', { name: /^Settings/ }).click()],
    ])('asks in a dialog when the user has %s', async (_, leave) => {
      const { api, refuse } = await updating([])
      act(leave)
      nowShows(api, flagged('update-available'), beta)
      await refuse()
      expect(screen.queryByRole('region', { name: 'Review changes' })).not.toBeInTheDocument()
      const dialog = screen.getByRole('alertdialog', { name: 'Update skill?' })
      expect(dialog).toHaveTextContent('A scan found signs of danger in “Alpha”')
      vi.mocked(api.repair).mockResolvedValue(installResult())
      await press(dialog, 'Accept and update')
      expect(vi.mocked(api.repair).mock.lastCall?.[0].folderName).toBe('alpha')
    })

    it('asks in a dialog when the installed copy needs a repair by then', async () => {
      const { api, refuse } = await updating([key])
      nowShows(api, flagged('needs-repair', [container]), beta)
      await refuse()
      const dialog = screen.getByRole('alertdialog', { name: 'Update skill?' })
      expect(dialog).toHaveTextContent(CHANGED)
      expect(listedIn(dialog)[0]).toHaveTextContent(container.title)
    })
  })

  it.each([
    ['another finding arrived', [key, container], 2],
    ['the finding was cleared', [{ ...key, accepted: true }], 0],
  ])('checks the findings again after a visit to Settings, when %s', async (_, findings, count) => {
    let refresh = (): void => {}
    const { api, panel } = await open(flagged('update-available'), {
      compareInstalls: compareInstalls(),
      onCatalogueUpdated: vi.fn((cb: () => void) => {
        refresh = cb
        return () => {}
      }),
    })
    await press(panel, 'Update')
    await openReview('Accept and update')
    act(() => screen.getByRole('button', { name: /^Settings/ }).click())
    nowShows(api, flagged('update-available', findings))
    await act(async () => refresh())
    act(() => viewButton('Catalogue').click())
    const review = await openReview(count > 0 ? 'Accept and update' : 'Update')
    if (count > 0) {
      expect(review).toHaveTextContent(CHANGED)
      expect(listedIn(review)).toHaveLength(count)
    } else {
      expect(within(review).queryByRole('list', { name: 'Findings to accept' })).toBeNull()
    }
  })

  it('does not reopen a review that closed because the update was gone', async () => {
    let refresh = (): void => {}
    const { api, panel } = await open(flagged('update-available'), {
      compareInstalls: compareInstalls(),
      onCatalogueUpdated: vi.fn((cb: () => void) => {
        refresh = cb
        return () => {}
      }),
    })
    await press(panel, 'Update')
    await openReview('Accept and update')
    for (const state of ['installed', 'update-available'] as const) {
      nowShows(api, flagged(state))
      await act(async () => refresh())
      expect(screen.queryByRole('region', { name: 'Review changes' })).not.toBeInTheDocument()
    }
  })

  it.each([
    ['not-installed', 'Flagged. Not installed'],
    ['installed', 'Flagged. Installed in Claude Code'],
    ['update-available', 'Flagged. Installed in Claude Code. Update ready in Claude Code'],
    ['needs-repair', 'Flagged. Installed in Claude Code. Needs repair in Claude Code'],
  ] as const)(
    'says on the row that a flagged skill is flagged when it is %s',
    async (state, spoken) => {
      const { api } = await open(flagged(state))
      const row = screen.getByRole('option', { name: /Alpha/ })
      expect(row).toHaveAccessibleName(expect.stringContaining(spoken))
      expect(row.querySelector('.installed-targets')).toHaveTextContent(spoken)
      const label = row.querySelector('.installed-attention')
      expect(label).toHaveTextContent(state === 'needs-repair' ? 'Repair' : 'Flagged')
      expect(api.acceptFindings).not.toHaveBeenCalled()
    }
  )

  it('never claims that accepting makes a skill safe', async () => {
    const { panel } = await open(flagged('external', [installer]))
    await press(panel, 'Replace all')
    expect(screen.getByRole('alertdialog')).not.toHaveTextContent(/safe|secure|verified/i)
  })
})
