import { describe, expect, it } from 'vitest'
import type { DemoDriver } from '../driver/driver.ts'
import { createModels } from './index.ts'

type Call = [string, ...unknown[]]

function recordingDriver(): { driver: DemoDriver; calls: Call[] } {
  const calls: Call[] = []
  const log =
    (name: string) =>
    async (...args: unknown[]) => {
      calls.push([name, ...args])
    }
  const driver: DemoDriver = {
    click: log('click'),
    rightClick: log('rightClick'),
    type: log('type'),
    press: log('press'),
    hover: log('hover'),
    waitFor: log('waitFor'),
    waitForHidden: log('waitForHidden'),
    caption: log('caption'),
    pause: log('pause'),
    beat: log('beat'),
  }
  return { driver, calls }
}

describe('component models', () => {
  it('sidebar types a new registry name over the old one, then confirms it with Enter', async () => {
    const { driver, calls } = recordingDriver()
    const { sidebar } = createModels(driver)

    await sidebar.typeRegistryName('Acme Team')
    await sidebar.confirmRegistryName()

    expect(calls).toEqual([
      ['type', 'sidebar-rename-input', 'Acme Team'],
      ['press', 'sidebar-rename-input', 'Enter'],
      ['waitForHidden', 'sidebar-rename-input'],
    ])
  })

  it('sidebar opens a registry’s menu with a right-click on its row and waits for it', async () => {
    const { driver, calls } = recordingDriver()

    await createModels(driver).sidebar.openRegistryMenu('acme')

    expect(calls).toEqual([
      ['rightClick', 'sidebar-registry-acme'],
      ['waitFor', 'native-stand-ins-registry-menu'],
    ])
  })

  it('registry menu chooses an item by its action', async () => {
    const { driver, calls } = recordingDriver()

    await createModels(driver).registryMenu.choose('show-settings')

    expect(calls).toEqual([['click', 'native-stand-ins-registry-menu-show-settings']])
  })

  it('settings adds a Git registry through the add menu and the inline row', async () => {
    const { driver, calls } = recordingDriver()
    const { settings } = createModels(driver)

    await settings.openAddRegistryMenu()
    await settings.chooseGitRepository()
    await settings.typeRegistryUrl('https://github.com/acme/skills')
    await settings.confirmAddRegistry()

    expect(calls).toEqual([
      ['click', 'add-registry-row-add'],
      ['click', 'add-registry-row-git'],
      ['type', 'add-registry-row-url', 'https://github.com/acme/skills'],
      ['click', 'add-registry-row-submit'],
      ['waitForHidden', 'add-registry-row-url'],
    ])
  })

  it('settings picks a registry colour from the colour panel', async () => {
    const { driver, calls } = recordingDriver()

    const { settings } = createModels(driver)

    await settings.openColourPicker('acme')
    await settings.chooseColour('#7C3AED')

    expect(calls).toEqual([
      ['click', 'settings-view-registry-colour-acme'],
      ['click', 'native-stand-ins-colour-7c3aed'],
      ['waitForHidden', 'native-stand-ins-colour-panel'],
    ])
  })

  it('catalogue opens a skill, and the detail panel installs it and waits until it is done', async () => {
    const { driver, calls } = recordingDriver()
    const models = createModels(driver)

    await models.catalogue.open('acme/code-review')
    await models.skillDetail.install()

    expect(calls).toEqual([
      ['click', 'catalogue-list-skill-acme/code-review'],
      ['click', 'skill-detail-panel-main-action'],
      ['waitForHidden', 'skill-detail-panel-main-action'],
    ])
  })
})
