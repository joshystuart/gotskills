import { useEffect, useState, type JSX } from 'react'
import type { GeneralSettingsApi } from '../../shared/ipc'

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

export function GeneralSettings({ api }: { api: GeneralSettingsApi }): JSX.Element {
  const [startAtLogin, setStartAtLogin] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void api
      .getStartAtLogin()
      .then((enabled) => {
        if (active) setStartAtLogin(enabled)
      })
      .catch((cause: unknown) => {
        if (active) setError(errorMessage(cause))
      })
    return () => {
      active = false
    }
  }, [api])

  async function toggle(): Promise<void> {
    setSaving(true)
    setError(null)
    try {
      await api.setStartAtLogin(!startAtLogin)
      setStartAtLogin(!startAtLogin)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="settings-section" aria-label="General settings">
      <h2 className="settings-subtitle">General</h2>
      <div className="settings-card">
        <div className="settings-row">
          <div className="settings-row-text">
            <span className="settings-row-label">Start at login</span>
            <span className="settings-row-detail">
              Starts in the menu bar, without opening the window
            </span>
          </div>
          <button
            type="button"
            role="switch"
            className="switch"
            aria-label="Start at login"
            aria-checked={startAtLogin ?? false}
            disabled={startAtLogin === null || saving}
            onClick={() => void toggle()}
          />
        </div>
      </div>
      {error ? (
        <p className="settings-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  )
}
