import { useEffect, useState, type JSX } from 'react'
import type {
  ChangedFile,
  InstallComparison,
  InstallTargetId,
  InstallTargetStatus,
  RendererApi,
  SkillFileContent,
  SkillFinding,
  SkillSummary,
} from '../../shared/ipc'
import { targetLabel } from './cataloguePresentation'
import { findingsToAccept } from './findings'
import { FindingsNotice, FindingsToAccept } from './FindingsToAccept'
import { SideBySideDiff } from './SideBySideDiff'
import { isMarkdownPath } from './SkillFilesSection'
import { TrackedDocument } from './TrackedDocument'

interface UpdateReviewProps {
  api: RendererApi
  skill: SkillSummary
  targets: InstallTargetStatus[]
  /** The targets that are behind, which this review compares. */
  updateTargets: InstallTargetId[]
  /** True until the user accepts installing from a stale Registry Snapshot. */
  staleBlocked: boolean
  updateDisabled: boolean
  /** True when the user was already asked, and the findings have changed since. */
  findingsChanged: boolean
  /** Updates `targets`, accepting `findings`, the ones this review showed. */
  onUpdate: (targets: InstallTargetId[], findings: SkillFinding[], trustAddresses: string[]) => void
  onClose: () => void
}

type Comparison =
  | { kind: 'loading' }
  | { kind: 'failed'; reason: string }
  | { kind: 'ready'; installs: InstallComparison[] }

const CHANGE_LABELS: Record<ChangedFile['change'], { letter: string; text: string }> = {
  modified: { letter: 'M', text: 'Modified' },
  added: { letter: 'A', text: 'New file' },
  removed: { letter: 'D', text: 'Deleted' },
}

/** SKILL.md first, then the backend's order. */
function filesToReview(install: InstallComparison): ChangedFile[] {
  const isSkill = (file: ChangedFile): boolean => file.path === 'SKILL.md'
  return [...install.files.filter(isSkill), ...install.files.filter((file) => !isSkill(file))]
}

function localEditsNotice(install: InstallComparison): string | null {
  if (install.localEdits === 'none') return null
  if (install.localEdits === 'unknown') {
    return 'Can’t tell whether this skill was edited after it was installed. Updating overwrites any edits.'
  }
  const edited = install.files.filter((file) => file.locallyEdited).map((file) => file.path)
  const subject = edited.length > 0 ? edited.join(', ') : 'This skill'
  return `${subject} ${edited.length > 1 ? 'were' : 'was'} edited after being installed. Updating overwrites those edits.`
}

function isText(content: SkillFileContent | undefined): boolean {
  return content === undefined || content.kind === 'text'
}

function withoutLineEndings(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\n$/, '')
}

function FileChanges({
  file,
  sideBySide,
}: {
  file: ChangedFile
  sideBySide: boolean
}): JSX.Element {
  if (!isText(file.installed) || !isText(file.latest)) {
    return <p className="review-message">This file changes, but its contents can’t be shown.</p>
  }
  const before = file.installed?.content ?? ''
  const after = file.latest?.content ?? ''
  const truncated = file.installed?.truncated || file.latest?.truncated
  if (file.change === 'modified' && withoutLineEndings(before) === withoutLineEndings(after)) {
    return (
      <p className="review-message">
        {truncated
          ? 'This file is large, and it only changes after the part that can be shown.'
          : 'The text is the same. Only line endings or the final line break change.'}
      </p>
    )
  }
  return (
    <>
      {truncated ? (
        <p className="review-message" role="note">
          This file is large, so only the beginning is compared.
        </p>
      ) : null}
      {sideBySide || !isMarkdownPath(file.path) ? (
        <SideBySideDiff before={before} after={after} />
      ) : (
        <TrackedDocument before={before} after={after} />
      )}
    </>
  )
}

function InstallChanges({
  install,
  sideBySide,
  onSideBySideChange,
}: {
  install: InstallComparison
  sideBySide: boolean
  onSideBySideChange: (sideBySide: boolean) => void
}): JSX.Element {
  const files = filesToReview(install)
  const [path, setPath] = useState(files[0]?.path)
  const file = files.find((candidate) => candidate.path === path)
  const notice = localEditsNotice(install)
  return (
    <>
      {notice ? (
        <p className="review-notice" role="note">
          {notice}
        </p>
      ) : null}
      {file ? (
        <>
          <div className="review-bar">
            <div className="review-files" role="group" aria-label="Changed files">
              {files.map((candidate) => (
                <button
                  key={candidate.path}
                  type="button"
                  className="review-file"
                  aria-pressed={candidate === file}
                  onClick={() => setPath(candidate.path)}
                >
                  <span
                    className={`review-change review-change-${candidate.change}`}
                    title={CHANGE_LABELS[candidate.change].text}
                  >
                    <span aria-hidden="true">{CHANGE_LABELS[candidate.change].letter}</span>
                    <span className="sr-only">{CHANGE_LABELS[candidate.change].text}</span>
                  </span>
                  <span className="mono">{candidate.path}</span>
                  {candidate.locallyEdited ? (
                    <span className="review-edited">Edited here</span>
                  ) : null}
                </button>
              ))}
            </div>
            {isMarkdownPath(file.path) ? (
              <div className="segmented" role="radiogroup" aria-label="Show changes as">
                {[false, true].map((value) => (
                  <label className="segmented-option" key={String(value)}>
                    <input
                      type="radio"
                      name="review-layout"
                      checked={sideBySide === value}
                      onChange={() => onSideBySideChange(value)}
                    />
                    {value ? 'Side by side' : 'Tracked changes'}
                  </label>
                ))}
              </div>
            ) : null}
          </div>
          <FileChanges key={file.path} file={file} sideBySide={sideBySide} />
        </>
      ) : (
        <p className="review-message">The installed files already match the latest version.</p>
      )}
    </>
  )
}

/**
 * Shows what updating a Skill changes before the user updates it, below the findings that hold it
 * back. Those stay as they were when the review opened, so one that arrives later isn't accepted.
 */
export function UpdateReview({
  api,
  skill,
  targets,
  updateTargets,
  staleBlocked,
  updateDisabled,
  findingsChanged,
  onUpdate,
  onClose,
}: UpdateReviewProps): JSX.Element {
  const { registryId, folderName, latestVersion } = skill
  const targetIds = updateTargets.join('\n')
  const [comparison, setComparison] = useState<Comparison>({ kind: 'loading' })
  const [shown, setShown] = useState(0)
  const [sideBySide, setSideBySide] = useState(false)
  const [findings] = useState(() => findingsToAccept(skill.scan))
  const [trusted, setTrusted] = useState<string[]>([])

  useEffect(() => {
    let live = true
    setComparison({ kind: 'loading' })
    setShown(0)
    api
      .compareInstalls({ registryId, folderName, targets: targetIds.split('\n') })
      .then((installs) => {
        if (live) setComparison({ kind: 'ready', installs })
      })
      .catch((error: unknown) => {
        const reason = error instanceof Error ? error.message : String(error)
        if (live) setComparison({ kind: 'failed', reason })
      })
    return () => {
      live = false
    }
  }, [api, registryId, folderName, latestVersion, targetIds])

  const installs = comparison.kind === 'ready' ? comparison.installs : []
  const install = installs[shown]
  const labelsOf = (ids: InstallTargetId[]): string =>
    ids.map((id) => targetLabel(targets, id)).join(', ')
  const updateLabel = findings.length > 0 ? 'Accept and update' : 'Update'
  return (
    <section className="pane review" aria-label="Review changes">
      <header className="review-head">
        <button type="button" className="secondary" autoFocus onClick={onClose}>
          Back
        </button>
        <h1 className="review-title">{skill.name}</h1>
        {installs.length > 1 ? (
          <select
            className="settings-select"
            aria-label="Installed in"
            value={shown}
            onChange={(event) => setShown(Number(event.target.value))}
          >
            {installs.map((each, index) => (
              <option key={index} value={index}>
                {labelsOf(each.targets)}
              </option>
            ))}
          </select>
        ) : null}
        <button
          type="button"
          className="primary"
          disabled={updateDisabled || !install}
          onClick={() => onUpdate(install.targets, findings, trusted)}
        >
          {installs.length > 1 ? `${updateLabel} ${labelsOf(install.targets)}` : updateLabel}
        </button>
      </header>
      {staleBlocked ? (
        <p className="review-notice" role="note">
          This is a stale snapshot. To update from it, go back and accept that first.
        </p>
      ) : null}
      {findings.length > 0 ? (
        <section className="review-findings" aria-label="Security findings" tabIndex={0}>
          <div className="review-findings-notice" role={findingsChanged ? 'alert' : undefined}>
            <FindingsNotice skill={skill} changed={findingsChanged} />
          </div>
          <FindingsToAccept findings={findings} trusted={trusted} onTrustedChange={setTrusted} />
        </section>
      ) : null}
      {comparison.kind === 'loading' ? (
        <p className="review-message">Comparing versions…</p>
      ) : comparison.kind === 'failed' ? (
        <p className="review-message install-error" role="alert">
          {comparison.reason}
        </p>
      ) : install ? (
        <InstallChanges
          key={shown}
          install={install}
          sideBySide={sideBySide}
          onSideBySideChange={setSideBySide}
        />
      ) : null}
    </section>
  )
}
