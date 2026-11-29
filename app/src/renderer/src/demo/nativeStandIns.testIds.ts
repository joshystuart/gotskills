import type { RegistryMenuAction } from '../../../shared/ipc'

function pathSlug(path: string): string {
  return path
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Test IDs for demo mode's HTML stand-ins for native UI. */
export const nativeStandInTestIds = {
  registryMenu: 'native-stand-ins-registry-menu',
  registryMenuItem: (action: RegistryMenuAction) => `native-stand-ins-registry-menu-${action}`,
  colourPanel: 'native-stand-ins-colour-panel',
  colourSwatch: (colour: string) =>
    `native-stand-ins-colour-${colour.replace(/^#/, '').toLowerCase()}`,
  folderPicker: 'native-stand-ins-folder-picker',
  folderOption: (path: string) => `native-stand-ins-folder-${pathSlug(path)}`,
  folderOpen: 'native-stand-ins-folder-open',
  folderCancel: 'native-stand-ins-folder-cancel',
  trafficLights: 'native-stand-ins-traffic-lights',
} as const
