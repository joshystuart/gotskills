import type { ChangedFile, InstallComparison, SkillFileContent } from '../../../shared/ipc'
import type { FakeSkill } from './seeds'

type Files = FakeSkill['files']

function contentOf(files: Files, path: string): SkillFileContent | undefined {
  const file = files.find((candidate) => candidate.path === path)
  if (!file) return undefined
  const sizeBytes = new TextEncoder().encode(file.content).length
  return { path, sizeBytes, kind: 'text', content: file.content }
}

function changedFiles(before: Files, after: Files): ChangedFile[] {
  const paths = new Set([...before, ...after].map((file) => file.path))
  return [...paths].sort().flatMap((path): ChangedFile[] => {
    const installed = contentOf(before, path)
    const latest = contentOf(after, path)
    if (installed?.content === latest?.content) return []
    const change = !installed ? 'added' : !latest ? 'removed' : 'modified'
    return [{ path, change, locallyEdited: false, installed, latest }]
  })
}

/** What updating changes in each fake install, with targets on the same version together. */
export function compareFakeInstalls(
  installs: { target: string; provenanceSha: string; files: Files }[],
  latest: Files
): InstallComparison[] {
  const versions = [...new Set(installs.map((install) => install.provenanceSha))]
  return versions.map((version) => {
    const same = installs.filter((install) => install.provenanceSha === version)
    return {
      targets: same.map((install) => install.target),
      localEdits: 'none',
      files: changedFiles(same[0].files, latest),
    }
  })
}
