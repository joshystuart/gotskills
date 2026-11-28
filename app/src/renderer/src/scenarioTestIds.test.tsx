/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { RegistryMenuAction } from '../../shared/ipc'
import { describe, expect, it } from 'vitest'
import { App } from './App'
import { addRegistryRowTestIds } from './AddRegistryRow.testIds'
import { catalogueListTestIds } from './CatalogueList.testIds'
import { createFakeBackend } from './demo/fakeBackend'
import { ACME_SKILLS_REGISTRY_ID, seeds } from './demo/seeds'
import { settingsViewTestIds } from './SettingsView.testIds'
import { sidebarTestIds } from './Sidebar.testIds'
import { skillDetailPanelTestIds } from './SkillDetailPanel.testIds'

describe('test IDs on the first demo scenario’s path', () => {
  it('reaches every control of the add-rename-recolour-install flow by test ID', async () => {
    const menuChoices: RegistryMenuAction[] = ['rename', 'show-settings']
    const api = createFakeBackend(seeds.empty, {
      latencyMs: 0,
      nativeUi: {
        showRegistryMenu: async () => menuChoices.shift() ?? null,
        chooseRegistryFolder: async () => null,
      },
    })
    render(<App api={api} />)

    fireEvent.click(await screen.findByTestId(sidebarTestIds.settingsButton))
    fireEvent.click(await screen.findByTestId(addRegistryRowTestIds.addButton))
    fireEvent.click(screen.getByTestId(addRegistryRowTestIds.gitOption))
    fireEvent.change(screen.getByTestId(addRegistryRowTestIds.urlInput), {
      target: { value: 'https://github.com/acme/skills' },
    })
    fireEvent.click(screen.getByTestId(addRegistryRowTestIds.submitButton))

    expect(
      await screen.findByTestId(sidebarTestIds.registryRow(ACME_SKILLS_REGISTRY_ID))
    ).toHaveTextContent('acme/skills')

    fireEvent.contextMenu(screen.getByTestId(sidebarTestIds.registryRow(ACME_SKILLS_REGISTRY_ID)))
    const rename = await screen.findByTestId(sidebarTestIds.renameInput)
    fireEvent.change(rename, { target: { value: 'Acme Team' } })
    fireEvent.keyDown(rename, { key: 'Enter' })
    await waitFor(() =>
      expect(
        screen.getByTestId(sidebarTestIds.registryRow(ACME_SKILLS_REGISTRY_ID))
      ).toHaveTextContent('Acme Team')
    )

    fireEvent.contextMenu(screen.getByTestId(sidebarTestIds.registryRow(ACME_SKILLS_REGISTRY_ID)))
    expect(
      await screen.findByTestId(settingsViewTestIds.registryColourButton(ACME_SKILLS_REGISTRY_ID))
    ).toBeInTheDocument()

    fireEvent.click(screen.getByTestId(sidebarTestIds.viewButton('all')))
    const skill = `${ACME_SKILLS_REGISTRY_ID}/code-review`
    fireEvent.click(await screen.findByTestId(catalogueListTestIds.skillRow(skill)))
    fireEvent.click(await screen.findByTestId(skillDetailPanelTestIds.mainAction))
    await waitFor(async () => {
      const { skills } = await api.getCatalogue()
      const installed = skills.find((s) => s.id === skill)?.perTarget.map((t) => t.state)
      expect(installed).toEqual(['installed', 'installed'])
    })
  })
})
