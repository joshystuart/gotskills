/** Test IDs for the Settings view. */
export const settingsViewTestIds = {
  registryRow: (registryId: string) => `settings-view-registry-${registryId}`,
  registryColourButton: (registryId: string) => `settings-view-registry-colour-${registryId}`,
} as const
