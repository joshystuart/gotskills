import { useEffect, useId, type JSX, type ReactNode } from 'react'

interface ConfirmDialogProps {
  title: string
  children: ReactNode
  confirmLabel: string
  confirmDisabled: boolean
  /** Longer content below the question, which a screen reader doesn't read out at once. */
  details?: ReactNode
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  confirmDisabled,
  details,
  onConfirm,
  onCancel,
}: ConfirmDialogProps): JSX.Element {
  const id = useId()

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') onCancel()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onCancel])

  return (
    <div className="modal-backdrop" role="presentation" onClick={onCancel}>
      <div
        className={details ? 'modal modal-wide' : 'modal'}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-desc`}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={`${id}-title`} className="modal-title">
          {title}
        </h2>
        <div className="modal-body">
          <div id={`${id}-desc`}>{children}</div>
          {details}
        </div>
        <div className="modal-actions">
          <button type="button" className="secondary" autoFocus onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="danger" disabled={confirmDisabled} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
