import { nativeStandInTestIds as ids } from '../../src/renderer/src/demo/nativeStandIns.testIds.ts'
import type { DemoDriver } from '../driver/driver.ts'

/** The folder picker, which demo mode draws in place of the native one. */
export function folderPickerModel(demo: DemoDriver) {
  return {
    choose: (path: string) => demo.click(ids.folderOption(path)),
    async open() {
      await demo.click(ids.folderOpen)
      await demo.waitForHidden(ids.folderPicker)
    },
  }
}
