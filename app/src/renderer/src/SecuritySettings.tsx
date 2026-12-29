import { useEffect, useState, type JSX } from 'react'
import type { SecuritySettingsApi } from '../../shared/ipc'
import { TrustedInstallers } from './TrustedInstallers'

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

export function SecuritySettings({ api }: { api: SecuritySettingsApi }): JSX.Element {
  const [scanSkills, setScanSkills] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void api
      .getScanSkills()
      .then((enabled) => {
        if (active) setScanSkills(enabled)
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
      await api.setScanSkills(!scanSkills)
      setScanSkills(!scanSkills)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="settings-section" aria-label="Security settings">
      <h2 className="settings-subtitle">Security</h2>
      <div className="settings-card">
        <div className="settings-row">
          <div className="settings-row-text">
            <span className="settings-row-label">Scan skills</span>
            <span className="settings-row-detail">
              Checks skills for signs of danger before they’re installed. When this is off, Auto
              Update installs changes without checking them.
            </span>
          </div>
          <button
            type="button"
            role="switch"
            className="switch"
            aria-label="Scan skills"
            aria-checked={scanSkills ?? true}
            disabled={scanSkills === null || saving}
            onClick={() => void toggle()}
          />
        </div>
        <TrustedInstallers api={api} />
      </div>
      {error ? (
        <p className="settings-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  )
}
