import {
  FlaggedSkillError,
  MAX_REGISTRY_NAME_LENGTH,
  skillId,
  type AcceptFindingsRequest,
  type AddRegistryRequest,
  type AppUpdateState,
  type AutoUpdateResult,
  type CatalogueSnapshot,
  type InstallRequest,
  type InstallResult,
  type PerTargetState,
  type ReconcileReport,
  type RegistryMenuRequest,
  type RegistryMenuAction,
  type RegistryRecord,
  type RegistrySource,
  type RegistrySyncStatus,
  type RendererApi,
  type Severity,
  type SkillFinding,
  type SkillScan,
  type SkillSummary,
  type SyncFailureReason,
  type SyncStatus,
  type TrustedInstaller,
  type UninstallRequest,
  type UninstallResult,
  type Unsubscribe,
  type UpdateRegistryRequest,
} from '../../../shared/ipc'
import { canonicalizeRegistryUrl } from '../../../shared/registryUrl'
import { shortSha } from '../../../shared/shortSha'
import { holdsBack, isFlagged as isFlaggedSkill } from '../findings'
import { compareFakeInstalls } from './compareFakeInstalls'
import type { FakeRemote, FakeRemoteVersion, FakeSkill, Seed } from './seeds'

/** The parts of the app that open native UI; demo mode supplies HTML stand-ins. */
export interface FakeNativeUi {
  showRegistryMenu(req: RegistryMenuRequest): Promise<RegistryMenuAction | null>
  chooseRegistryFolder(): Promise<string | null>
}

export interface FakeBackendOptions {
  /** Delay before each call resolves, in milliseconds. */
  latencyMs?: number
  /** How long a Registry sync stays in `syncing`, in milliseconds. */
  syncMs?: number
  /** The current time as ISO-8601. */
  now?: () => string
  nativeUi?: FakeNativeUi
}

const DEFAULT_LATENCY_MS = 120
const DEFAULT_SYNC_MS = 900
const FAKE_CLI_VERSION = '1.5.15'

/** A few of the backend's built-in Trusted Installers. */
const BUILT_IN_INSTALLERS: Required<TrustedInstaller>[] = [
  { tool: 'Claude Code', address: 'https://claude.ai/install.sh' },
  { tool: 'Claude Code', address: 'https://claude.ai/install.ps1' },
  { tool: 'uv', address: 'https://astral.sh/uv/install.sh' },
  { tool: 'Rust', address: 'https://sh.rustup.rs' },
]

/** The form in which a typed address is trusted; throws the backend's reason when it can't be. */
function trustedForm(typed: string): string {
  const address = typed.trim()
  if (!/^https:\/\//i.test(address)) {
    throw new Error('Enter a full address that starts with https://.')
  }
  const [, site, path] = /^.{8}([^/?#]*)(.*)$/su.exec(address)!
  if (address.includes('*')) throw new Error('Enter one exact address, without a wildcard.')
  if (site.includes('@')) throw new Error('Leave out the user name and the “@”.')
  if (site.includes(':') && !site.includes('[')) throw new Error('Leave out the port.')
  if (/[?#]/.test(path)) throw new Error('Leave out everything from the “?” or “#” on.')
  if (!/^[\w.~%+@:/-]*$/.test(path)) {
    throw new Error('Enter one address, without spaces or special characters.')
  }
  const url = URL.parse(address)
  if (!url || !/^[a-z0-9.-]+$/.test(url.host)) throw new Error('This address doesn’t name a site.')
  const plain = url.pathname === '/' ? url.origin : url.href
  const builtIn = BUILT_IN_INSTALLERS.find((installer) => installer.address === plain)
  if (builtIn) throw new Error(`The official ${builtIn.tool} installer is already trusted.`)
  return plain
}

const SEVERITY_ORDER: Severity[] = ['critical', 'high', 'medium', 'low']

interface Marker {
  status: 'never' | 'synced' | 'failed'
  lastSyncedAt: string | null
  revision?: string
  reason?: SyncFailureReason
  stale: boolean
}

interface FakeRegistry {
  id: string
  source: RegistrySource
  url: string
  canonicalKey: string
  branch: string
  enabled: boolean
  autoUpdate: boolean
  githubOwner: string | null
  githubRepo: string | null
  colour: string | null
  name: string | null
  removed: boolean
  syncing: boolean
  marker: Marker
  snapshot: FakeSkill[]
}

interface FakeInstall {
  registryId: string
  folderName: string
  target: string
  provenanceSha: string
  files: FakeSkill['files']
  installedAt: string
}

interface Canonical {
  source: RegistrySource
  url: string
  key: string
  githubOwner: string | null
  githubRepo: string | null
}

/**
 * The app's own URL rules (`canonicalizeRegistryUrl`), with a local path's `~` expanded to the
 * seed's home and trailing slashes dropped, as the backend does for folders.
 */
function canonicalize(input: string, home: string): Canonical {
  const canonical = canonicalizeRegistryUrl(input)
  if (canonical.source === 'local') {
    const trimmed = input.trim()
    const path = trimmed.startsWith('~') ? `${home}${trimmed.slice(1)}` : trimmed
    const url = path.replace(/\/+$/, '')
    return { source: 'local', url, key: `local:${url}`, githubOwner: null, githubRepo: null }
  }
  return {
    source: 'git',
    url: canonical.url,
    key: canonical.canonicalKey,
    githubOwner: canonical.githubOwner,
    githubRepo: canonical.githubRepo,
  }
}

function automaticName(registry: FakeRegistry, home: string): string {
  if (registry.source === 'local') {
    return registry.url.startsWith(`${home}/`)
      ? `~/${registry.url.slice(home.length + 1)}`
      : registry.url
  }
  if (registry.githubOwner && registry.githubRepo) {
    return `${registry.githubOwner}/${registry.githubRepo}`
  }
  try {
    const parsed = new URL(registry.url)
    return `${parsed.host}${parsed.pathname.replace(/\/+$/, '')}`
  } catch {
    return registry.url
  }
}

function aggregate(registries: RegistrySyncStatus[]): SyncStatus {
  if (registries.length === 0) return { phase: 'synced', lastSyncedAt: null, registries }
  const lastSyncedAt =
    registries
      .map((registry) => registry.lastSyncedAt)
      .filter((at): at is string => at !== null)
      .sort()
      .at(-1) ?? null
  const visibleSkillCount = registries.reduce(
    (total, registry) => total + (registry.visibleSkillCount ?? 0),
    0
  )
  const failed = registries.filter((registry) => registry.phase === 'failed')
  const base = { lastSyncedAt, visibleSkillCount, registries }
  if (registries.some((registry) => registry.phase === 'syncing')) {
    return { phase: 'syncing', ...base }
  }
  if (failed.length === 0) return { phase: 'synced', ...base }
  if (failed.length < registries.length) return { phase: 'partial', ...base }
  const reason = failed[0].reason
  return failed.every((registry) => registry.reason === reason)
    ? { phase: 'failed', reason, ...base }
    : { phase: 'failed', ...base }
}

/**
 * An in-memory RendererApi that behaves like the Rust backend as far as the UI can see:
 * calls change state, later calls see the change, and events fire in the backend's order.
 */
export function createFakeBackend(seed: Seed, options: FakeBackendOptions = {}): RendererApi {
  const latencyMs = options.latencyMs ?? DEFAULT_LATENCY_MS
  const syncMs = options.syncMs ?? (latencyMs === 0 ? 0 : DEFAULT_SYNC_MS)
  const now = options.now ?? (() => new Date().toISOString())
  const nativeUi = options.nativeUi

  const registries: FakeRegistry[] = []
  const installs: FakeInstall[] = []
  let appearance = { ...seed.appearance }
  let appUpdate: AppUpdateState = seed.appUpdate
  let autoDownload = true
  let startAtLogin = false
  let syncConcurrency = 4
  let scanSkills = true
  const scannedVersions = new Set<string>()
  /** Accepted fingerprints by Skill id. */
  const accepted = new Map<string, Set<string>>()
  const trusted = new Set<string>()
  let generatedIds = 0
  const syncsByRemote = new Map<FakeRemote, number>()

  const statusListeners = new Set<(status: SyncStatus) => void>()
  const catalogueListeners = new Set<() => void>()
  const autoUpdateListeners = new Set<(result: AutoUpdateResult) => void>()
  const appUpdateListeners = new Set<(state: AppUpdateState) => void>()

  function wait(ms: number): Promise<void> {
    return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve()
  }

  function listen<T>(listeners: Set<T>, cb: T): Unsubscribe {
    listeners.add(cb)
    return () => {
      listeners.delete(cb)
    }
  }

  function remoteFor(key: string): FakeRemote | undefined {
    return seed.remotes.find((remote) => canonicalize(remote.url, seed.home).key === key)
  }

  /** What the next sync of `remote` sees: its first version, then each of `later` in turn. */
  function nextVersion(remote: FakeRemote): FakeRemoteVersion {
    const versions = [{ revision: remote.revision, skills: remote.skills }, ...(remote.later ?? [])]
    const synced = syncsByRemote.get(remote) ?? 0
    syncsByRemote.set(remote, synced + 1)
    return versions[Math.min(synced, versions.length - 1)]
  }

  function nextId(): string {
    generatedIds += 1
    return `00000000-0000-4000-8000-${String(generatedIds).padStart(12, '0')}`
  }

  function registryStatus(registry: FakeRegistry): RegistrySyncStatus {
    const { marker } = registry
    const status: RegistrySyncStatus = {
      registryId: registry.id,
      phase: registry.syncing ? 'syncing' : marker.status === 'failed' ? 'failed' : 'synced',
      lastSyncedAt: marker.lastSyncedAt,
    }
    if (registry.source === 'local') status.folderPath = registry.url
    if (marker.status === 'failed') status.reason = marker.reason
    if (marker.revision) status.revision = marker.revision
    if (marker.lastSyncedAt) status.visibleSkillCount = registry.snapshot.length
    if (marker.stale) status.stale = true
    return status
  }

  function syncStatus(): SyncStatus {
    return aggregate(
      registries.filter((r) => r.enabled && !r.removed).map((r) => registryStatus(r))
    )
  }

  function emitStatus(): void {
    const status = syncStatus()
    for (const cb of statusListeners) cb(status)
  }

  function catalogueUpdated(): void {
    for (const cb of catalogueListeners) cb()
  }

  function setAppUpdate(state: AppUpdateState): void {
    appUpdate = state
    for (const cb of appUpdateListeners) cb(state)
  }

  function toRecord(registry: FakeRegistry): RegistryRecord {
    return {
      source: registry.source,
      automaticName: automaticName(registry, seed.home),
      id: registry.id,
      url: registry.url,
      branch: registry.branch,
      enabled: registry.enabled,
      autoUpdate: registry.autoUpdate,
      githubOwner: registry.githubOwner,
      githubRepo: registry.githubRepo,
      colour: registry.colour,
      name: registry.name,
      syncStatus: registryStatus(registry),
    }
  }

  function label(registry: FakeRegistry): string {
    return registry.name ?? automaticName(registry, seed.home)
  }

  function liveRegistry(id: string): FakeRegistry {
    const registry = registries.find((r) => r.id === id && !r.removed)
    if (!registry) throw new Error(`Registry "${id}" is not configured`)
    return registry
  }

  function installsOf(registryId: string, folderName?: string): FakeInstall[] {
    return installs.filter(
      (install) =>
        install.registryId === registryId &&
        (folderName === undefined || install.folderName === folderName)
    )
  }

  function perTarget(registry: FakeRegistry, skill: FakeSkill): PerTargetState[] {
    return seed.targets
      .filter((target) => target.visible)
      .map((target) => {
        const install = installs.find(
          (i) =>
            i.registryId === registry.id &&
            i.folderName === skill.folderName &&
            i.target === target.id
        )
        if (!install) return { target: target.id, state: 'not-installed' }
        return {
          target: target.id,
          state: install.provenanceSha === skill.provenanceSha ? 'installed' : 'update-available',
          installedVersion: shortSha(install.provenanceSha),
        }
      })
  }

  function versionKey(registry: FakeRegistry, skill: FakeSkill): string {
    return `${skillId(registry.id, skill.folderName)}@${skill.provenanceSha}`
  }

  function scanSnapshot(registry: FakeRegistry): void {
    if (!scanSkills) return
    for (const skill of registry.snapshot) scannedVersions.add(versionKey(registry, skill))
  }

  function scanOf(registry: FakeRegistry, skill: FakeSkill): SkillScan {
    if (!scanSkills) return { state: 'off' }
    if (!scannedVersions.has(versionKey(registry, skill))) return { state: 'pending' }
    return { state: 'done', findings: shownFindings(registry, skill), unscannedFiles: [] }
  }

  /** What a scan finds, with what the user accepted and trusts applied. */
  function shownFindings(registry: FakeRegistry, skill: FakeSkill): SkillFinding[] {
    const inSkill = accepted.get(skillId(registry.id, skill.folderName))
    const shown = (skill.findings ?? []).map((finding): SkillFinding =>
      finding.canTrustAddress && finding.address && trusted.has(finding.address)
        ? {
            ...finding,
            severity: 'low',
            explanation: 'Runs an installer you trust.',
            canTrustAddress: false,
          }
        : { ...finding, accepted: inSkill?.has(finding.fingerprint) ?? false }
    )
    return shown.sort(
      (a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity)
    )
  }

  /** Scans the Skill if that is still to do, as the backend does before an install. */
  function isFlagged(registry: FakeRegistry, skill: FakeSkill): boolean {
    if (!scanSkills) return false
    scannedVersions.add(versionKey(registry, skill))
    return isFlaggedSkill({ scan: scanOf(registry, skill) })
  }

  async function acceptFindings(req: AcceptFindingsRequest): Promise<void> {
    await wait(latencyMs)
    const registry = liveRegistry(req.registryId)
    const skill = findSkill(req.registryId, req.folderName)
    if (!skill || !scannedVersions.has(versionKey(registry, skill))) {
      throw new Error('This skill has no findings to accept. Refresh and try again.')
    }
    const named = shownFindings(registry, skill).filter((finding) =>
      req.fingerprints.includes(finding.fingerprint)
    )
    const trusts = ({ canTrustAddress, address }: SkillFinding): boolean =>
      canTrustAddress && address !== undefined && req.trustAddresses.includes(address)
    for (const address of req.trustAddresses) {
      if (!named.some((finding) => trusts(finding) && finding.address === address)) {
        throw new Error(
          `Trusting ${address} wouldn’t clear any of these findings, so nothing was saved.`
        )
      }
    }
    req.trustAddresses.forEach((address) => trusted.add(address))
    const id = skillId(req.registryId, req.folderName)
    const inSkill = accepted.get(id) ?? new Set()
    named
      .filter((finding) => holdsBack(finding) && !trusts(finding))
      .forEach((finding) => inSkill.add(finding.fingerprint))
    accepted.set(id, inSkill)
    catalogueUpdated()
  }

  async function scanEnabledRegistries(): Promise<void> {
    for (const registry of registries.filter((r) => r.enabled && !r.removed)) {
      await wait(syncMs)
      scanSnapshot(registry)
      catalogueUpdated()
    }
  }

  function catalogue(): CatalogueSnapshot {
    const rows = registries
      .flatMap((registry) => registry.snapshot.map((skill) => ({ registry, skill })))
      .sort(
        (a, b) =>
          a.skill.name.localeCompare(b.skill.name, undefined, { sensitivity: 'base' }) ||
          a.registry.id.localeCompare(b.registry.id)
      )
    const included = rows.flatMap(({ registry, skill }) => {
      const installed = installsOf(registry.id, skill.folderName).length > 0
      if (registry.removed) return installed ? [{ registry, skill, available: false }] : []
      if (!registry.enabled) return installed ? [{ registry, skill, available: false }] : []
      return [{ registry, skill, available: true }]
    })
    const folderCounts = new Map<string, number>()
    for (const { skill, available } of included) {
      if (available)
        folderCounts.set(skill.folderName, (folderCounts.get(skill.folderName) ?? 0) + 1)
    }
    const skills: SkillSummary[] = included.map(({ registry, skill, available }) => ({
      registryId: registry.id,
      folderName: skill.folderName,
      id: skillId(registry.id, skill.folderName),
      name: skill.name,
      description: skill.description,
      registryLabel: label(registry),
      conflict: available && (folderCounts.get(skill.folderName) ?? 0) > 1,
      stale: registry.marker.stale,
      orphaned: registry.removed,
      latestVersion: shortSha(skill.provenanceSha),
      updatedAt: skill.updatedAt,
      softDeleted: false,
      perTarget: perTarget(registry, skill),
      scan: scanOf(registry, skill),
    }))
    return { skills, syncStatus: syncStatus() }
  }

  function applyAutoUpdates(registry: FakeRegistry): void {
    if (!registry.enabled || !registry.autoUpdate || registry.removed) return
    const result: AutoUpdateResult = {
      registryId: registry.id,
      registryLabel: label(registry),
      updated: [],
      failed: [],
      held: [],
    }
    for (const skill of registry.snapshot) {
      const stale = installsOf(registry.id, skill.folderName).filter(
        (install) => install.provenanceSha !== skill.provenanceSha
      )
      if (stale.length === 0) continue
      if (isFlagged(registry, skill)) {
        result.held.push({ folderName: skill.folderName, name: skill.name })
        continue
      }
      for (const install of stale) {
        install.provenanceSha = skill.provenanceSha
        install.files = skill.files
      }
      result.updated.push({
        folderName: skill.folderName,
        name: skill.name,
        targets: stale.map((install) => install.target),
      })
    }
    if (result.updated.length === 0 && result.held.length === 0) return
    for (const cb of autoUpdateListeners) cb(result)
    catalogueUpdated()
  }

  async function sync(registry: FakeRegistry): Promise<RegistrySyncStatus> {
    registry.syncing = true
    emitStatus()
    await wait(syncMs)
    const remote = remoteFor(registry.canonicalKey)
    if (remote) {
      const version = nextVersion(remote)
      registry.marker = {
        status: 'synced',
        lastSyncedAt: now(),
        revision: version.revision,
        stale: false,
      }
      registry.snapshot = version.skills
      scanSnapshot(registry)
    } else {
      registry.marker = {
        ...registry.marker,
        status: 'failed',
        reason: registry.source === 'local' ? 'folder-not-found' : 'access-required',
        stale: registry.marker.lastSyncedAt !== null,
      }
    }
    registry.syncing = false
    if (remote) applyAutoUpdates(registry)
    return registryStatus(registry)
  }

  function forgetIfExhausted(registry: FakeRegistry): void {
    if (!registry.removed || installsOf(registry.id).length > 0) return
    registries.splice(registries.indexOf(registry), 1)
    for (const skill of registry.snapshot) accepted.delete(skillId(registry.id, skill.folderName))
  }

  function newRegistry(canonical: Canonical, id: string, branch: string): FakeRegistry {
    return {
      id,
      source: canonical.source,
      url: canonical.url,
      canonicalKey: canonical.key,
      branch,
      enabled: true,
      autoUpdate: false,
      githubOwner: canonical.githubOwner,
      githubRepo: canonical.githubRepo,
      colour: null,
      name: null,
      removed: false,
      syncing: false,
      marker: { status: 'never', lastSyncedAt: null, stale: false },
      snapshot: [],
    }
  }

  for (const seeded of seed.registries) {
    const canonical = canonicalize(seeded.url, seed.home)
    const remote = remoteFor(canonical.key)
    if (!remote) throw new Error(`Seed registry ${seeded.url} has no remote`)
    const registry = newRegistry(canonical, remote.registryId, remote.branch)
    const version = nextVersion(remote)
    registry.name = seeded.name ?? null
    registry.colour = seeded.colour?.toLowerCase() ?? null
    registry.enabled = seeded.enabled ?? true
    registry.autoUpdate = seeded.autoUpdate ?? false
    registry.marker = {
      status: 'synced',
      lastSyncedAt: seeded.lastSyncedAt,
      revision: version.revision,
      stale: false,
    }
    registry.snapshot = version.skills
    scanSnapshot(registry)
    registries.push(registry)
  }
  for (const seeded of seed.installs) {
    const registry = registries.find((r) => r.id === seeded.registryId)
    const skill = registry?.snapshot.find((s) => s.folderName === seeded.folderName)
    if (!skill) throw new Error(`Seed install ${seeded.registryId}/${seeded.folderName} is unknown`)
    for (const target of seeded.targets) {
      installs.push({
        registryId: seeded.registryId,
        folderName: seeded.folderName,
        target,
        provenanceSha: skill.provenanceSha,
        files: skill.files,
        installedAt: seeded.installedAt,
      })
    }
  }

  async function addRegistry(req: AddRegistryRequest): Promise<RegistryRecord> {
    await wait(latencyMs)
    const canonical = canonicalize(req.url, seed.home)
    const existing = registries.find((r) => r.canonicalKey === canonical.key && !r.removed)
    if (existing) {
      throw new Error(
        `A registry for ${label(existing)} is already configured (id ${existing.id}).`
      )
    }
    const remote = remoteFor(canonical.key)
    if (!remote && canonical.source === 'local') {
      throw new Error('Cannot open registry folder: No such file or directory (os error 2)')
    }
    const requestedBranch = req.branch?.trim()
    const branch =
      canonical.source === 'local' ? '' : requestedBranch || remote?.branch || undefined
    if (branch === undefined) {
      throw new Error('Could not detect the default branch; specify a branch for this registry.')
    }
    const registry = newRegistry(canonical, remote?.registryId ?? nextId(), branch)
    registry.enabled = req.enabled ?? true
    registries.push(registry)
    if (registry.enabled) await sync(registry)
    catalogueUpdated()
    emitStatus()
    return toRecord(registry)
  }

  async function updateRegistry(req: UpdateRegistryRequest): Promise<RegistryRecord> {
    await wait(latencyMs)
    const registry = liveRegistry(req.id)
    const wasEnabled = registry.enabled
    const hadAutoUpdate = registry.autoUpdate
    let urlOrBranchChanged = false
    if (req.url !== undefined && req.url.trim() !== registry.url) {
      const canonical = canonicalize(req.url, seed.home)
      const clash = registries.find(
        (r) => r.canonicalKey === canonical.key && !r.removed && r.id !== registry.id
      )
      if (clash) {
        throw new Error(`A registry for ${label(clash)} is already configured (id ${clash.id}).`)
      }
      registry.source = canonical.source
      registry.url = canonical.url
      registry.canonicalKey = canonical.key
      registry.githubOwner = canonical.githubOwner
      registry.githubRepo = canonical.githubRepo
      if (canonical.source === 'local') registry.branch = ''
      urlOrBranchChanged = true
    }
    const branch = req.branch?.trim()
    if (registry.source === 'git' && branch && branch !== registry.branch) {
      registry.branch = branch
      urlOrBranchChanged = true
    }
    if (req.colour !== undefined) {
      if (!/^#[0-9a-fA-F]{6}$/.test(req.colour)) {
        throw new Error(`"${req.colour}" is not a #rrggbb colour.`)
      }
      registry.colour = req.colour.toLowerCase()
    }
    if (req.name !== undefined) {
      const name = req.name.trim()
      if ([...name].length > MAX_REGISTRY_NAME_LENGTH) {
        throw new Error(`A registry name can be at most ${MAX_REGISTRY_NAME_LENGTH} characters.`)
      }
      registry.name = name === '' ? null : name
    }
    if (req.enabled !== undefined) registry.enabled = req.enabled
    if (req.autoUpdate !== undefined) registry.autoUpdate = req.autoUpdate
    const enabledFromDisabled = req.enabled === true && !wasEnabled
    const autoUpdateEnabled = req.autoUpdate === true && !hadAutoUpdate
    if (registry.enabled && (urlOrBranchChanged || enabledFromDisabled || autoUpdateEnabled)) {
      await sync(registry)
    }
    catalogueUpdated()
    emitStatus()
    return toRecord(registry)
  }

  async function install(req: InstallRequest): Promise<InstallResult> {
    await wait(latencyMs)
    const registry = registries.find((r) => r.id === req.registryId)
    const skill = registry?.snapshot.find((s) => s.folderName === req.folderName)
    if (!registry || !skill) throw new Error(`Skill ${req.registryId}/${req.folderName} not found`)
    if (isFlagged(registry, skill)) {
      catalogueUpdated()
      throw new FlaggedSkillError(
        `"${req.folderName}" is held back until you review its security findings.`,
        req.registryId,
        req.folderName
      )
    }
    const installedAt = now()
    for (const target of req.targets) {
      const existing = installs.find(
        (i) =>
          i.registryId === req.registryId && i.folderName === req.folderName && i.target === target
      )
      if (existing) {
        existing.provenanceSha = skill.provenanceSha
        existing.files = skill.files
        existing.installedAt = installedAt
      } else {
        installs.push({
          registryId: req.registryId,
          folderName: req.folderName,
          target,
          provenanceSha: skill.provenanceSha,
          files: skill.files,
          installedAt,
        })
      }
    }
    catalogueUpdated()
    return {
      registryId: req.registryId,
      folderName: req.folderName,
      skillId: skillId(req.registryId, req.folderName),
      mirrorRevision: req.mirrorRevision,
      contentHash: skill.provenanceSha,
      provenanceSha: skill.provenanceSha,
      cliVersion: FAKE_CLI_VERSION,
      perTarget: req.targets.map((target) => ({
        target,
        outcome: 'installed',
        method: 'symlink',
        paths: [`${target}/${req.folderName}`],
      })),
      installedAt,
    }
  }

  async function uninstall(req: UninstallRequest): Promise<UninstallResult> {
    await wait(latencyMs)
    const removed = req.targets.map((target) => {
      const index = installs.findIndex(
        (i) =>
          i.registryId === req.registryId && i.folderName === req.folderName && i.target === target
      )
      if (index === -1) return { target, outcome: 'skipped' as const, paths: [] }
      installs.splice(index, 1)
      return { target, outcome: 'installed' as const, paths: [`${target}/${req.folderName}`] }
    })
    const registry = registries.find((r) => r.id === req.registryId)
    if (registry) forgetIfExhausted(registry)
    catalogueUpdated()
    return {
      registryId: req.registryId,
      folderName: req.folderName,
      skillId: skillId(req.registryId, req.folderName),
      perTarget: removed,
    }
  }

  function reconcileReport(filter?: { registryId?: string; folderName?: string }): ReconcileReport {
    const entries = catalogue()
      .skills.filter(
        (skill) =>
          (filter?.registryId === undefined || skill.registryId === filter.registryId) &&
          (filter?.folderName === undefined || skill.folderName === filter.folderName)
      )
      .flatMap((skill) =>
        skill.perTarget.map((target) => ({
          registryId: skill.registryId,
          folderName: skill.folderName,
          skillId: skill.id,
          target: target.target,
          state: target.state,
          disk: [],
          lockAgrees: true,
        }))
      )
    return { scannedAt: now(), entries }
  }

  function findSkill(registryId: string, folderName: string): FakeSkill | undefined {
    return registries
      .find((r) => r.id === registryId)
      ?.snapshot.find((skill) => skill.folderName === folderName)
  }

  return {
    detectTargets: async () => {
      await wait(latencyMs)
      return { targets: seed.targets, agents: seed.agents }
    },
    install,
    repair: install,
    reconcile: async (req) => {
      await wait(latencyMs)
      return reconcileReport(req)
    },
    acceptFindings,
    uninstall,
    getCatalogue: async () => {
      await wait(latencyMs)
      return catalogue()
    },
    refresh: async () => {
      await wait(latencyMs)
      const statuses = await Promise.all(
        registries.filter((r) => r.enabled && !r.removed).map((r) => sync(r))
      )
      emitStatus()
      catalogueUpdated()
      return { registries: statuses }
    },
    getSyncStatus: async () => {
      await wait(latencyMs)
      return syncStatus()
    },
    listRegistries: async () => {
      await wait(latencyMs)
      return registries.filter((r) => !r.removed).map((r) => toRecord(r))
    },
    addRegistry,
    updateRegistry,
    removeRegistry: async (id) => {
      await wait(latencyMs)
      const registry = registries.find((r) => r.id === id)
      if (!registry) return
      registry.removed = true
      forgetIfExhausted(registry)
      catalogueUpdated()
      emitStatus()
    },
    syncRegistry: async (id) => {
      await wait(latencyMs)
      const registry = registries.find((r) => r.id === id)
      if (!registry) throw new Error(`Registry "${id}" is not configured`)
      if (!registry.enabled || registry.removed) return registryStatus(registry)
      const status = await sync(registry)
      catalogueUpdated()
      emitStatus()
      return status
    },
    listSkillFiles: async (req) => {
      await wait(latencyMs)
      const skill = findSkill(req.registryId, req.folderName)
      if (!skill) return { files: [], unavailable: 'missing' }
      return {
        files: skill.files.map((file) => ({
          path: file.path,
          sizeBytes: new TextEncoder().encode(file.content).length,
          viewable: true,
        })),
      }
    },
    readSkillFile: async (req) => {
      await wait(latencyMs)
      const file = findSkill(req.registryId, req.folderName)?.files.find((f) => f.path === req.path)
      if (!file) return { path: req.path, sizeBytes: 0, kind: 'missing' }
      return {
        path: file.path,
        sizeBytes: new TextEncoder().encode(file.content).length,
        kind: 'text',
        content: file.content,
      }
    },
    compareInstalls: async (req) => {
      await wait(latencyMs)
      const latest = findSkill(req.registryId, req.folderName)
      if (!latest) throw new Error(`Skill "${req.folderName}" is not in the catalogue`)
      const requested = req.targets.flatMap((target) =>
        installsOf(req.registryId, req.folderName).filter((install) => install.target === target)
      )
      return compareFakeInstalls(requested, latest.files)
    },
    showRegistryMenu: (req) => nativeUi?.showRegistryMenu(req) ?? Promise.resolve(null),
    chooseRegistryFolder: () => nativeUi?.chooseRegistryFolder() ?? Promise.resolve(null),
    getAppUpdateState: async () => appUpdate,
    checkAppUpdate: async () => {
      const currentVersion = appUpdate.currentVersion
      setAppUpdate({ kind: 'checking', currentVersion })
      await wait(latencyMs)
      setAppUpdate({
        kind: 'idle',
        currentVersion,
        lastCheck: { at: now(), result: 'up-to-date' },
      })
    },
    getStartAtLogin: async () => startAtLogin,
    setStartAtLogin: async (enabled) => {
      startAtLogin = enabled
    },
    getAutoDownloadAppUpdates: async () => autoDownload,
    setAutoDownloadAppUpdates: async (enabled) => {
      autoDownload = enabled
    },
    downloadAppUpdate: async () => {},
    restartForAppUpdate: async () => {},
    getAppearance: async () => appearance,
    setTheme: async (theme) => {
      appearance = { ...appearance, theme }
    },
    setFontSize: async (fontSize) => {
      appearance = { ...appearance, fontSize }
    },
    getSyncConcurrency: async () => syncConcurrency,
    setSyncConcurrency: async (concurrency) => {
      syncConcurrency = concurrency
    },
    getScanSkills: async () => scanSkills,
    setScanSkills: async (enabled) => {
      scanSkills = enabled
      catalogueUpdated()
      if (enabled) void scanEnabledRegistries()
    },
    listTrustedInstallers: async () => [
      ...BUILT_IN_INSTALLERS,
      ...[...trusted].sort().map((address) => ({ address })),
    ],
    addTrustedInstaller: async (typed) => {
      trusted.add(trustedForm(typed))
      catalogueUpdated()
    },
    removeTrustedInstaller: async (address) => {
      if (BUILT_IN_INSTALLERS.some((installer) => installer.address === address)) {
        throw new Error('A built-in installer can’t be removed.')
      }
      trusted.delete(address)
      catalogueUpdated()
    },
    onAppUpdateState: (cb) => listen(appUpdateListeners, cb),
    onSyncStatus: (cb) => listen(statusListeners, cb),
    onCatalogueUpdated: (cb) => listen(catalogueListeners, cb),
    onAutoUpdateResult: (cb) => listen(autoUpdateListeners, cb),
    onShowUpdates: () => () => undefined,
  }
}
