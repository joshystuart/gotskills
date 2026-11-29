import {
  ACME_SKILLS_REGISTRY_ID as acme,
  MY_SKILLS_REGISTRY_ID as mine,
} from '../../src/renderer/src/demo/seeds.ts'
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
    folderPicker,
    catalogue,
    skillDetail,
    skillFiles,
  }) => {
    await caption('Add your team’s registry from GitHub')
    await sidebar.openSettings()
    await settings.openAddRegistryMenu()
    await settings.chooseGitRepository()
    await settings.typeRegistryUrl('https://github.com/acme/skills')
    await beat('url-typed')
    await settings.confirmAddRegistry()
    await sidebar.waitForRegistry(acme)
    await pause(600)
    await beat('git-added')

    await caption('Or a folder of your own skills')
    await settings.openAddRegistryMenu()
    await beat('add-menu')
    await settings.chooseFolder()
    await beat('folder-picker')
    await folderPicker.choose('/Users/dana/code/my-skills')
    await beat('folder-chosen')
    await folderPicker.open()
    await beat('folder-row')
    await settings.confirmAddFolder()
    await sidebar.waitForRegistry(mine)
    await pause(600)
    await beat('folder-added')

    await caption('Name it and colour it')
    await sidebar.openRegistryMenu(acme)
    await beat('menu-open')
    await registryMenu.choose('rename')
    await sidebar.typeRegistryName('Acme Team')
    await beat('name-typed')
    await sidebar.confirmRegistryName()
    await beat('renamed')
    await settings.openColourPicker(acme)
    await beat('colour-panel')
    await settings.chooseColour('#ff2d55')
    await pause(600)
    await beat('recoloured')
    await sidebar.showView('all')
    await pause(400)
    await beat('catalogue')

    await caption('Read a skill before you install it')
    await catalogue.open(`${acme}/code-review`)
    await beat('skill-open')
    await skillFiles.open('SKILL.md')
    await pause(400)
    await beat('skill-body')
    await skillFiles.back()
    await beat('back-to-files')

    await caption('Install it to every agent at once')
    await skillDetail.install()
    await pause(600)
    await beat('installed')

    await caption('Update it when the team pushes a change')
    await sidebar.openRegistryMenu(acme)
    await beat('sync-menu')
    await registryMenu.choose('sync')
    await pause(1500)
    await beat('update-available')
    await skillDetail.update()
    await pause(600)
    await beat('updated')
    await skillFiles.open('SKILL.md')
    await pause(400)
    await beat('updated-body')
    await pause(1500)
  },
})
