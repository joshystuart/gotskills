import { ACME_SKILLS_REGISTRY_ID as acme } from '../../src/renderer/src/demo/seeds.ts'
import { scenario } from '../driver/scenario.ts'

export default scenario({
  seed: 'empty',
  steps: async ({ caption, pause, sidebar, registryMenu, settings, catalogue, skillDetail }) => {
    await caption('Add your team’s registry')
    await sidebar.openSettings()
    await settings.addRegistry('https://github.com/acme/skills')
    await sidebar.waitForRegistry(acme)
    await pause(600)

    await caption('Give it a name and a colour')
    await sidebar.openRegistryMenu(acme)
    await registryMenu.choose('rename')
    await sidebar.renameTo('Acme Team')
    await sidebar.openRegistryMenu(acme)
    await registryMenu.choose('show-settings')
    await settings.pickColour(acme, '#7c3aed')
    await pause(600)

    await caption('Install a skill in one click')
    await sidebar.showView('all')
    await catalogue.open(`${acme}/code-review`)
    await skillDetail.install()
    await pause(1500)
  },
})
