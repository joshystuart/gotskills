import type { JSX } from 'react'
import type { RegistryRecord, SkillSummary } from '../../shared/ipc'
import { isInstalledLike, skillRegistryColour } from './cataloguePresentation'

interface ConflictNoteProps {
  skill: SkillSummary
  peers: SkillSummary[]
  registriesById: Map<string, RegistryRecord>
}

/**
 * Names the other Registries in a Skill Conflict and marks the one that holds the install.
 * Alarming on the side that is not installed, quiet on the side that is.
 */
export function ConflictNote({
  skill,
  peers,
  registriesById,
}: ConflictNoteProps): JSX.Element | null {
  if (peers.length === 0) return null
  return (
    <span className={`conflict-note${isInstalledLike(skill) ? ' installed' : ''}`}>
      <span className="conflict-note-label">Also supplied by</span>
      {peers.map((peer) => (
        <span key={peer.id} className="conflict-peer">
          <span
            className="dot"
            aria-hidden="true"
            style={{ background: skillRegistryColour(peer, registriesById) }}
          />
          {peer.registryLabel}
          {isInstalledLike(peer) ? (
            <span className="conflict-peer-installed">✓ installed</span>
          ) : null}
        </span>
      ))}
    </span>
  )
}
