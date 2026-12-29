/** @vitest-environment jsdom */
import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type {
  ChangedFile,
  InstallComparison,
  InstallTargetStatus,
  RendererApi,
  SkillFileContent,
  SkillSummary,
} from '../../shared/ipc'
import { UpdateReview } from './UpdateReview'

const CLAUDE = '~/.claude/skills'
const SHARED = '~/.agents/skills'

const TARGETS: InstallTargetStatus[] = [
  { id: CLAUDE, label: 'Claude Code', shared: false, visible: true, agents: [] },
  { id: SHARED, label: 'Codex', shared: true, visible: true, agents: [] },
]

const SKILL: SkillSummary = {
  id: 'reg/alpha',
  registryId: 'reg',
  folderName: 'alpha',
  name: 'Alpha',
  description: 'First skill',
  registryLabel: 'acme/skills',
  conflict: false,
  stale: false,
  orphaned: false,
  softDeleted: false,
  scan: { state: 'pending' },
  latestVersion: 'bbbbbbb',
  perTarget: [],
}

function text(path: string, content: string): SkillFileContent {
  return { path, sizeBytes: content.length, kind: 'text', content }
}

function modified(path: string, before: string, after: string): ChangedFile {
  return {
    path,
    change: 'modified',
    locallyEdited: false,
    installed: text(path, before),
    latest: text(path, after),
  }
}

const SKILL_FILE = modified('SKILL.md', 'Read the diff first.', 'Read the change first.')

function comparison(overrides: Partial<InstallComparison> = {}): InstallComparison {
  return { targets: [CLAUDE, SHARED], localEdits: 'none', files: [SKILL_FILE], ...overrides }
}

function renderReview(
  compareInstalls: RendererApi['compareInstalls'],
  overrides: Partial<Parameters<typeof UpdateReview>[0]> = {}
) {
  const props = {
    api: { compareInstalls } as RendererApi,
    skill: SKILL,
    targets: TARGETS,
    updateTargets: [CLAUDE, SHARED],
    staleBlocked: false,
    updateDisabled: false,
    findings: [],
    findingsChanged: false,
    onUpdate: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  }
  const view = render(<UpdateReview {...props} />)
  return {
    ...props,
    rerender: (next: Partial<typeof props>) => view.rerender(<UpdateReview {...props} {...next} />),
  }
}

describe('UpdateReview', () => {
  it('shows tracked changes, switches to side by side, and updates every compared target', async () => {
    const compareInstalls = vi.fn().mockResolvedValue([comparison()])
    const { onUpdate } = renderReview(compareInstalls)

    const document = await screen.findByRole('article', { name: 'Tracked changes' })
    expect(compareInstalls).toHaveBeenCalledWith({
      registryId: 'reg',
      folderName: 'alpha',
      targets: [CLAUDE, SHARED],
    })
    expect(document.querySelector('del')).toHaveTextContent('diff')
    expect(document.querySelector('ins')).toHaveTextContent('change')
    expect(screen.queryByRole('note')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('radio', { name: 'Side by side' }))
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
    expect(screen.getByText('Installed')).toBeInTheDocument()
    expect(screen.getByText('diff', { selector: 'mark' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Update' }))
    expect(onUpdate).toHaveBeenCalledWith([CLAUDE, SHARED], [])
  })

  it('warns about local edits and updates only the install being shown', async () => {
    const edited = comparison({
      targets: [SHARED],
      localEdits: 'edited',
      files: [{ ...modified('notes.md', 'mine', 'theirs'), locallyEdited: true }, SKILL_FILE],
    })
    const { onUpdate } = renderReview(
      vi.fn().mockResolvedValue([comparison({ targets: [CLAUDE] }), edited])
    )

    await screen.findByRole('button', { name: 'Update Claude Code' })
    expect(screen.queryByRole('note')).not.toBeInTheDocument()

    fireEvent.change(screen.getByRole('combobox', { name: 'Installed in' }), {
      target: { value: '1' },
    })
    expect(screen.getByRole('note')).toHaveTextContent(
      'notes.md was edited after being installed. Updating overwrites those edits.'
    )
    const files = within(screen.getByRole('group', { name: 'Changed files' })).getAllByRole(
      'button'
    )
    expect(files.map((file) => file.textContent)).toEqual([
      'MModifiedSKILL.md',
      'MModifiednotes.mdEdited here',
    ])

    fireEvent.click(screen.getByRole('button', { name: 'Update Codex' }))
    expect(onUpdate).toHaveBeenCalledWith([SHARED], [])
  })

  it('names the whole skill when the edited files are not known', async () => {
    renderReview(vi.fn().mockResolvedValue([comparison({ localEdits: 'edited' })]))
    expect(await screen.findByRole('note')).toHaveTextContent(
      'This skill was edited after being installed. Updating overwrites those edits.'
    )
  })

  it('says so when local edits cannot be checked', async () => {
    renderReview(vi.fn().mockResolvedValue([comparison({ localEdits: 'unknown' })]))
    expect(await screen.findByRole('note')).toHaveTextContent('Can’t tell whether')
  })

  it('compares again when the registry syncs a newer version', async () => {
    const compareInstalls = vi
      .fn()
      .mockResolvedValueOnce([comparison()])
      .mockResolvedValueOnce([
        comparison({
          files: [modified('SKILL.md', 'Read the diff first.', 'Read the plan first.')],
        }),
      ])
    const { rerender } = renderReview(compareInstalls)
    await screen.findByText('change', { selector: 'ins' })

    rerender({ skill: { ...SKILL, latestVersion: 'ccccccc' } })

    expect(await screen.findByText('plan', { selector: 'ins' })).toBeInTheDocument()
  })

  it('shows why a comparison failed and offers no update', async () => {
    renderReview(vi.fn().mockRejectedValue(new Error('No such file')))
    expect(await screen.findByRole('alert')).toHaveTextContent('No such file')
    expect(screen.getByRole('button', { name: 'Update' })).toBeDisabled()
  })

  it('explains a file that differs only in its line endings', async () => {
    const files = [modified('SKILL.md', 'One\r\nTwo\r\n', 'One\nTwo\n')]
    renderReview(vi.fn().mockResolvedValue([comparison({ files })]))
    expect(await screen.findByText(/Only line endings or/)).toBeInTheDocument()
  })

  it('does not show the contents of a binary file', async () => {
    const image: ChangedFile = {
      path: 'logo.png',
      change: 'added',
      locallyEdited: false,
      latest: { path: 'logo.png', sizeBytes: 9, kind: 'binary' },
    }
    renderReview(vi.fn().mockResolvedValue([comparison({ files: [image] })]))
    expect(await screen.findByText(/its contents can’t be shown/)).toBeInTheDocument()
  })
})
