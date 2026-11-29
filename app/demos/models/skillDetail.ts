import { skillDetailPanelTestIds as ids } from '../../src/renderer/src/SkillDetailPanel.testIds.ts'
import type { DemoDriver } from '../driver/driver.ts'

/** The detail panel of the selected skill. */
export function skillDetailModel(demo: DemoDriver) {
  return {
    async install() {
      await demo.click(ids.mainAction)
      await demo.waitForHidden(ids.mainAction)
    },
    async update() {
      await demo.click(ids.mainAction)
      await demo.waitForHidden(ids.mainAction)
    },
  }
}
