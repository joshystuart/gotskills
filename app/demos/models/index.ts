import type { DemoDriver } from '../driver/driver.ts'
import { catalogueModel } from './catalogue.ts'
import { folderPickerModel } from './folderPicker.ts'
import { registryMenuModel } from './registryMenu.ts'
import { settingsModel } from './settings.ts'
import { sidebarModel } from './sidebar.ts'
import { skillDetailModel } from './skillDetail.ts'
import { skillFilesModel } from './skillFiles.ts'

/** Every component model, each acting through `demo`. */
export function createModels(demo: DemoDriver) {
  return {
    sidebar: sidebarModel(demo),
    registryMenu: registryMenuModel(demo),
    settings: settingsModel(demo),
    catalogue: catalogueModel(demo),
    skillDetail: skillDetailModel(demo),
    skillFiles: skillFilesModel(demo),
    folderPicker: folderPickerModel(demo),
  }
}

export type Models = ReturnType<typeof createModels>
