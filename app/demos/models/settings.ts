import { addRegistryRowTestIds as addIds } from '../../src/renderer/src/AddRegistryRow.testIds.ts'
import { nativeStandInTestIds as nativeIds } from '../../src/renderer/src/demo/nativeStandIns.testIds.ts'
import { settingsViewTestIds as ids } from '../../src/renderer/src/SettingsView.testIds.ts'
import type { DemoDriver } from '../driver/driver.ts'

/** The Settings view, with its registry list and "Add registry" row. */
export function settingsModel(demo: DemoDriver) {
  return {
    async startGitRegistry() {
      await demo.click(addIds.addButton)
      await demo.click(addIds.gitOption)
    },
    typeRegistryUrl: (url: string) => demo.type(addIds.urlInput, url),
    confirmAddRegistry: () => demo.click(addIds.submitButton),
    openColourPicker: (registryId: string) => demo.click(ids.registryColourButton(registryId)),
    chooseColour: (colour: string) => demo.click(nativeIds.colourSwatch(colour)),
  }
}
