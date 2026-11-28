import type { RegistryMenuAction } from '../../../shared/ipc'

function pathSlug(path: string): string {
  return path
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Test IDs for demo mode's HTML stand-ins for native UI. */
export const nativeStandInTestIds = {
  registryMenu: 'native-registry-menu',
  registryMenuItem: (action: RegistryMenuAction) => `native-registry-menu-${action}`,
  colourPanel: 'native-colour-panel',
  colourSwatch: (colour: string) => `native-colour-${colour.replace(/^#/, '').toLowerCase()}`,
  folderPicker: 'native-folder-picker',
  folderOption: (path: string) => `native-folder-${pathSlug(path)}`,
  folderOpen: 'native-folder-open',
  folderCancel: 'native-folder-cancel',
  trafficLights: 'native-traffic-lights',
} as const
