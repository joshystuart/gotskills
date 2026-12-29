import type { SkillFinding, SkillScan } from '../../shared/ipc'

/** The findings that make a Skill a Flagged Skill until the user accepts them. */
export function findingsToAccept(scan: SkillScan): SkillFinding[] {
  if (scan.state !== 'done') return []
  return scan.findings.filter(
    ({ severity, accepted }) => !accepted && (severity === 'critical' || severity === 'high')
  )
}
