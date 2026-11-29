import { ACME_SKILLS_REGISTRY_ID as acme } from '../../src/renderer/src/demo/seeds.ts'
import { scenario } from '../driver/scenario.ts'

export default scenario({
  seed: 'empty',
  steps: async ({
    caption,
    pause,
    beat,
    sidebar,
    registryMenu,
    settings,
    catalogue,
    skillDetail,
  }) => {
    await caption('Add your team’s registry')
    await sidebar.openSettings()
    await settings.openAddRegistryMenu()
    await settings.chooseGitRepository()
    await settings.typeRegistryUrl('https://github.com/acme/skills')
    await beat('url-typed')
    await settings.confirmAddRegistry()
    await sidebar.waitForRegistry(acme)
    await beat('registry-added')
    await pause(600)
    await sidebar.showView('all')
    await beat('catalogue-filled')

    await caption('Give it a name and a colour')
    await sidebar.openRegistryMenu(acme)
    await beat('menu-open')
    await registryMenu.choose('rename')
    await sidebar.typeRegistryName('Acme Team')
    await beat('name-typed')
    await sidebar.confirmRegistryName()
    await beat('renamed')
    await sidebar.openRegistryMenu(acme)
    await registryMenu.choose('show-settings')
    await settings.openColourPicker(acme)
    await beat('colour-panel')
    await settings.chooseColour('#7c3aed')
    await pause(600)
    await beat('recoloured')

    await caption('Install a skill in one click')
    await sidebar.showView('all')
    await catalogue.open(`${acme}/code-review`)
    await beat('skill-open')
    await skillDetail.install()
    await beat('installed')
    await pause(1500)
  },
})
