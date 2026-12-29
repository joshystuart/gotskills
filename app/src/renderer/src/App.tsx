import { useCallback, useEffect, useRef, useState, type FormEvent, type JSX } from 'react'
import {
  FlaggedSkillError,
  type AutoUpdateResult,
  type CatalogueSnapshot,
  type InstallRequest,
  type InstallResult,
  type InstallTargetId,
  type InstallTargetStatus,
  type RegistryMenuAction,
  type RegistryRecord,
  type RendererApi,
  type SkillFinding,
  type SkillSummary,
  type SupportedAgent,
  type SyncStatus,
} from '../../shared/ipc'
import { deriveInstallWork, runBulkInstall } from './bulkInstall'
import { deriveUninstallWork, runBulkUninstall } from './bulkUninstall'
import { runBulkUpdate } from './bulkUpdate'
import { AppearanceSettings } from './AppearanceSettings'
import { GeneralSettings } from './GeneralSettings'
import { findingsToAccept, isFlagged, sameFindings } from './findings'
import { applyFontSize } from './fontSize'
import { SecurityFindings } from './SecurityFindings'
import { SecuritySettings } from './SecuritySettings'
import { SyncSettings } from './SyncSettings'
import { AppUpdateSettings } from './AppUpdateSettings'
import { AppUpdateBanner } from './AppUpdateBanner'
import { useAppUpdate } from './useAppUpdate'
import { AutoUpdateNotice } from './AutoUpdateNotice'
import { CatalogueList } from './CatalogueList'
import { ConfirmDialog } from './ConfirmDialog'
import type { AddRegistrySource } from './AddRegistryRow'
import { SettingsView } from './SettingsView'
import { Sidebar } from './Sidebar'
import {
  SkillActionDialog,
  type PendingSkillAction,
  type SkillAction,
  type SkillActionRequest,
} from './SkillActionDialog'
import { SkillDetailPanel } from './SkillDetailPanel'
import { SkillFilesSection, type OpenFile } from './SkillFilesSection'
import {
  bannerMessage,
  conflictPeers,
  deriveUpdateWork,
  filterByRegistry,
  isInstalledLike,
  registryDotColour,
  registryRecordLabel,
  replaceTargetLabel,
  searchSkills,
  skillsInView,
  targetLabel,
  targetsInStates,
  viewLabel,
  type CatalogueView,
  type RegistryFilter,
} from './cataloguePresentation'
import {
  EMPTY_SELECTION,
  nextSelection,
  pruneSelection,
  type CatalogueSelection,
  type ClickModifiers,
} from './catalogueSelection'
import { SelectionBar, type SelectionPhase } from './SelectionBar'
import { Toolbar } from './Toolbar'
import { UpdateReview } from './UpdateReview'
import { UpdateAllRegion, type UpdateAllPhase } from './UpdateAllRegion'

interface AppProps {
  api: RendererApi
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** An open review of an update. */
interface OpenReview {
  skillId: string
  /** The targets to update; every one that is behind when absent. */
  targets?: InstallTargetId[]
  /** The findings to accept, as they were when the review opened. */
  findings: SkillFinding[]
  /** True when the user was already asked, and the findings have changed since. */
  findingsChanged: boolean
}

/** An earlier notice that only listed held skills says nothing that the next one doesn't. */
function isReplacedBy(earlier: AutoUpdateResult, next: AutoUpdateResult): boolean {
  return (
    earlier.registryId === next.registryId &&
    earlier.updated.length === 0 &&
    earlier.failed.length === 0
  )
}

export function App({ api }: AppProps): JSX.Element {
  const appUpdate = useAppUpdate(api)
  const [autoUpdateNotices, setAutoUpdateNotices] = useState<
    { id: number; result: AutoUpdateResult }[]
  >([])
  const nextAutoUpdateNoticeId = useRef(0)
  const [status, setStatus] = useState<SyncStatus | null>(null)
  const [skills, setSkills] = useState<SkillSummary[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [view, setView] = useState<CatalogueView>('all')
  const [registryFilter, setRegistryFilter] = useState<RegistryFilter>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [selection, setSelection] = useState<CatalogueSelection>(EMPTY_SELECTION)
  const [refreshing, setRefreshing] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  /** The Skill whose panel is on screen, kept live for an action that finishes late. */
  const openSkillIdRef = useRef<string | null>(null)
  openSkillIdRef.current = settingsOpen ? null : selectedId
  const [searchFocusRequest, setSearchFocusRequest] = useState(0)
  const [registries, setRegistries] = useState<RegistryRecord[]>([])
  const [addSource, setAddSource] = useState<AddRegistrySource | null>(null)
  const [addUrl, setAddUrl] = useState('')
  const [addBranch, setAddBranch] = useState('')
  const [addBusy, setAddBusy] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editUrl, setEditUrl] = useState('')
  const [editBranch, setEditBranch] = useState('')
  const [editName, setEditName] = useState('')
  const [branchWarn, setBranchWarn] = useState(false)
  const [registryBusy, setRegistryBusy] = useState(false)
  const [registryError, setRegistryError] = useState<string | null>(null)
  const [targets, setTargets] = useState<InstallTargetStatus[]>([])
  const [agents, setAgents] = useState<SupportedAgent[]>([])
  const [installing, setInstalling] = useState(false)
  const [installError, setInstallError] = useState<string | null>(null)
  const [lastInstall, setLastInstall] = useState<InstallResult | null>(null)
  const [acknowledgedStale, setAcknowledgedStale] = useState(false)
  const [pendingRemoval, setPendingRemoval] = useState<InstallTargetId[] | null>(null)
  const [pendingAction, setPendingAction] = useState<PendingSkillAction | null>(null)
  const [pendingRegistryRemoval, setPendingRegistryRemoval] = useState<RegistryRecord | null>(null)
  const [highlightedRegistryId, setHighlightedRegistryId] = useState<string | null>(null)
  const [openFile, setOpenFile] = useState<(OpenFile & { skillId: string }) | null>(null)
  const [review, setReview] = useState<OpenReview | null>(null)
  const [updateAllPhase, setUpdateAllPhase] = useState<UpdateAllPhase>({ kind: 'idle' })
  /**
   * The single run-level stale-Registry acknowledgement; deliberately one
   * per run, reset to off when the summary is dismissed.
   */
  const [runAcknowledgeStale, setRunAcknowledgeStale] = useState(false)
  const [runInFlight, setRunInFlight] = useState(false)
  const [installChips, setInstallChips] = useState<InstallTargetId[]>([])
  const [installPhase, setInstallPhase] = useState<SelectionPhase>({ kind: 'idle' })
  const [installAcknowledgeStale, setInstallAcknowledgeStale] = useState(false)
  const [installReplace, setInstallReplace] = useState(false)
  const [pendingBulkReplace, setPendingBulkReplace] = useState(false)
  const [pendingBulkUninstall, setPendingBulkUninstall] = useState(false)
  const searchRef = useRef<HTMLInputElement | null>(null)
  /**
   * Kept live so a bulk run always dispatches against the current sync
   * status, not a snapshot captured when the run started.
   */
  const statusRef = useRef<SyncStatus | null>(null)
  /**
   * Mirrors runInFlight for the onCatalogueUpdated subscription below, which
   * is registered once and would otherwise see a stale closure.
   */
  const runInFlightRef = useRef(false)
  /**
   * Set by the run region's Cancel control; the bulk loop checks it before
   * each dispatch, so the item in flight always runs to completion and no
   * Skill is left half-installed.
   */
  const cancelRunRef = useRef(false)

  /** Shows a fresh skill list and drops selected skills it no longer lists. */
  function applySkills(next: SkillSummary[]): void {
    setSkills(next)
    setSelection((current) =>
      pruneSelection(
        current,
        next.map((s) => s.id)
      )
    )
  }

  async function loadCatalogue(
    isCurrent: () => boolean = () => true
  ): Promise<CatalogueSnapshot | null> {
    const [snapshot, detected] = await Promise.all([api.getCatalogue(), api.detectTargets()])
    if (!isCurrent()) return null
    applySkills(snapshot.skills)
    setTargets(detected.targets)
    setAgents(detected.agents)
    return snapshot
  }

  useEffect(() => {
    let mounted = true

    async function pullCatalogue(): Promise<void> {
      const snapshot = await loadCatalogue(() => mounted)
      if (!snapshot) return
      setStatus((prev) => (prev?.phase === 'syncing' ? prev : snapshot.syncStatus))
    }

    void api.getSyncStatus().then((s) => {
      if (mounted) {
        statusRef.current = s
        setStatus(s)
      }
    })
    void pullCatalogue()
    void api.listRegistries().then((list) => {
      if (mounted) setRegistries(list)
    })

    const offStatus = api.onSyncStatus((s) => {
      if (!mounted) return
      statusRef.current = s
      setStatus(s)
    })
    const offCatalogue = api.onCatalogueUpdated(() => {
      if (runInFlightRef.current) return
      void pullCatalogue()
      void api.listRegistries().then((list) => {
        if (mounted) setRegistries(list)
      })
    })

    const offAutoUpdate = api.onAutoUpdateResult((result) => {
      if (!mounted) return
      const notice = { id: nextAutoUpdateNoticeId.current++, result }
      setAutoUpdateNotices((notices) => [
        notice,
        ...notices.filter(({ result: earlier }) => !isReplacedBy(earlier, result)),
      ])
    })

    return () => {
      mounted = false
      offStatus()
      offCatalogue()
      offAutoUpdate()
    }
  }, [api])

  useEffect(
    () =>
      api.onShowUpdates(() => {
        setSettingsOpen(false)
        setRegistryFilter('all')
        setSearchQuery('')
        setView('updates')
      }),
    [api]
  )

  useEffect(() => {
    void api
      .getAppearance()
      .then((appearance) => applyFontSize(appearance.fontSize))
      .catch(() => undefined)
  }, [api])

  useEffect(() => {
    setInstallError(null)
    setLastInstall(null)
    setPendingRemoval(null)
    setAcknowledgedStale(false)
    setOpenFile(null)
    setReview(null)
  }, [selectedId])

  useEffect(() => {
    if (
      registryFilter !== 'all' &&
      !registries.some((registry) => registry.id === registryFilter)
    ) {
      setRegistryFilter('all')
    }
  }, [registries, registryFilter])

  useEffect(() => {
    if (!selectedId) return
    const visible = searchSkills(
      filterByRegistry(skillsInView(skills, view), registryFilter),
      searchQuery
    )
    if (!visible.some((skill) => skill.id === selectedId)) {
      setSelectedId(null)
    }
  }, [selectedId, skills, view, registryFilter, searchQuery])

  async function onRefresh(): Promise<void> {
    setRefreshing(true)
    try {
      await api.refresh()
    } finally {
      setRefreshing(false)
    }
  }

  const openSettings = useCallback((): void => {
    setEditingId(null)
    setBranchWarn(false)
    resetAdd(null)
    setRegistryError(null)
    setSettingsOpen(true)
  }, [])

  const confirmOpen =
    pendingRemoval !== null ||
    pendingAction !== null ||
    pendingBulkReplace ||
    pendingBulkUninstall ||
    pendingRegistryRemoval !== null

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (!event.metaKey || confirmOpen) return
      if (event.key === ',') {
        event.preventDefault()
        openSettings()
      } else if (event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setSettingsOpen(false)
        setSearchFocusRequest((count) => count + 1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [openSettings, confirmOpen])

  useEffect(() => {
    setSelection(EMPTY_SELECTION)
  }, [view, searchQuery, registryFilter])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape' && !confirmOpen) setSelection(EMPTY_SELECTION)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [confirmOpen])

  useEffect(() => {
    if (searchFocusRequest > 0) searchRef.current?.focus()
  }, [searchFocusRequest])

  function selectView(next: CatalogueView): void {
    setView(next)
    setSettingsOpen(false)
  }

  function toggleRegistry(registryId: string): void {
    setRegistryFilter((current) => (current === registryId ? 'all' : registryId))
    setSettingsOpen(false)
  }

  useEffect(() => {
    if (!highlightedRegistryId) return
    const timer = setTimeout(() => setHighlightedRegistryId(null), 2000)
    return () => clearTimeout(timer)
  }, [highlightedRegistryId])

  function showRegistryInSettings(registry: RegistryRecord): void {
    openSettings()
    setHighlightedRegistryId(registry.id)
  }

  const [renamingRegistryId, setRenamingRegistryId] = useState<string | null>(null)

  async function onRegistryMenu(
    registry: RegistryRecord,
    position?: { x: number; y: number }
  ): Promise<void> {
    const action = await api.showRegistryMenu({
      registryId: registry.id,
      busy: registryBusy || status?.phase === 'syncing',
      ...(position ? { position } : {}),
    })
    const run: Record<RegistryMenuAction, (registry: RegistryRecord) => unknown> = {
      rename: (r) => setRenamingRegistryId(r.id),
      sync: onSyncRegistry,
      'toggle-enabled': onToggleEnabled,
      'toggle-auto-update': onToggleAutoUpdate,
      'show-settings': showRegistryInSettings,
      remove: setPendingRegistryRemoval,
    }
    if (action) await run[action](registry)
  }

  async function onRenameRegistry(registry: RegistryRecord, name: string): Promise<void> {
    await api.updateRegistry({ id: registry.id, name })
    setRenamingRegistryId(null)
    await refreshAfterRegistryChange()
  }

  /** Re-pull registries + catalogue after any Registry mutation. */
  async function refreshAfterRegistryChange(): Promise<void> {
    const [list, snapshot] = await Promise.all([api.listRegistries(), api.getCatalogue()])
    setRegistries(list)
    applySkills(snapshot.skills)
    setStatus(snapshot.syncStatus)
  }

  /** True when this Registry currently supplies at least one installed Skill. */
  function registrySuppliesInstalled(registryId: string): boolean {
    return skills.some((s) => s.registryId === registryId && isInstalledLike(s))
  }

  async function onAddRegistry(event: FormEvent): Promise<void> {
    event.preventDefault()
    const url = addUrl.trim()
    if (!url) return
    setAddBusy(true)
    setAddError(null)
    try {
      const branch = addBranch.trim()
      await api.addRegistry(branch ? { url, branch } : { url })
      resetAdd(null)
      await refreshAfterRegistryChange()
    } catch (err) {
      setAddError(errorMessage(err))
    } finally {
      setAddBusy(false)
    }
  }

  function resetAdd(source: AddRegistrySource | null, url = ''): void {
    setAddSource(source)
    setAddUrl(url)
    setAddBranch('')
    setAddError(null)
  }

  function startEdit(registry: RegistryRecord): void {
    setEditingId(registry.id)
    setEditUrl(registry.url)
    setEditBranch(registry.branch)
    setEditName(registry.name ?? '')
    setBranchWarn(false)
    setRegistryError(null)
  }

  function cancelEdit(): void {
    setEditingId(null)
    setBranchWarn(false)
  }

  async function commitEdit(registry: RegistryRecord): Promise<void> {
    setRegistryBusy(true)
    setRegistryError(null)
    try {
      await api.updateRegistry({
        id: registry.id,
        url: editUrl.trim(),
        branch: editBranch.trim(),
        name: editName.trim(),
      })
      setEditingId(null)
      setBranchWarn(false)
      await refreshAfterRegistryChange()
    } catch (err) {
      setRegistryError(errorMessage(err))
    } finally {
      setRegistryBusy(false)
    }
  }

  async function chooseRegistryFolder(
    setUrl: (url: string) => void,
    setError: (error: string | null) => void
  ): Promise<void> {
    try {
      const folder = await api.chooseRegistryFolder()
      if (folder !== null) setUrl(folder)
    } catch (error) {
      setError(errorMessage(error))
    }
  }

  function attemptEdit(event: FormEvent, registry: RegistryRecord): void {
    event.preventDefault()
    const branchChanged = editBranch.trim() !== registry.branch
    if (branchChanged && registrySuppliesInstalled(registry.id) && !branchWarn) {
      setBranchWarn(true)
      return
    }
    void commitEdit(registry)
  }

  async function onToggleEnabled(registry: RegistryRecord): Promise<void> {
    setRegistryBusy(true)
    setRegistryError(null)
    try {
      await api.updateRegistry({ id: registry.id, enabled: !registry.enabled })
      await refreshAfterRegistryChange()
    } catch (err) {
      setRegistryError(errorMessage(err))
    } finally {
      setRegistryBusy(false)
    }
  }

  async function onToggleAutoUpdate(registry: RegistryRecord): Promise<void> {
    setRegistryBusy(true)
    setRegistryError(null)
    try {
      await api.updateRegistry({ id: registry.id, autoUpdate: !registry.autoUpdate })
      await refreshAfterRegistryChange()
    } catch (err) {
      setRegistryError(errorMessage(err))
    } finally {
      setRegistryBusy(false)
    }
  }

  async function onChangeColour(registry: RegistryRecord, colour: string): Promise<void> {
    setRegistryError(null)
    try {
      await api.updateRegistry({ id: registry.id, colour })
      await refreshAfterRegistryChange()
    } catch (err) {
      setRegistryError(errorMessage(err))
    }
  }

  async function onSyncRegistry(registry: RegistryRecord): Promise<void> {
    setRegistryBusy(true)
    setRegistryError(null)
    try {
      await api.syncRegistry(registry.id)
      await refreshAfterRegistryChange()
    } catch (err) {
      setRegistryError(errorMessage(err))
    } finally {
      setRegistryBusy(false)
    }
  }

  async function onRemoveRegistry(registry: RegistryRecord): Promise<void> {
    setPendingRegistryRemoval(null)
    setRegistryBusy(true)
    setRegistryError(null)
    try {
      await api.removeRegistry(registry.id)
      if (editingId === registry.id) setEditingId(null)
      await refreshAfterRegistryChange()
    } catch (err) {
      setRegistryError(errorMessage(err))
    } finally {
      setRegistryBusy(false)
    }
  }

  const visibleTargets = targets.filter((t) => t.visible)
  const visibleTargetIds = visibleTargets.map((t) => t.id)
  const visibleSkills = searchSkills(
    filterByRegistry(skillsInView(skills, view), registryFilter),
    searchQuery
  )
  const selected = skills.find((s) => s.id === selectedId) ?? null
  const registriesById = new Map(registries.map((r) => [r.id, r]))

  /** Installed entries whose supplying Registry is disabled or removed (orphaned). */
  function isInstalledOnly(skill: SkillSummary): boolean {
    return skill.orphaned || registriesById.get(skill.registryId)?.enabled === false
  }

  const installedOnly = selected ? isInstalledOnly(selected) : false

  /** The synced HEAD revision for the Registry that supplies a skill. */
  function revisionFor(skill: SkillSummary): string | undefined {
    return status?.registries.find((r) => r.registryId === skill.registryId)?.revision
  }

  /** Live accessor for a Registry's current revision, for the bulk run. */
  function revisionForRegistry(registryId: string): string | undefined {
    return statusRef.current?.registries.find((r) => r.registryId === registryId)?.revision
  }

  function onRowClick(skillId: string, modifiers: ClickModifiers): void {
    const multi = modifiers.meta || modifiers.shift
    if (multi && runInFlight) return
    const next = nextSelection(
      selection,
      visibleSkills.map((s) => s.id),
      skillId,
      modifiers,
      selectedId
    )
    if (selection.ids.size === 0 && next.ids.size > 0) {
      setInstallChips(visibleTargetIds)
      setInstallAcknowledgeStale(false)
      setInstallReplace(false)
    }
    setSelection(next)
    setSelectedId(skillId)
  }

  const showSelectionBar = selection.ids.size >= 2 || installPhase.kind !== 'idle'
  const installWork = deriveInstallWork(
    skills.filter((s) => selection.ids.has(s.id)),
    visibleTargetIds.filter((id) => installChips.includes(id)),
    { acknowledgeStale: installAcknowledgeStale, replace: installReplace, isInstalledOnly, status }
  )

  const uninstallItems = deriveUninstallWork(
    skills.filter((s) => selection.ids.has(s.id)),
    visibleTargetIds.filter((id) => installChips.includes(id))
  )

  const bulkReplacements = installWork.items.flatMap((item) => {
    const skill = skills.find((s) => s.id === item.skillId)
    if (!skill) return []
    return item.replaceTargets.map((target) => ({
      key: `${item.skillId} ${target}`,
      text: `${item.name}: ${replaceTargetLabel(targets, skill, target)}`,
    }))
  })

  function toggleInstallChip(target: InstallTargetId): void {
    setInstallChips((chips) =>
      chips.includes(target) ? chips.filter((t) => t !== target) : [...chips, target]
    )
  }

  function onInstallSelection(): void {
    if (bulkReplacements.length > 0) setPendingBulkReplace(true)
    else void onRunInstallSelection()
  }

  async function onRunInstallSelection(): Promise<void> {
    setPendingBulkReplace(false)
    const work = installWork
    if (runInFlight || work.items.length === 0) return
    runInFlightRef.current = true
    cancelRunRef.current = false
    setRunInFlight(true)
    try {
      const result = await runBulkInstall({
        api,
        work,
        getRevision: revisionForRegistry,
        onProgress: (progress) => setInstallPhase({ kind: 'installing', ...progress }),
        isCancelled: () => cancelRunRef.current,
      })
      setInstallPhase({ kind: 'summary', ...result, disclosures: work.disclosures })
    } finally {
      runInFlightRef.current = false
      setRunInFlight(false)
      setSelection(EMPTY_SELECTION)
      await loadCatalogue()
    }
  }

  async function onRunUninstallSelection(): Promise<void> {
    setPendingBulkUninstall(false)
    const items = uninstallItems
    if (runInFlight || items.length === 0) return
    runInFlightRef.current = true
    cancelRunRef.current = false
    setRunInFlight(true)
    try {
      const result = await runBulkUninstall({
        api,
        items,
        onProgress: (progress) => setInstallPhase({ kind: 'uninstalling', ...progress }),
        isCancelled: () => cancelRunRef.current,
      })
      setInstallPhase({ kind: 'uninstall-summary', ...result })
    } finally {
      runInFlightRef.current = false
      setRunInFlight(false)
      setSelection(EMPTY_SELECTION)
      await loadCatalogue()
    }
  }

  function dismissInstallSummary(): void {
    setInstallPhase({ kind: 'idle' })
    setInstallAcknowledgeStale(false)
    setInstallReplace(false)
  }

  const updateAllWork = deriveUpdateWork(skills, status)
  const updateAllItems = updateAllWork.all

  async function onRunUpdateAll(): Promise<void> {
    if (runInFlight || updateAllItems.length === 0) return
    runInFlightRef.current = true
    cancelRunRef.current = false
    setRunInFlight(true)
    setUpdateAllPhase({ kind: 'refreshing' })
    try {
      const result = await runBulkUpdate({
        api,
        getRevision: revisionForRegistry,
        onProgress: (progress) => {
          setUpdateAllPhase({
            kind: 'updating',
            index: progress.index,
            total: progress.total,
            item: progress.item,
          })
        },
        isCancelled: () => cancelRunRef.current,
        acknowledgeStale: runAcknowledgeStale,
      })
      setUpdateAllPhase({
        kind: 'summary',
        updated: result.updated,
        failures: result.failures,
        heldBack: result.heldBack,
        needsReview: result.needsReview,
        cancelled: result.cancelled,
      })
    } catch (err) {
      setUpdateAllPhase({ kind: 'failed', reason: errorMessage(err) })
      setRunAcknowledgeStale(false)
    } finally {
      runInFlightRef.current = false
      setRunInFlight(false)
      await loadCatalogue()
    }
  }

  function cancelUpdateAll(): void {
    cancelRunRef.current = true
  }

  function dismissUpdateAllSummary(): void {
    setUpdateAllPhase({ kind: 'idle' })
    setRunAcknowledgeStale(false)
  }

  function buildInstallRequest(
    skill: SkillSummary,
    installTargets: InstallTargetId[],
    revision: string,
    replaceTargets: InstallTargetId[] = []
  ): InstallRequest {
    const req: InstallRequest = {
      registryId: skill.registryId,
      folderName: skill.folderName,
      targets: installTargets,
      mirrorRevision: revision,
    }
    if (skill.stale && acknowledgedStale) req.acknowledgeStale = true
    if (replaceTargets.length > 0) req.replaceTargets = replaceTargets
    return req
  }

  /** Start an action on the selected Skill, asking first when it replaces one or has findings. */
  function startAction(action: SkillAction, actionTargets: InstallTargetId[] = []): void {
    if (!selected || (action !== 'accept' && actionTargets.length === 0)) return
    const findings = findingsToAccept(selected.scan)
    const request = { action, skill: selected, targets: actionTargets, findings }
    if (findings.length > 0 || action === 'replace') ask(request, false)
    else void runAction(request)
  }

  /**
   * Show the user what they are asked to accept or replace: an update in its review, unless they
   * have left the Skill or it isn't behind any more, and anything else in a dialog.
   */
  function ask(request: SkillActionRequest, findingsChanged: boolean): void {
    const { action, skill, targets: actionTargets, findings } = request
    const behind = targetsInStates(skill, actionTargets, ['update-available'])
    if (action === 'update' && behind.length > 0 && openSkillIdRef.current === skill.id) {
      setReview((open) => ({
        skillId: skill.id,
        targets: actionTargets,
        findings,
        findingsChanged: findingsChanged || open !== null,
      }))
    } else {
      setPendingAction({ ...request, findingsChanged })
    }
  }

  async function onConfirmAction(
    confirmed: PendingSkillAction,
    trustAddresses: string[]
  ): Promise<void> {
    setPendingAction(null)
    await runAction(confirmed, { trustAddresses })
  }

  async function onConfirmReview(
    confirmed: SkillActionRequest,
    trustAddresses: string[]
  ): Promise<void> {
    setReview(null)
    await runAction(confirmed, { trustAddresses })
  }

  /**
   * Accept the findings the user was shown, if any, then do what they asked for. `answer` is absent
   * when there was nothing to ask them.
   */
  async function runAction(
    request: SkillActionRequest,
    answer?: { trustAddresses: string[] }
  ): Promise<void> {
    const { action, skill, targets: actionTargets, findings } = request
    const revision = revisionFor(skill)
    if (!revision && action !== 'accept') {
      setInstallError('Catalogue has no synced revision yet. Refresh and try again.')
      return
    }
    setInstalling(true)
    setInstallError(null)
    let accepted = findings.length === 0
    try {
      if (!accepted) {
        await api.acceptFindings({
          registryId: skill.registryId,
          folderName: skill.folderName,
          fingerprints: findings.map((finding) => finding.fingerprint),
          trustAddresses: answer?.trustAddresses ?? [],
        })
        accepted = true
      }
      if (revision && action !== 'accept') {
        const replaceTargets = action === 'replace' ? actionTargets : []
        const installRequest = buildInstallRequest(skill, actionTargets, revision, replaceTargets)
        const repairs = action === 'update' || action === 'repair'
        setLastInstall(
          repairs ? await api.repair(installRequest) : await api.install(installRequest)
        )
      }
      const snapshot = await loadCatalogue()
      const current = snapshot?.skills.find((s) => s.id === skill.id)
      if (action === 'accept' && current && isFlagged(current)) {
        ask({ ...request, skill: current, findings: findingsToAccept(current.scan) }, true)
      }
    } catch (err) {
      const mayBeFlagged = err instanceof FlaggedSkillError || findings.length > 0
      const outcome = mayBeFlagged ? await askAgain(request, answer !== undefined) : 'same'
      if (outcome === 'none-left' && !accepted) {
        setInstallError(
          `The findings of “${skill.name}” changed while you were deciding, and none are left to accept. Nothing was saved or installed.`
        )
      } else if (outcome !== 'asked') {
        setInstallError(errorMessage(err))
      }
    } finally {
      setInstalling(false)
    }
  }

  /**
   * After a refusal, show the findings the Skill has now if they aren't the ones the user was
   * shown, for the same action.
   */
  async function askAgain(
    request: SkillActionRequest,
    wasAsked: boolean
  ): Promise<'asked' | 'same' | 'none-left'> {
    const snapshot = await loadCatalogue().catch(() => null)
    const skill = snapshot?.skills.find((s) => s.id === request.skill.id)
    if (skill?.scan.state !== 'done') return 'same'
    const findings = findingsToAccept(skill.scan)
    if (findings.length === 0) return 'none-left'
    if (sameFindings(findings, request.findings)) return 'same'
    ask({ ...request, skill, findings }, wasAsked)
    return 'asked'
  }

  async function runUninstall(targetsToRemove: InstallTargetId[]): Promise<void> {
    if (!selected || targetsToRemove.length === 0) return
    setPendingRemoval(null)
    setInstalling(true)
    setInstallError(null)
    try {
      await api.uninstall({
        registryId: selected.registryId,
        folderName: selected.folderName,
        targets: targetsToRemove,
      })
      await loadCatalogue()
      const snapshot = await api.getCatalogue()
      if (!snapshot.skills.some((s) => s.id === selectedId)) {
        setSelectedId(null)
      }
    } catch (err) {
      setInstallError(errorMessage(err))
    } finally {
      setInstalling(false)
    }
  }

  const viewCounts: Record<CatalogueView, number> = {
    all: skillsInView(skills, 'all').length,
    installed: skillsInView(skills, 'installed').length,
    updates: skillsInView(skills, 'updates').length,
  }
  const registryCounts = new Map<string, number>()
  for (const skill of skills) {
    registryCounts.set(skill.registryId, (registryCounts.get(skill.registryId) ?? 0) + 1)
  }
  const selectedRegistry = registries.find((registry) => registry.id === registryFilter) ?? null
  const banner = status ? bannerMessage(status) : null
  const emptyMessage =
    status?.phase === 'syncing'
      ? 'Syncing catalogue…'
      : searchQuery.trim()
        ? 'No skills match your search.'
        : registryFilter !== 'all'
          ? 'No skills from this registry.'
          : status?.reason === 'empty' && view === 'all'
            ? 'No skills found — check the repo URL in Settings'
            : view === 'updates'
              ? 'No updates available.'
              : view === 'installed'
                ? 'No installed skills.'
                : 'No skills yet.'
  const busy =
    refreshing || registryBusy || installing || runInFlight || status?.phase === 'syncing'
  const restartDisabled = busy || addBusy
  const staleBlocked = !!selected?.stale && !acknowledgedStale
  const installDisabled =
    busy ||
    visibleTargetIds.length === 0 ||
    !(selected && revisionFor(selected)) ||
    !!selected?.softDeleted ||
    installedOnly ||
    staleBlocked
  const repairDisabled = busy || !(selected && revisionFor(selected)) || staleBlocked

  const updateTargets =
    selected?.perTarget.filter((p) => p.state === 'update-available').map((p) => p.target) ?? []
  const repairTargets =
    selected?.perTarget.filter((p) => p.state === 'needs-repair').map((p) => p.target) ?? []
  const removeTargets =
    selected?.perTarget
      .filter((p) =>
        ['installed', 'update-available', 'needs-repair', 'removed-from-registry'].includes(p.state)
      )
      .map((p) => p.target) ?? []
  const showInstallControls = !!selected && !selected.softDeleted && !installedOnly
  const shownFile = openFile?.skillId === selectedId ? openFile : null
  const showFile = (file: OpenFile | null): void =>
    setOpenFile(file && selectedId ? { ...file, skillId: selectedId } : null)
  const reviewTargets =
    review && review.skillId === selectedId && showInstallControls
      ? updateTargets.filter((target) => review.targets?.includes(target) ?? true)
      : []
  const reviewing = reviewTargets.length > 0

  useEffect(() => {
    if (review && !reviewing) setReview(null)
  }, [review, reviewing])

  useEffect(() => {
    if (settingsOpen || !review || !selected) return
    const findings = findingsToAccept(selected.scan)
    if (!sameFindings(findings, review.findings)) {
      setReview({ ...review, findings, findingsChanged: true })
    }
  }, [settingsOpen])

  return (
    <div className="app">
      <Sidebar
        status={status}
        view={view}
        counts={viewCounts}
        settingsOpen={settingsOpen}
        registries={registries}
        registryCounts={registryCounts}
        registryFilter={registryFilter}
        onSelectRegistry={toggleRegistry}
        onRegistryMenu={onRegistryMenu}
        renamingRegistryId={renamingRegistryId}
        onRenameRegistry={onRenameRegistry}
        onCancelRename={() => setRenamingRegistryId(null)}
        onSelectView={selectView}
        onOpenSettings={openSettings}
      />

      <div className="content">
        <Toolbar
          title={settingsOpen ? 'Settings' : viewLabel(view)}
          subtitle={
            settingsOpen || !selectedRegistry ? null : registryRecordLabel(selectedRegistry)
          }
          subtitleColour={
            settingsOpen || !selectedRegistry ? null : registryDotColour(selectedRegistry)
          }
          settingsOpen={settingsOpen}
          searchQuery={searchQuery}
          searchRef={searchRef}
          refreshDisabled={busy}
          onSearchChange={setSearchQuery}
          onRefresh={() => void onRefresh()}
        />

        <AppUpdateBanner
          state={appUpdate.state}
          onDownload={appUpdate.download}
          onRestart={appUpdate.restart}
          restartDisabled={restartDisabled}
        />

        {banner ? (
          <div className="banner" role="alert">
            {banner}
          </div>
        ) : null}

        {settingsOpen ? (
          <SettingsView
            generalSettings={<GeneralSettings api={api} />}
            syncSettings={<SyncSettings api={api} />}
            securitySettings={<SecuritySettings api={api} />}
            appearanceSettings={<AppearanceSettings api={api} />}
            appUpdateSettings={<AppUpdateSettings api={api} state={appUpdate.state} />}
            registries={registries}
            agents={agents}
            registryBusy={registryBusy}
            registryError={registryError}
            highlightedRegistryId={highlightedRegistryId}
            editForm={{
              editingId,
              url: editUrl,
              branch: editBranch,
              name: editName,
              branchWarn,
              onUrlChange: setEditUrl,
              onChooseFolder: () => void chooseRegistryFolder(setEditUrl, setRegistryError),
              onBranchChange: setEditBranch,
              onNameChange: setEditName,
              onStart: startEdit,
              onCancel: cancelEdit,
              onAttempt: attemptEdit,
              onCommit: commitEdit,
            }}
            addForm={{
              source: addSource,
              url: addUrl,
              branch: addBranch,
              busy: addBusy,
              error: addError,
              onStartGit: () => resetAdd('git'),
              onChooseFolder: () =>
                void chooseRegistryFolder((folder) => resetAdd('folder', folder), setAddError),
              onCancel: () => resetAdd(null),
              onUrlChange: setAddUrl,
              onBranchChange: setAddBranch,
              onSubmit: onAddRegistry,
            }}
            onToggleEnabled={onToggleEnabled}
            onToggleAutoUpdate={onToggleAutoUpdate}
            onChangeColour={onChangeColour}
            onSyncRegistry={onSyncRegistry}
            onRemoveRegistry={setPendingRegistryRemoval}
          />
        ) : (
          <>
            {showSelectionBar ? (
              <SelectionBar
                count={selection.ids.size}
                work={installWork}
                uninstallItems={uninstallItems}
                phase={installPhase}
                targets={visibleTargets}
                chosenTargets={installChips}
                busy={busy}
                acknowledgeStale={installAcknowledgeStale}
                onAcknowledgeStale={setInstallAcknowledgeStale}
                replace={installReplace}
                onReplace={setInstallReplace}
                onToggleTarget={toggleInstallChip}
                onClear={() => setSelection(EMPTY_SELECTION)}
                onInstall={onInstallSelection}
                onUninstall={() => setPendingBulkUninstall(true)}
                onCancel={cancelUpdateAll}
                onDismiss={dismissInstallSummary}
              />
            ) : (
              <UpdateAllRegion
                items={updateAllItems}
                needsReview={updateAllWork.needsReview}
                phase={updateAllPhase}
                disabled={busy}
                onRunAll={() => void onRunUpdateAll()}
                onCancel={cancelUpdateAll}
                onDismissSummary={dismissUpdateAllSummary}
                disclosures={updateAllWork.disclosures}
                acknowledgeStale={runAcknowledgeStale}
                onAcknowledgeStale={setRunAcknowledgeStale}
              />
            )}
            {autoUpdateNotices.map((notice) => (
              <AutoUpdateNotice
                key={notice.id}
                result={notice.result}
                onDismiss={() =>
                  setAutoUpdateNotices((notices) => notices.filter((item) => item.id !== notice.id))
                }
              />
            ))}
            {selected && review && reviewing ? (
              <UpdateReview
                key={review.findings.map((finding) => finding.fingerprint).join()}
                api={api}
                skill={selected}
                targets={targets}
                updateTargets={reviewTargets}
                staleBlocked={staleBlocked}
                updateDisabled={repairDisabled}
                findings={review.findings}
                findingsChanged={review.findingsChanged}
                onUpdate={(reviewed, trustAddresses) =>
                  void onConfirmReview(
                    {
                      action: 'update',
                      skill: selected,
                      targets: reviewed,
                      findings: review.findings,
                    },
                    trustAddresses
                  )
                }
                onClose={() => setReview(null)}
              />
            ) : null}
            <main className="split" hidden={reviewing}>
              <section className="pane catalogue" aria-label="Catalogue">
                <CatalogueList
                  skills={visibleSkills}
                  allSkills={skills}
                  targets={visibleTargets}
                  selectedId={selectedId}
                  selectedIds={selection.ids}
                  emptyMessage={emptyMessage}
                  registriesById={registriesById}
                  onRowClick={onRowClick}
                />
              </section>

              {selected ? (
                <SkillDetailPanel
                  skill={selected}
                  conflictPeers={conflictPeers(selected, skills, registriesById)}
                  registriesById={registriesById}
                  targets={visibleTargets}
                  installedOnly={installedOnly}
                  installActions={{
                    visible: showInstallControls,
                    disabled: installDisabled,
                    installing,
                    updateTargets,
                    onInstall: (chosen) => startAction('install', chosen),
                    onUpdate: (chosen) => startAction('update', chosen),
                    onReplace: (chosen) => startAction('replace', chosen),
                    onReview: () =>
                      setReview({
                        skillId: selected.id,
                        findings: findingsToAccept(selected.scan),
                        findingsChanged: false,
                      }),
                  }}
                  repairRemove={{
                    repairTargets,
                    repairDisabled,
                    removeTargets,
                    removeDisabled: busy,
                    onRepair: (chosen) => startAction('repair', chosen),
                    onRemove: setPendingRemoval,
                  }}
                  fileViewerOpen={shownFile !== null}
                  acknowledgedStale={acknowledgedStale}
                  installError={installError}
                  lastInstall={lastInstall}
                  securitySection={
                    <SecurityFindings
                      skill={selected}
                      onOpenFile={(path, line) => showFile({ path, line })}
                      onOpenSettings={openSettings}
                      onAccept={
                        selected.orphaned || selected.softDeleted
                          ? undefined
                          : () => startAction('accept')
                      }
                      acceptDisabled={busy}
                    />
                  }
                  filesSection={
                    <SkillFilesSection
                      api={api}
                      skill={selected}
                      installedOnly={installedOnly}
                      openFile={shownFile}
                      onOpenFile={showFile}
                    />
                  }
                  onAcknowledgedStaleChange={setAcknowledgedStale}
                  onClose={() => setSelectedId(null)}
                />
              ) : null}
            </main>
          </>
        )}
      </div>

      {pendingRemoval && selected ? (
        <ConfirmDialog
          title="Remove skill?"
          confirmLabel="Remove"
          confirmDisabled={busy}
          onConfirm={() => void runUninstall(pendingRemoval)}
          onCancel={() => setPendingRemoval(null)}
        >
          {pendingRemoval.length === 1
            ? `Remove “${selected.name}” from ${targetLabel(targets, pendingRemoval[0])}?`
            : `Remove “${selected.name}” from installed apps on this Mac?`}
        </ConfirmDialog>
      ) : null}

      {pendingAction ? (
        <SkillActionDialog
          pending={pendingAction}
          targets={targets}
          busy={busy}
          onConfirm={(trustAddresses) => void onConfirmAction(pendingAction, trustAddresses)}
          onCancel={() => setPendingAction(null)}
        />
      ) : null}

      {pendingBulkReplace ? (
        <ConfirmDialog
          title="Replace skills?"
          confirmLabel="Replace"
          confirmDisabled={busy}
          onConfirm={() => void onRunInstallSelection()}
          onCancel={() => setPendingBulkReplace(false)}
        >
          <p>Install these skills over the skills already in:</p>
          <ul className="modal-list">
            {bulkReplacements.map((replacement) => (
              <li key={replacement.key}>{replacement.text}</li>
            ))}
          </ul>
        </ConfirmDialog>
      ) : null}

      {pendingBulkUninstall ? (
        <ConfirmDialog
          title="Uninstall skills?"
          confirmLabel="Uninstall"
          confirmDisabled={busy}
          onConfirm={() => void onRunUninstallSelection()}
          onCancel={() => setPendingBulkUninstall(false)}
        >
          <p>
            Uninstall {uninstallItems.length} {uninstallItems.length === 1 ? 'skill' : 'skills'}{' '}
            from{' '}
            {[...new Set(uninstallItems.flatMap((item) => item.targets))]
              .map((target) => targetLabel(targets, target))
              .join(', ')}
            ?
          </p>
        </ConfirmDialog>
      ) : null}

      {pendingRegistryRemoval ? (
        <ConfirmDialog
          title="Remove registry?"
          confirmLabel="Remove registry"
          confirmDisabled={registryBusy}
          onConfirm={() => void onRemoveRegistry(pendingRegistryRemoval)}
          onCancel={() => setPendingRegistryRemoval(null)}
        >
          Remove “{registryRecordLabel(pendingRegistryRemoval)}” from your registries? Skills
          already installed from it stay installed but will no longer receive updates.
        </ConfirmDialog>
      ) : null}
    </div>
  )
}
