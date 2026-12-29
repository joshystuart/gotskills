//! What the user decided about findings: the ones they accepted, each in one
//! skill of one registry, and the addresses they trust in every skill.

use std::collections::{HashMap, HashSet};

use rusqlite::Connection;

use super::installers::{without_root_slash, TrustedInstallers};
use super::store::{read_scan, SkillKey};
use crate::db::transaction;
use crate::error::{AppError, AppResult};
use crate::types::{AcceptFindingsRequest, SkillFinding, SkillScan};

/// Every decision, as applied to saved results when they are read.
pub struct Decisions {
    pub trusted: TrustedInstallers,
    accepted: HashMap<SkillKey, HashSet<String>>,
}

impl Decisions {
    pub fn read(conn: &Connection) -> rusqlite::Result<Self> {
        let mut accepted: HashMap<SkillKey, HashSet<String>> = HashMap::new();
        let mut statement =
            conn.prepare("SELECT registry_id, folder_name, fingerprint FROM accepted_finding")?;
        let rows = statement.query_map([], |row| {
            Ok(((row.get(0)?, row.get(1)?), row.get::<_, String>(2)?))
        })?;
        for row in rows {
            let (skill, fingerprint) = row?;
            accepted.entry(skill).or_default().insert(fingerprint);
        }
        Ok(Decisions {
            trusted: read_trusted(conn)?,
            accepted,
        })
    }

    /// The fingerprints accepted in one skill.
    pub fn accepted_in(&self, skill: &SkillKey) -> Option<&HashSet<String>> {
        self.accepted.get(skill)
    }
}

pub fn read_trusted(conn: &Connection) -> rusqlite::Result<TrustedInstallers> {
    let added = conn
        .prepare("SELECT address FROM trusted_installer")?
        .query_map([], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    Ok(TrustedInstallers { added })
}

/// Trust an address that [`super::installers::can_be_trusted`].
pub fn trust(conn: &Connection, address: &str) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT OR IGNORE INTO trusted_installer (address) VALUES (?1)",
        [without_root_slash(address)],
    )?;
    Ok(())
}

/// False when the user hadn't added this address.
pub fn stop_trusting(conn: &Connection, address: &str) -> rusqlite::Result<bool> {
    let removed = conn.execute(
        "DELETE FROM trusted_installer WHERE address = ?1",
        [without_root_slash(address)],
    )?;
    Ok(removed > 0)
}

/// Save what the user chose about the findings they were shown, all of it or
/// nothing. A finding they didn't name is left as it is, even if it is new. One
/// that is cleared by trusting its address isn't accepted as well, so that it
/// comes back when the address is removed.
pub fn accept(conn: &Connection, request: &AcceptFindingsRequest) -> AppResult<()> {
    let skill = (request.registry_id.clone(), request.folder_name.clone());
    let Some(SkillScan::Done { findings, .. }) = read_scan(conn, &skill)? else {
        return Err(AppError::failed(
            "This skill has no findings to accept. Refresh and try again.",
        ));
    };
    let named: Vec<&SkillFinding> = findings
        .iter()
        .filter(|finding| request.fingerprints.contains(&finding.fingerprint))
        .collect();
    let trusts = |finding: &SkillFinding| {
        finding.can_trust_address
            && finding
                .address
                .as_ref()
                .is_some_and(|address| request.trust_addresses.contains(address))
    };
    for address in &request.trust_addresses {
        let is_named = |finding: &&&SkillFinding| finding.address.as_ref() == Some(address);
        if !named.iter().filter(is_named).any(|finding| trusts(finding)) {
            return Err(AppError::invalid(format!(
                "Trusting {address} wouldn’t clear any of these findings, so nothing was saved."
            )));
        }
    }
    transaction(conn, || {
        for address in &request.trust_addresses {
            trust(conn, address)?;
        }
        for finding in named {
            if finding.holds_back() && !trusts(finding) {
                conn.execute(
                    "INSERT OR IGNORE INTO accepted_finding (registry_id, folder_name, fingerprint)
                     VALUES (?1, ?2, ?3)",
                    [&skill.0, &skill.1, &finding.fingerprint],
                )?;
            }
        }
        Ok(())
    })
}
