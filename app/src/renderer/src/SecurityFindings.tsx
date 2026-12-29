import type { JSX } from 'react'
import type { Severity, SkillFinding, SkillSummary } from '../../shared/ipc'

interface SecurityFindingsProps {
  skill: SkillSummary
  onOpenFile: (path: string, line?: number) => void
  onOpenSettings: () => void
}

const SEVERITY_LABELS: Record<Severity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
}

function FindingItem({
  finding,
  onOpenFile,
}: {
  finding: SkillFinding
  onOpenFile: SecurityFindingsProps['onOpenFile']
}): JSX.Element {
  const { severity, title, explanation, path, line, excerpt, address } = finding
  return (
    <li className="finding">
      <div className="finding-head">
        <span className={`finding-severity finding-severity-${severity}`}>
          {SEVERITY_LABELS[severity]}
        </span>
        <span className="finding-title">{title}</span>
        <button
          type="button"
          className="finding-place mono"
          aria-label={line === undefined ? `Open ${path}` : `Open ${path} at line ${line}`}
          onClick={() => onOpenFile(path, line)}
        >
          {line === undefined ? path : `${path}:${line}`}
        </button>
      </div>
      {address ? <p className="finding-address mono">{address}</p> : null}
      <p className="finding-explanation">{explanation}</p>
      {excerpt ? <pre className="finding-excerpt">{excerpt}</pre> : null}
    </li>
  )
}

function UnscannedFiles({ files }: { files: string[] }): JSX.Element | null {
  if (files.length === 0) return null
  return (
    <details className="unscanned-files">
      <summary>
        {files.length === 1 ? '1 file wasn’t scanned' : `${files.length} files weren’t scanned`}
      </summary>
      <p>Only text can be scanned, so images, archives and similar files are skipped.</p>
      <ul>
        {files.map((file) => (
          <li key={file} className="mono">
            {file}
          </li>
        ))}
      </ul>
    </details>
  )
}

/** What the Skill Scan of a Skill's latest version found. */
export function SecurityFindings({
  skill,
  onOpenFile,
  onOpenSettings,
}: SecurityFindingsProps): JSX.Element {
  const { scan } = skill
  const olderInstalled = skill.perTarget.some((target) => target.state === 'update-available')
  return (
    <section className="security-findings" aria-label="Security findings">
      <h2 className="security-findings-title">Security findings</h2>
      {scan.state === 'off' ? (
        <p className="security-findings-status">
          Scanning is off.{' '}
          <button type="button" className="fact-action" onClick={onOpenSettings}>
            Open Settings
          </button>
        </p>
      ) : scan.state === 'pending' ? (
        <p className="security-findings-status">Not scanned yet</p>
      ) : scan.state === 'refused' ? (
        <p className="security-findings-status">
          This skill can’t be installed or scanned because {scan.reason}.
        </p>
      ) : (
        <>
          {olderInstalled ? (
            <p className="security-findings-status" role="note">
              This is about the registry’s latest version, not the older one you have installed.
            </p>
          ) : null}
          {scan.findings.length === 0 ? (
            <p className="security-findings-status">No known problems found</p>
          ) : (
            <ul className="finding-list" aria-label="Findings">
              {scan.findings.map((finding, index) => (
                <FindingItem
                  key={`${finding.fingerprint}-${index}`}
                  finding={finding}
                  onOpenFile={onOpenFile}
                />
              ))}
            </ul>
          )}
          <UnscannedFiles files={scan.unscannedFiles} />
        </>
      )}
    </section>
  )
}
