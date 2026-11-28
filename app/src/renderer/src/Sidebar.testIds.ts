import type { CatalogueView } from './cataloguePresentation'

/** Test IDs for the sidebar: the views, the registries and Settings. */
export const sidebarTestIds = {
  viewButton: (view: CatalogueView) => `sidebar-view-${view}`,
  registryRow: (registryId: string) => `sidebar-registry-${registryId}`,
  renameInput: 'sidebar-rename-input',
  settingsButton: 'sidebar-settings',
} as const
