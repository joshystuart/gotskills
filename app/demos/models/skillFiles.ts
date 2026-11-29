import { skillFilesSectionTestIds as ids } from '../../src/renderer/src/SkillFilesSection.testIds.ts'
import type { DemoDriver } from '../driver/driver.ts'

/** The selected skill's file list and file viewer. */
export function skillFilesModel(demo: DemoDriver) {
  return {
    async open(path: string) {
      await demo.click(ids.fileRow(path))
      await demo.waitFor(ids.backButton)
    },
    async back() {
      await demo.click(ids.backButton)
      await demo.waitForHidden(ids.backButton)
    },
  }
}
