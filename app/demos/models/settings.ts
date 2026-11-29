import { addRegistryRowTestIds as addIds } from '../../src/renderer/src/AddRegistryRow.testIds.ts'
import { nativeStandInTestIds as nativeIds } from '../../src/renderer/src/demo/nativeStandIns.testIds.ts'
import { settingsViewTestIds as ids } from '../../src/renderer/src/SettingsView.testIds.ts'
import type { DemoDriver } from '../driver/driver.ts'

/** The Settings view, with its registry list and "Add registry" row. */
export function settingsModel(demo: DemoDriver) {
  return {
    openAddRegistryMenu: () => demo.click(addIds.addButton),
    chooseGitRepository: () => demo.click(addIds.gitOption),
    chooseFolder: () => demo.click(addIds.folderOption),
    typeRegistryUrl: (url: string) => demo.type(addIds.urlInput, url),
    async confirmAddRegistry() {
      await demo.click(addIds.submitButton)
      await demo.waitForHidden(addIds.urlInput)
    },
    async confirmAddFolder() {
      await demo.click(addIds.submitButton)
      await demo.waitForHidden(addIds.submitButton)
    },
    openColourPicker: (registryId: string) => demo.click(ids.registryColourButton(registryId)),
    async chooseColour(colour: string) {
      await demo.click(nativeIds.colourSwatch(colour))
      await demo.waitForHidden(nativeIds.colourPanel)
    },
  }
}
