import { catalogueListTestIds as ids } from '../../src/renderer/src/CatalogueList.testIds.ts'
import type { DemoDriver } from '../driver/driver.ts'

/** The catalogue list of skills. */
export function catalogueModel(demo: DemoDriver) {
  return {
    open: (skillId: string) => demo.click(ids.skillRow(skillId)),
  }
}
