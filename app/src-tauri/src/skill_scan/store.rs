//! Saved Skill Scan results, one for each skill's latest version.

use std::collections::HashMap;

use rusqlite::{named_params, Connection, OptionalExtension};

use super::decisions::Decisions;
use super::{Finding, ScannedFiles, SCANNER_VERSION};
use crate::error::AppResult;
use crate::types::SkillScan;

/// Joins each skill to its saved result, if that is still current: the same
/// contents, the same scanner and, for a skill with links, the same registry
/// revision, because a link's target can change without changing the skill.
const CURRENT_SCAN: &str = "
    LEFT JOIN registry_sync_marker marker ON marker.registry_id = skill.registry_id
    LEFT JOIN skill_scan scan
      ON scan.registry_id = skill.registry_id
     AND scan.folder_name = skill.folder_name
     AND scan.content_hash = skill.head_content_hash
     AND scan.scanner_version = :scanner_version
     AND (scan.linked_revision IS NULL OR scan.linked_revision = marker.last_sync_revision)";

/// A skill's registry id and folder name.
pub type SkillKey = (String, String);

/// A skill whose latest version has no complete result.
pub struct SkillToScan {
    pub folder_name: String,
    pub content_hash: String,
}

/// The available skills of one registry that need a scan.
pub fn skills_to_scan(conn: &Connection, registry_id: &str) -> AppResult<Vec<SkillToScan>> {
    let mut statement = conn.prepare(&format!(
        "SELECT skill.folder_name, skill.head_content_hash
         FROM skill {CURRENT_SCAN}
         WHERE skill.registry_id = :registry_id
           AND skill.soft_deleted = 0
           AND skill.head_content_hash IS NOT NULL
           AND COALESCE(scan.complete, 0) = 0
         ORDER BY skill.folder_name"
    ))?;
    let skills = statement
        .query_map(
            named_params! { ":scanner_version": SCANNER_VERSION, ":registry_id": registry_id },
            |row| {
                Ok(SkillToScan {
                    folder_name: row.get(0)?,
                    content_hash: row.get(1)?,
                })
            },
        )?
        .collect::<Result<_, _>>()?;
    Ok(skills)
}

/// One available skill, whether or not it needs a scan.
pub fn available_skill(conn: &Connection, skill: &SkillKey) -> AppResult<Option<SkillToScan>> {
    let content_hash = conn
        .query_row(
            "SELECT head_content_hash FROM skill
             WHERE registry_id = ?1 AND folder_name = ?2
               AND soft_deleted = 0 AND head_content_hash IS NOT NULL",
            [&skill.0, &skill.1],
            |row| row.get(0),
        )
        .optional()?;
    Ok(content_hash.map(|content_hash| SkillToScan {
        folder_name: skill.1.clone(),
        content_hash,
    }))
}

/// What came of scanning one skill.
pub enum Outcome {
    Scanned(ScannedFiles),
    /// The installer won't install it, for this reason.
    Refused(String),
}

/// Save a skill's result over its last one. `linked_revision` is the registry
/// revision that was scanned, for a skill with links.
pub fn save_scan(
    conn: &Connection,
    registry_id: &str,
    skill: &SkillToScan,
    linked_revision: Option<&str>,
    outcome: &Outcome,
) -> AppResult<()> {
    let (complete, findings, unscanned, refusal) = match outcome {
        Outcome::Scanned(scan) => (scan.complete, &scan.findings[..], &scan.unscanned[..], None),
        Outcome::Refused(reason) => (true, &[][..], &[][..], Some(reason)),
    };
    conn.execute(
        "INSERT OR REPLACE INTO skill_scan (
           registry_id, folder_name, content_hash, linked_revision,
           scanner_version, complete, findings, unscanned_files, refusal
         ) VALUES (
           :registry_id, :folder_name, :content_hash, :linked_revision,
           :scanner_version, :complete, :findings, :unscanned_files, :refusal
         )",
        named_params! {
            ":registry_id": registry_id,
            ":folder_name": skill.folder_name,
            ":content_hash": skill.content_hash,
            ":linked_revision": linked_revision,
            ":scanner_version": SCANNER_VERSION,
            ":complete": complete,
            ":findings": serde_json::to_string(findings)?,
            ":unscanned_files": serde_json::to_string(unscanned)?,
            ":refusal": refusal,
        },
    )?;
    Ok(())
}

/// Every current result as the user sees it. One that can't be read is left out,
/// as if the skill wasn't scanned.
pub fn read_scans(conn: &Connection) -> AppResult<HashMap<SkillKey, SkillScan>> {
    read_current(conn, None)
}

/// The current result of one skill as the user sees it, if there is one.
pub fn read_scan(conn: &Connection, skill: &SkillKey) -> AppResult<Option<SkillScan>> {
    Ok(read_current(conn, Some(skill))?.remove(skill))
}

fn read_current(
    conn: &Connection,
    only: Option<&SkillKey>,
) -> AppResult<HashMap<SkillKey, SkillScan>> {
    let decisions = Decisions::read(conn)?;
    let mut statement = conn.prepare(&format!(
        "SELECT skill.registry_id, skill.folder_name, scan.findings, scan.unscanned_files, scan.refusal
         FROM skill {CURRENT_SCAN}
         WHERE scan.findings IS NOT NULL
           AND (:registry_id IS NULL
                OR (skill.registry_id = :registry_id AND skill.folder_name = :folder_name))"
    ))?;
    let rows = statement
        .query_map(
            named_params! {
                ":scanner_version": SCANNER_VERSION,
                ":registry_id": only.map(|(registry_id, _)| registry_id),
                ":folder_name": only.map(|(_, folder_name)| folder_name),
            },
            |row| {
                Ok((
                    (row.get(0)?, row.get(1)?),
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, Option<String>>(4)?,
                ))
            },
        )?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows
        .into_iter()
        .filter_map(|(skill, findings, unscanned_files, refusal)| {
            if let Some(reason) = refusal {
                return Some((skill, SkillScan::Refused { reason }));
            }
            let saved: Vec<Finding> = serde_json::from_str(&findings).ok()?;
            let accepted = decisions.accepted_in(&skill);
            let mut findings: Vec<_> = saved
                .iter()
                .map(|finding| finding.shown(&decisions.trusted, accepted))
                .collect();
            findings.sort_by_key(|finding| std::cmp::Reverse(finding.severity));
            let scan = SkillScan::Done {
                findings,
                unscanned_files: serde_json::from_str(&unscanned_files).ok()?,
            };
            Some((skill, scan))
        })
        .collect())
}
