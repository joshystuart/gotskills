import type { RegistryMenuAction, RegistryMenuRequest, RegistryRecord } from '../../../shared/ipc'
import type { FakeNativeUi } from './fakeBackend'
import { nativeStandInTestIds as ids } from './nativeStandIns.testIds'

export interface NativeStandInDeps {
  listRegistries: () => Promise<RegistryRecord[]>
  /** Folders the folder picker offers, as absolute paths. */
  localFolders: string[]
}

type MenuRow =
  | 'separator'
  | {
      label: string
      action: RegistryMenuAction | null
      enabled: boolean
      checked?: boolean
    }

function menuRows(registry: RegistryRecord | undefined, busy: boolean): MenuRow[] {
  const enabled = registry?.enabled ?? true
  const rows: MenuRow[] = [
    { label: 'Rename…', action: 'rename', enabled: !busy },
    'separator',
    { label: 'Sync Now', action: 'sync', enabled: !busy && enabled },
    'separator',
    { label: 'Enabled', action: 'toggle-enabled', enabled: !busy, checked: enabled },
    {
      label: 'Auto Update',
      action: 'toggle-auto-update',
      enabled: !busy && enabled,
      checked: registry?.autoUpdate ?? false,
    },
    'separator',
  ]
  if (registry?.githubOwner && registry.githubRepo) {
    rows.push({ label: 'Open on GitHub', action: null, enabled: true })
  }
  rows.push(
    { label: 'Copy URL', action: null, enabled: true },
    { label: 'Show in Settings', action: 'show-settings', enabled: true },
    'separator',
    { label: 'Remove…', action: 'remove', enabled: !busy }
  )
  return rows
}

/**
 * HTML stand-ins for the native macOS UI a browser recording can't capture: the registry
 * menu, the folder picker, the colour panel and the window's traffic lights.
 */
export function createNativeStandIns(doc: Document, deps: NativeStandInDeps) {
  const pointer = { x: 0, y: 0 }
  doc.addEventListener(
    'pointermove',
    (event) => {
      pointer.x = event.clientX
      pointer.y = event.clientY
    },
    true
  )
  doc.addEventListener(
    'contextmenu',
    (event) => {
      pointer.x = event.clientX
      pointer.y = event.clientY
    },
    true
  )

  function element<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className: string,
    testId?: string
  ): HTMLElementTagNameMap[K] {
    const el = doc.createElement(tag)
    el.className = className
    if (testId) el.dataset.testid = testId
    return el
  }

  function dismissable<T>(
    surface: HTMLElement,
    resolve: (value: T | null) => void
  ): (value: T | null) => void {
    const close = (value: T | null): void => {
      surface.remove()
      doc.removeEventListener('keydown', onKey, true)
      doc.removeEventListener('pointerdown', onOutside, true)
      resolve(value)
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close(null)
    }
    const onOutside = (event: Event): void => {
      if (!surface.contains(event.target as Node)) close(null)
    }
    doc.addEventListener('keydown', onKey, true)
    doc.addEventListener('pointerdown', onOutside, true)
    return close
  }

  async function showRegistryMenu(req: RegistryMenuRequest): Promise<RegistryMenuAction | null> {
    const at = req.position ?? { ...pointer }
    const registry = (await deps.listRegistries()).find((r) => r.id === req.registryId)
    const menu = element('div', 'demo-menu', ids.registryMenu)
    menu.setAttribute('role', 'menu')
    menu.style.left = `${at.x}px`
    menu.style.top = `${at.y}px`
    return new Promise((resolve) => {
      const close = dismissable(menu, resolve)
      for (const row of menuRows(registry, req.busy)) {
        if (row === 'separator') {
          menu.append(element('div', 'demo-menu-separator'))
          continue
        }
        const item = element(
          'div',
          'demo-menu-item',
          row.action ? ids.registryMenuItem(row.action) : undefined
        )
        item.setAttribute('role', row.checked === undefined ? 'menuitem' : 'menuitemcheckbox')
        if (row.checked !== undefined) item.setAttribute('aria-checked', String(row.checked))
        if (!row.enabled) item.setAttribute('aria-disabled', 'true')
        const check = element('span', 'demo-menu-check')
        check.textContent = row.checked ? '✓' : ''
        const text = element('span', 'demo-menu-label')
        text.textContent = row.label
        item.append(check, text)
        item.addEventListener('click', () => {
          if (row.enabled) close(row.action)
        })
        menu.append(item)
      }
      doc.body.append(menu)
      keepInView(menu, at.x, at.y, at.y)
    })
  }

  async function chooseRegistryFolder(): Promise<string | null> {
    const backdrop = element('div', 'demo-sheet-backdrop')
    const sheet = element('div', 'demo-sheet', ids.folderPicker)
    sheet.setAttribute('role', 'dialog')
    sheet.setAttribute('aria-label', 'Choose a registry folder')
    backdrop.append(sheet)
    return new Promise((resolve) => {
      const close = dismissable<string>(backdrop, resolve)
      let chosen: string | null = null
      const title = element('div', 'demo-sheet-title')
      title.textContent = 'Choose a folder of skills'
      const list = element('div', 'demo-sheet-list')
      list.setAttribute('role', 'listbox')
      if (deps.localFolders.length === 0) {
        const none = element('div', 'demo-sheet-empty')
        none.textContent = 'No folders'
        list.append(none)
      }
      const open = element('button', 'demo-sheet-button demo-sheet-primary', ids.folderOpen)
      for (const folder of deps.localFolders) {
        const option = element('div', 'demo-sheet-option', ids.folderOption(folder))
        option.setAttribute('role', 'option')
        option.setAttribute('aria-selected', 'false')
        const icon = element('span', 'demo-sheet-folder')
        icon.setAttribute('aria-hidden', 'true')
        const name = element('span', 'demo-sheet-name')
        name.textContent = folder.split('/').at(-1) ?? folder
        const path = element('span', 'demo-sheet-path')
        path.textContent = folder
        option.append(icon, name, path)
        option.addEventListener('click', () => {
          chosen = folder
          for (const other of list.children) other.setAttribute('aria-selected', 'false')
          option.setAttribute('aria-selected', 'true')
          open.disabled = false
        })
        list.append(option)
      }
      const actions = element('div', 'demo-sheet-actions')
      const cancel = element('button', 'demo-sheet-button', ids.folderCancel)
      cancel.type = 'button'
      cancel.textContent = 'Cancel'
      cancel.addEventListener('click', () => close(null))
      open.type = 'button'
      open.textContent = 'Open'
      open.disabled = true
      open.addEventListener('click', () => close(chosen))
      actions.append(cancel, open)
      sheet.append(title, list, actions)
      doc.body.append(backdrop)
    })
  }

  function pickColour(input: HTMLInputElement): void {
    const anchor = (input.previousElementSibling ?? input).getBoundingClientRect()
    const panel = element('div', 'demo-colour-panel', ids.colourPanel)
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-label', 'Colours')
    const close = dismissable<string>(panel, (colour) => {
      if (colour === null) return
      setInputValue(input, colour)
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
    for (const colour of SWATCHES) {
      const swatch = element('button', 'demo-colour-swatch', ids.colourSwatch(colour))
      swatch.type = 'button'
      swatch.style.background = colour
      swatch.setAttribute('aria-label', colour)
      if (colour === input.value.toLowerCase()) swatch.setAttribute('aria-pressed', 'true')
      swatch.addEventListener('click', () => close(colour))
      panel.append(swatch)
    }
    doc.body.append(panel)
    keepInView(panel, anchor.left, anchor.bottom + 6, anchor.top - 6)
  }

  function onColourClick(event: MouseEvent): void {
    const target = event.target
    if (!(target instanceof HTMLInputElement) || target.type !== 'color') return
    event.preventDefault()
    pickColour(target)
  }

  function trafficLights(): HTMLElement {
    const lights = element('div', 'demo-traffic-lights', ids.trafficLights)
    lights.setAttribute('aria-hidden', 'true')
    for (const name of ['close', 'minimise', 'zoom']) {
      lights.append(element('span', `demo-traffic-light demo-traffic-${name}`))
    }
    return lights
  }

  /** Intercept native colour inputs and draw the window frame. Returns an undo. */
  function install(): () => void {
    doc.addEventListener('click', onColourClick, true)
    const lights = trafficLights()
    doc.body.append(lights)
    return () => {
      doc.removeEventListener('click', onColourClick, true)
      lights.remove()
    }
  }

  const nativeUi: FakeNativeUi = { showRegistryMenu, chooseRegistryFolder }
  return { ...nativeUi, install }
}

/** The colours the stand-in panel offers, close to macOS's own. */
export const SWATCHES = [
  '#ff3b30',
  '#ff9500',
  '#ffcc00',
  '#34c759',
  '#00c7be',
  '#30b0c7',
  '#007aff',
  '#5856d6',
  '#7c3aed',
  '#af52de',
  '#ff2d55',
  '#a2845e',
] as const

/**
 * Place a fixed surface at (x, below), or above `above` when it would run off the bottom,
 * and keep it inside the window horizontally.
 */
function keepInView(surface: HTMLElement, x: number, below: number, above: number): void {
  const view = surface.ownerDocument.defaultView
  const { width, height } = surface.getBoundingClientRect()
  const viewWidth = view?.innerWidth ?? Infinity
  const viewHeight = view?.innerHeight ?? Infinity
  const top = below + height > viewHeight ? Math.max(0, above - height) : below
  surface.style.left = `${Math.max(0, Math.min(x, viewWidth - width - 4))}px`
  surface.style.top = `${top}px`
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  if (setter) setter.call(input, value)
  else input.value = value
}
