import { useState, type JSX } from 'react'
import type {
  InstallTargetId,
  InstallTargetStatus,
  SkillFinding,
  SkillSummary,
} from '../../shared/ipc'
import { replaceTargetLabel } from './cataloguePresentation'
import { ConfirmDialog } from './ConfirmDialog'
import { FindingsNotice, FindingsToAccept } from './FindingsToAccept'

/** What the user can be asked about; `accept` only accepts the findings. */
type DialogAction = 'install' | 'repair' | 'replace' | 'accept'

/** What the user asked for. An update that needs an answer opens the review instead of a dialog. */
export type SkillAction = DialogAction | 'update'

export interface SkillActionRequest<Action extends SkillAction = SkillAction> {
  action: Action
  skill: SkillSummary
  targets: InstallTargetId[]
  /**
   * The findings to accept, as they were when the user was asked. One that arrives later isn't
   * among them, so the backend still holds the Skill back.
   */
  findings: SkillFinding[]
}

/** An action that waits for the user's answer. */
export interface PendingSkillAction extends SkillActionRequest<DialogAction> {
  /** True when the user was already asked, and the findings have changed since. */
  findingsChanged: boolean
}

interface SkillActionDialogProps {
  pending: PendingSkillAction
  targets: InstallTargetStatus[]
  busy: boolean
  onConfirm: (trustAddresses: string[]) => void
  onCancel: () => void
}

const TITLES: Record<DialogAction, string> = {
  install: 'Install skill?',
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
  return (
    <ConfirmDialog
      title={TITLES[action]}
      confirmLabel={confirmLabel(pending)}
      confirmDisabled={busy}
      details={
        findings.length > 0 ? (
          <FindingsToAccept findings={findings} trusted={trusted} onTrustedChange={setTrusted} />
        ) : undefined
      }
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
        <FindingsNotice skill={skill} changed={pending.findingsChanged} />
      ) : null}
    </ConfirmDialog>
  )
}
