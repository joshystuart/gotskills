/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest'
import type { RegistryRecord } from '../../../shared/ipc'
import { createNativeStandIns } from './nativeStandIns'
import { nativeStandInTestIds as ids } from './nativeStandIns.testIds'

const REGISTRY: RegistryRecord = {
  source: 'git',
  automaticName: 'acme/skills',
  id: 'acme',
  url: 'https://github.com/acme/skills',
  branch: 'main',
  enabled: true,
  autoUpdate: false,
  githubOwner: 'acme',
  githubRepo: 'skills',
  colour: null,
  name: null,
  syncStatus: { registryId: 'acme', phase: 'synced', lastSyncedAt: null },
}

function byTestId(id: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
  if (!el) throw new Error(`no element with test id ${id}`)
  return el
}

function standIns(localFolders: string[] = []) {
  return createNativeStandIns(document, {
    listRegistries: async () => [REGISTRY],
    localFolders,
  })
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('registry menu stand-in', () => {
  it('opens at the requested position and resolves with the chosen action', async () => {
    const choosing = standIns().showRegistryMenu({
      registryId: 'acme',
      busy: false,
      position: { x: 40, y: 120 },
    })
    await settle()

    const menu = byTestId(ids.registryMenu)
    expect(menu.style.left).toBe('40px')
    expect(menu.style.top).toBe('120px')
    expect(byTestId(ids.registryMenuItem('rename')).textContent).toBe('Rename…')
    byTestId(ids.registryMenuItem('show-settings')).click()

    expect(await choosing).toBe('show-settings')
    expect(document.querySelector(`[data-testid="${ids.registryMenu}"]`)).toBeNull()
  })

  it('opens where the pointer was when asked, even if it moves while the menu loads', async () => {
    const menus = standIns()
    document.dispatchEvent(new MouseEvent('contextmenu', { clientX: 30, clientY: 90 }))
    const choosing = menus.showRegistryMenu({ registryId: 'acme', busy: false })
    document.dispatchEvent(new MouseEvent('pointermove', { clientX: 900, clientY: 700 }))
    await settle()

    const menu = byTestId(ids.registryMenu)
    expect([menu.style.left, menu.style.top]).toEqual(['30px', '90px'])
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await choosing
  })

  it('disables the changing items while busy, and Escape resolves with no action', async () => {
    const choosing = standIns().showRegistryMenu({ registryId: 'acme', busy: true })
    await settle()

    expect(byTestId(ids.registryMenuItem('rename'))).toHaveAttribute('aria-disabled', 'true')
    expect(byTestId(ids.registryMenuItem('show-settings'))).not.toHaveAttribute('aria-disabled')
    byTestId(ids.registryMenuItem('rename')).click()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))

    expect(await choosing).toBeNull()
  })
})

describe('folder picker stand-in', () => {
  it('offers the seed folders and resolves with the one opened', async () => {
    const choosing = standIns([
      '/Users/dana/team-skills',
      '/Users/dana/notes',
    ]).chooseRegistryFolder()
    await settle()

    expect(byTestId(ids.folderPicker)).toBeInTheDocument()
    byTestId(ids.folderOption('/Users/dana/team-skills')).click()
    byTestId(ids.folderOpen).click()

    expect(await choosing).toBe('/Users/dana/team-skills')
    expect(document.querySelector(`[data-testid="${ids.folderPicker}"]`)).toBeNull()
  })

  it('resolves with no folder when cancelled', async () => {
    const choosing = standIns(['/Users/dana/team-skills']).chooseRegistryFolder()
    await settle()

    byTestId(ids.folderCancel).click()

    expect(await choosing).toBeNull()
  })
})

describe('colour panel stand-in', () => {
  it('replaces the native colour panel, then sets the input and fires change', async () => {
    document.body.innerHTML =
      '<button id="dot">dot</button><input id="colour" type="color" value="#000000" />'
    const input = document.querySelector<HTMLInputElement>('#colour')!
    const picks: string[] = []
    input.addEventListener('change', () => picks.push(input.value))
    standIns().install()

    input.click()
    byTestId(ids.colourSwatch('#7c3aed')).click()

    expect(input.value).toBe('#7c3aed')
    expect(picks).toEqual(['#7c3aed'])
    expect(document.querySelector(`[data-testid="${ids.colourPanel}"]`)).toBeNull()
  })

  it('draws the window traffic lights', () => {
    standIns().install()

    expect(byTestId(ids.trafficLights).children).toHaveLength(3)
  })
})
