import type { JSX } from 'react'
import type { InstallTargetStatus, RegistryRecord, SkillSummary } from '../../shared/ipc'
import type { ClickModifiers } from './catalogueSelection'
import { ConflictNote } from './ConflictNote'
import { InstallGlyph, UpdateIcon } from './InstallGlyph'
import {
  conflictPeers,
  installLevel,
  isInstalledLike,
  rowAttention,
  skillRegistryColour,
  targetAttention,
  targetState,
  targetsWithSkill,
} from './cataloguePresentation'
import { isFlagged } from './findings'
import { catalogueListTestIds as testIds } from './CatalogueList.testIds'

interface CatalogueListProps {
  skills: SkillSummary[]
  /** Every Skill in the Catalogue, so a Skill Conflict can name Registries outside the current view. */
  allSkills: SkillSummary[]
  targets: InstallTargetStatus[]
  selectedId: string | null
  /** Rows in the multi-selection; when empty, the open row shows as selected. */
  selectedIds: ReadonlySet<string>
  emptyMessage: string
  registriesById: Map<string, RegistryRecord>
  onRowClick: (skillId: string, modifiers: ClickModifiers) => void
}

function labelList(targets: InstallTargetStatus[]): string {
  return targets.map((target) => target.label).join(', ')
}

function InstalledCell({
  skill,
  targets,
}: {
  skill: SkillSummary
  targets: InstallTargetStatus[]
}): JSX.Element {
  const installed = targetsWithSkill(skill, targets)
  const attention = rowAttention(skill, targets)
  const ofTargets = targetAttention(skill, targets)
  const flagged = isFlagged(skill)
  const level = installLevel(skill, targets)
  const external = targets.filter((target) => targetState(skill, target.id) === 'external')
  const otherRegistry = targets.filter(
    (target) => targetState(skill, target.id) === 'other-registry'
  )
  if (installed.length === 0 && !attention) {
    return (
      <span className="installed-cell">
        <span className="sr-only">Not installed</span>
        <InstallGlyph level={level} />
      </span>
    )
  }
  const inNoTarget = installed.length + external.length + otherRegistry.length === 0
  const spoken = [
    ...(flagged ? ['Flagged'] : []),
    ...(inNoTarget ? ['Not installed'] : []),
    ...(installed.length > 0 ? [`Installed in ${labelList(installed)}`] : []),
    ...(ofTargets && !ofTargets.collision
      ? [`${ofTargets.label.text} in ${labelList(ofTargets.targets)}`]
      : []),
    ...(external.length > 0 ? [`External in ${labelList(external)}`] : []),
    ...(otherRegistry.length > 0
      ? [`Held by another registry in ${labelList(otherRegistry)}`]
      : []),
  ].join('. ')
  const detailed =
    flagged || external.length + otherRegistry.length > 0 || attention?.state === 'update-available'
  return (
    <span className="installed-cell">
      <span className="sr-only">{spoken}</span>
      {attention?.state === 'update-available' ? <UpdateIcon /> : <InstallGlyph level={level} />}
      {attention?.label.cellText ? (
        <span aria-hidden="true" className={`installed-attention agent-${attention.label.tone}`}>
          <span className="glyph">{attention.label.glyph}</span>
          <span>{attention.label.cellText}</span>
        </span>
      ) : null}
      <span role="tooltip" aria-hidden="true" className="installed-targets">
        {detailed ? spoken : labelList(installed)}
      </span>
    </span>
  )
}

export function CatalogueList({
  skills,
  allSkills,
  targets,
  selectedId,
  selectedIds,
  emptyMessage,
  registriesById,
  onRowClick,
}: CatalogueListProps): JSX.Element {
  const isSelected = (id: string): boolean =>
    selectedIds.size > 0 ? selectedIds.has(id) : id === selectedId
  return (
    <>
      <div className="catalogue-head" aria-hidden="true">
        <span>Skill</span>
        <span>Installed</span>
      </div>
      <div
        className="pane-body catalogue-list"
        role="listbox"
        aria-label="Skills"
        aria-multiselectable="true"
      >
        {skills.length === 0 ? (
          <p className="empty">{emptyMessage}</p>
        ) : (
          skills.map((skill) => (
            <button
              key={skill.id}
              type="button"
              role="option"
              data-testid={testIds.skillRow(skill.id)}
              aria-selected={isSelected(skill.id)}
              className={`skill-row${isSelected(skill.id) ? ' selected' : ''}${skill.softDeleted ? ' soft-deleted' : ''}`}
              onClick={(event) =>
                onRowClick(skill.id, { meta: event.metaKey, shift: event.shiftKey })
              }
            >
              <span className="skill-cell">
                <span className="skill-row-main">
                  <span
                    className="dot"
                    role="img"
                    aria-label={skill.registryLabel}
                    title={skill.registryLabel}
                    style={{ background: skillRegistryColour(skill, registriesById) }}
                  />
                  <span className="skill-name">{skill.name}</span>
                  {skill.conflict && !isInstalledLike(skill) ? (
                    <span className="skill-conflict" title="Skill Conflict">
                      Conflict
                    </span>
                  ) : null}
                </span>
                <span className="skill-desc">{skill.description}</span>
                <ConflictNote
                  skill={skill}
                  peers={conflictPeers(skill, allSkills, registriesById)}
                  registriesById={registriesById}
                />
              </span>
              <InstalledCell skill={skill} targets={targets} />
            </button>
          ))
        )}
      </div>
    </>
  )
}
