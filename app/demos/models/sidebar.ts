import { sidebarTestIds as ids } from '../../src/renderer/src/Sidebar.testIds.ts'
import type { CatalogueView } from '../../src/renderer/src/cataloguePresentation.ts'
import type { DemoDriver } from '../driver/driver.ts'

/** The sidebar: views, registries and the way into Settings. */
export function sidebarModel(demo: DemoDriver) {
  return {
    openSettings: () => demo.click(ids.settingsButton),
    showView: (view: CatalogueView) => demo.click(ids.viewButton(view)),
    waitForRegistry: (registryId: string) => demo.waitFor(ids.registryRow(registryId)),
    openRegistryMenu: (registryId: string) => demo.rightClick(ids.registryRow(registryId)),
    async renameTo(name: string) {
      await demo.type(ids.renameInput, name)
      await demo.press(ids.renameInput, 'Enter')
      await demo.waitForHidden(ids.renameInput)
    },
  }
}
