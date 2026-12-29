import { useEffect, useState, type FormEvent, type JSX } from 'react'
import type { SecuritySettingsApi, TrustedInstaller } from '../../shared/ipc'

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function InstallerRow({
  installer,
  disabled,
  onRemove,
}: {
  installer: TrustedInstaller
  disabled: boolean
  onRemove: (address: string) => void
}): JSX.Element {
  const { address, tool } = installer
  return (
    <li className="trusted-installer">
      <span className="trusted-installer-text">
        {tool ? <span>{tool}</span> : null}
        <span className="trusted-installer-address mono">{address}</span>
      </span>
      {tool ? (
        <span className="trusted-installer-note">Built in</span>
      ) : (
        <button
          type="button"
          className="fact-action"
          aria-label={`Remove ${address}`}
          disabled={disabled}
          onClick={() => onRemove(address)}
        >
          Remove
        </button>
      )}
    </li>
  )
}

/** The addresses whose installers don't flag a Skill. The user's own come first. */
export function TrustedInstallers({ api }: { api: SecuritySettingsApi }): JSX.Element {
  const [installers, setInstallers] = useState<TrustedInstaller[]>([])
  const [address, setAddress] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    api
      .listTrustedInstallers()
      .then((list) => {
        if (active) setInstallers(list)
      })
      .catch((cause: unknown) => {
        if (active) setError(errorMessage(cause))
      })
    return () => {
      active = false
    }
  }, [api])

  async function save(change: () => Promise<void>): Promise<void> {
    setSaving(true)
    setError(null)
    try {
      await change()
      setInstallers(await api.listTrustedInstallers())
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setSaving(false)
    }
  }

  function onAdd(event: FormEvent): void {
    event.preventDefault()
    void save(async () => {
      await api.addTrustedInstaller(address)
      setAddress('')
    })
  }

  const added = installers.filter((installer) => !installer.tool)
  const builtIn = installers.filter((installer) => installer.tool)
  return (
    <div className="trusted-installers">
      <div className="settings-row-text">
        <span className="settings-row-label">Trusted installers</span>
        <span className="settings-row-detail">
          Skills that run these installers aren’t flagged. Whoever controls an address can change
          what it runs.
        </span>
      </div>
      <form
        className="trusted-installer-form"
        aria-label="Add a trusted installer"
        onSubmit={onAdd}
      >
        <input
          className="field-input"
          type="text"
          aria-label="Installer address"
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          placeholder="https://example.com/install.sh"
          autoComplete="off"
          spellCheck={false}
        />
        <button type="submit" className="secondary" disabled={saving || !address.trim()}>
          Add installer
        </button>
      </form>
      {error ? (
        <p className="settings-error" role="alert">
          {error}
        </p>
      ) : null}
      <ul className="trusted-installer-list" aria-label="Trusted installers">
        {[...added, ...builtIn].map((installer) => (
          <InstallerRow
            key={`${installer.tool ?? ''} ${installer.address}`}
            installer={installer}
            disabled={saving}
            onRemove={(removed) => void save(() => api.removeTrustedInstaller(removed))}
          />
        ))}
      </ul>
    </div>
  )
}
