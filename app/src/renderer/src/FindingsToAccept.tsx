import { useId, type JSX } from 'react'
import type { SkillFinding, SkillSummary } from '../../shared/ipc'
import { FindingItem } from './FindingItem'

/** Why the user is asked about a Skill's findings. */
export function FindingsNotice({
  skill,
  changed,
}: {
  skill: SkillSummary
  /** True when these aren't the findings the user was deciding about. */
  changed: boolean
}): JSX.Element {
  return (
    <>
      {changed ? (
        <p className="findings-changed">
          The findings changed while you were deciding. These are the current ones.
        </p>
      ) : null}
      <p>
        A scan found signs of danger in “{skill.name}”. Accept them only if you know why they are
        there.
      </p>
    </>
  )
}

interface FindingsToAcceptProps {
  findings: SkillFinding[]
  /** The addresses the user chose to trust in every Skill. */
  trusted: string[]
  onTrustedChange: (trusted: string[]) => void
}

/** The findings that hold a Skill back, each with the choice to trust its address if that helps. */
export function FindingsToAccept({
  findings,
  trusted,
  onTrustedChange,
}: FindingsToAcceptProps): JSX.Element {
  const id = useId()
  const toggleTrust = (address: string): void =>
    onTrustedChange(
      trusted.includes(address)
        ? trusted.filter((other) => other !== address)
        : [...trusted, address]
    )
  return (
    <ul className="finding-list" aria-label="Findings to accept">
      {findings.map((finding, index) => {
        const { address, canTrustAddress } = finding
        const hintId = `${id}-trust-${index}`
        return (
          <FindingItem key={`${finding.fingerprint}-${index}`} finding={finding}>
            {address && canTrustAddress ? (
              <div className="finding-trust">
                <label>
                  <input
                    type="checkbox"
                    aria-describedby={hintId}
                    checked={trusted.includes(address)}
                    onChange={() => toggleTrust(address)}
                  />
                  Trust this address in every skill
                </label>
                <p id={hintId}>
                  Skills from any registry that run <span className="mono">{address}</span> won’t be
                  flagged, now or later.
                </p>
              </div>
            ) : null}
          </FindingItem>
        )
      })}
    </ul>
  )
}
