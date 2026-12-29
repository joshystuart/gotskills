import { useState, type JSX } from 'react'
import type {
  InstallTargetId,
  InstallTargetStatus,
  SkillFinding,
  SkillSummary,
} from '../../shared/ipc'
import { replaceTargetLabel } from './cataloguePresentation'
import { ConfirmDialog } from './ConfirmDialog'
import { FindingItem } from './FindingItem'

/** What the user asked for; `accept` only accepts the findings. */
export type SkillAction = 'install' | 'update' | 'repair' | 'replace' | 'accept'

/** An action that waits for the user's answer. */
export interface PendingSkillAction {
  action: SkillAction
  skill: SkillSummary
  targets: InstallTargetId[]
  /**
   * The findings to accept, as they were when the user was asked. One that arrives later isn't
   * among them, so the backend still holds the Skill back.
   */
  findings: SkillFinding[]
}

interface SkillActionDialogProps {
  pending: PendingSkillAction
  targets: InstallTargetStatus[]
  busy: boolean
  onConfirm: (trustAddresses: string[]) => void
  onCancel: () => void
}

const TITLES: Record<SkillAction, string> = {
  install: 'Install skill?',
  update: 'Update skill?',
  repair: 'Repair skill?',
  replace: 'Replace skill?',
  accept: 'Accept findings?',
}

function confirmLabel({ action, findings }: PendingSkillAction): string {
  if (action === 'accept') return 'Accept findings'
  return findings.length > 0 ? `Accept and ${action}` : 'Replace'
}

/** Asks before an action that replaces a Skill or needs findings accepted, or both at once. */
export function SkillActionDialog({
  pending,
  targets,
  busy,
  onConfirm,
  onCancel,
}: SkillActionDialogProps): JSX.Element {
  const { action, skill, findings } = pending
  const [trusted, setTrusted] = useState<string[]>([])
  const toggleTrust = (address: string): void =>
    setTrusted((current) =>
      current.includes(address)
        ? current.filter((other) => other !== address)
        : [...current, address]
    )
  return (
    <ConfirmDialog
      title={TITLES[action]}
      confirmLabel={confirmLabel(pending)}
      confirmDisabled={busy}
      wide={findings.length > 0}
      onConfirm={() => onConfirm(trusted)}
      onCancel={onCancel}
    >
      {action === 'replace' ? (
        <>
          <p>
            Install “{skill.name}” from {skill.registryLabel} over the skill already in:
          </p>
          <ul className="modal-list">
            {pending.targets.map((target) => (
              <li key={target}>{replaceTargetLabel(targets, skill, target)}</li>
            ))}
          </ul>
        </>
      ) : null}
      {findings.length > 0 ? (
        <>
          <p>
            A scan found signs of danger in “{skill.name}”. Accept them only if you know why they
            are there.
          </p>
          <ul className="finding-list" aria-label="Findings to accept">
            {findings.map((finding, index) => {
              const { address, canTrustAddress } = finding
              return (
                <FindingItem key={`${finding.fingerprint}-${index}`} finding={finding}>
                  {address && canTrustAddress ? (
                    <div className="finding-trust">
                      <label>
                        <input
                          type="checkbox"
                          checked={trusted.includes(address)}
                          onChange={() => toggleTrust(address)}
                        />
                        Trust this address in every skill
                      </label>
                      <p>Skills from any registry that run it won’t be flagged, now or later.</p>
                    </div>
                  ) : null}
                </FindingItem>
              )
            })}
          </ul>
        </>
      ) : null}
    </ConfirmDialog>
  )
}
