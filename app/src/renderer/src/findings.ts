import type { SkillFinding, SkillScan, SkillSummary } from '../../shared/ipc'

/** Whether a finding makes its Skill a Flagged Skill. */
export function holdsBack({ severity, accepted }: SkillFinding): boolean {
  return !accepted && (severity === 'critical' || severity === 'high')
}

/** The findings that make a Skill a Flagged Skill until the user accepts them. */
export function findingsToAccept(scan: SkillScan): SkillFinding[] {
  return scan.state === 'done' ? scan.findings.filter(holdsBack) : []
}

export function isFlagged({ scan }: Pick<SkillSummary, 'scan'>): boolean {
  return findingsToAccept(scan).length > 0
}

export function sameFindings(some: SkillFinding[], others: SkillFinding[]): boolean {
  const identities = (findings: SkillFinding[]): string =>
    [...new Set(findings.map(({ fingerprint }) => fingerprint))].sort().join('\n')
  return identities(some) === identities(others)
}
