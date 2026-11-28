import type { RegistryMenuAction } from '../../src/shared/ipc.ts'
import { nativeStandInTestIds as ids } from '../../src/renderer/src/demo/nativeStandIns.testIds.ts'
import type { DemoDriver } from '../driver/driver.ts'

/** The registry menu, which demo mode draws in place of the native one. */
export function registryMenuModel(demo: DemoDriver) {
  return {
    choose: (action: RegistryMenuAction) => demo.click(ids.registryMenuItem(action)),
  }
}
