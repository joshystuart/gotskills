import type { JSX, ReactNode } from 'react'
import type { Severity, SkillFinding } from '../../shared/ipc'

interface FindingItemProps {
  finding: SkillFinding
  /** Opens the file; without it, the place is plain text. */
  onOpenFile?: (path: string, line?: number) => void
  children?: ReactNode
}

const SEVERITY_LABELS: Record<Severity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
}

/** One Finding, with anything the user can decide about it as children. */
export function FindingItem({ finding, onOpenFile, children }: FindingItemProps): JSX.Element {
  const { severity, title, explanation, path, line, excerpt, address, accepted } = finding
  const place = line === undefined ? path : `${path}:${line}`
  return (
    <li className="finding">
      <div className="finding-head">
        <span className={`finding-severity finding-severity-${accepted ? 'accepted' : severity}`}>
          {SEVERITY_LABELS[severity]}
        </span>
        <span className="finding-title">{title}</span>
        {accepted ? <span className="finding-accepted">Accepted</span> : null}
        {onOpenFile ? (
          <button
            type="button"
            className="finding-place finding-open mono"
            aria-label={line === undefined ? `Open ${path}` : `Open ${path} at line ${line}`}
            onClick={() => onOpenFile(path, line)}
          >
            {place}
          </button>
        ) : (
          <span className="finding-place mono">{place}</span>
        )}
      </div>
      {address ? <p className="finding-address mono">{address}</p> : null}
      <p className="finding-explanation">{explanation}</p>
      {excerpt ? <pre className="finding-excerpt">{excerpt}</pre> : null}
      {children}
    </li>
  )
}
