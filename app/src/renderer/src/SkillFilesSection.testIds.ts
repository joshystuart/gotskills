/** Test IDs for the skill's file list and file viewer. */
export const skillFilesSectionTestIds = {
  fileRow: (path: string) => `skill-files-section-file-${path}`,
  backButton: 'skill-files-section-back',
} as const
