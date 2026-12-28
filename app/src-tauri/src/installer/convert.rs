//! Startup migration of legacy symlink installs into independent copies.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use rusqlite::Connection;

use crate::error::{AppError, AppResult};
use crate::types::{InstallMethod, InstallRecord};

use super::records::{read_install_records, read_occupancy, upsert_install_record};
use super::skill_tree::{Limits, SkillTree};
use super::targets::{target_install_path, SHARED_TARGET};

fn is_symlink(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink())
}

fn resolves_to(link: &Path, target: &Path) -> bool {
    match (fs::canonicalize(link), fs::canonicalize(target)) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

fn remove_tree(path: &Path) -> io::Result<()> {
    match fs::symlink_metadata(path) {
        Ok(m) if m.is_dir() => fs::remove_dir_all(path),
        Ok(_) => fs::remove_file(path),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e),
    }
}

/// Links inside the copied skill may reach the rest of `mirror` when the skill
/// is in it, and otherwise nothing beyond the skill's own folder.
fn replace_link_with_copy(link: &Path, mirror: &Path) -> AppResult<()> {
    let mut staging = link.as_os_str().to_owned();
    staging.push(".gotskills-copy");
    let staging = PathBuf::from(staging);
    if is_symlink(link) {
        let source = fs::canonicalize(link)?;
        let in_mirror = fs::canonicalize(mirror).is_ok_and(|mirror| source.starts_with(mirror));
        let boundary = if in_mirror { mirror } else { &source };
        let skill = SkillTree::resolve(&source, boundary, Limits::GIT)
            .map_err(|error| AppError::failed(error.to_string()))?;
        remove_tree(&staging)?;
        skill.copy_to(&staging)?;
        fs::remove_file(link)?;
    }
    if !link.exists() && staging.exists() {
        fs::rename(&staging, link)?;
    }
    Ok(())
}

fn copy_record(record: &InstallRecord, target: &str, path: &Path) -> InstallRecord {
    InstallRecord {
        target: target.to_string(),
        method: InstallMethod::Copy,
        paths: vec![path.to_string_lossy().into_owned()],
        ..record.clone()
    }
}

fn convert_own_folder(
    conn: &Connection,
    home: &Path,
    record: &InstallRecord,
    mirror: &Path,
) -> AppResult<()> {
    let own = target_install_path(home, &record.target, &record.folder_name);
    let shared = target_install_path(home, SHARED_TARGET, &record.folder_name);
    if resolves_to(&own, &shared)
        && read_occupancy(conn, SHARED_TARGET, &record.folder_name)?.is_none()
    {
        upsert_install_record(conn, &copy_record(record, SHARED_TARGET, &shared))?;
    }
    replace_link_with_copy(&own, mirror)?;
    upsert_install_record(conn, &copy_record(record, &record.target, &own))
}

fn convert_shared(conn: &Connection, home: &Path, record: &InstallRecord) -> AppResult<()> {
    let old_link = home
        .join(".cursor")
        .join("skills")
        .join(&record.folder_name);
    let shared = target_install_path(home, SHARED_TARGET, &record.folder_name);
    if is_symlink(&old_link) && resolves_to(&old_link, &shared) {
        fs::remove_file(&old_link)?;
    }
    upsert_install_record(conn, &copy_record(record, &record.target, &shared))
}

/// Turn every `symlink` install record into a real copy. Idempotent. Records
/// that cannot be converted are skipped and described in the returned warnings.
pub fn convert_symlink_installs(
    conn: &Connection,
    home: &Path,
    mirror_path_for: &dyn Fn(&str) -> PathBuf,
) -> AppResult<Vec<String>> {
    let mut warnings = Vec::new();
    for record in read_install_records(conn, &Default::default())? {
        if record.method != InstallMethod::Symlink {
            continue;
        }
        let outcome = if record.target == SHARED_TARGET {
            convert_shared(conn, home, &record)
        } else {
            convert_own_folder(conn, home, &record, &mirror_path_for(&record.registry_id))
        };
        if let Err(error) = outcome {
            warnings.push(format!(
                "could not convert {}@{}: {}",
                record.folder_name, record.target, error
            ));
        }
    }
    Ok(warnings)
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::installer::records::InstallRecordFilter;
    use crate::installer::test_support::*;
    use std::os::unix::fs::symlink;

    fn skill_folder(dir: &Path, body: &str) {
        fs::create_dir_all(dir).unwrap();
        fs::write(dir.join("SKILL.md"), body).unwrap();
    }

    fn legacy(
        target: &str,
        folder: &str,
        registry: &str,
        paths: &[&Path],
        at: &str,
    ) -> InstallRecord {
        InstallRecord {
            registry_id: registry.into(),
            folder_name: folder.into(),
            target: target.into(),
            content_hash: format!("hash-{folder}"),
            provenance_sha: format!("sha-{folder}"),
            method: InstallMethod::Symlink,
            paths: paths
                .iter()
                .map(|p| p.to_string_lossy().into_owned())
                .collect(),
            cli_version: "1.6.0".into(),
            installed_at: at.into(),
        }
    }

    fn sorted_records(conn: &Connection) -> Vec<InstallRecord> {
        let mut rows = read_install_records(conn, &InstallRecordFilter::default()).unwrap();
        rows.sort_by_key(|r| format!("{}/{}", r.target, r.folder_name));
        rows
    }

    fn names(dir: &Path) -> Vec<String> {
        let mut out: Vec<String> = fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        out.sort();
        out
    }

    fn no_mirror(_: &str) -> PathBuf {
        PathBuf::from("/nonexistent")
    }

    struct Linked {
        home: tempfile::TempDir,
        conn: Connection,
        source: PathBuf,
        link: PathBuf,
    }

    /// A legacy install whose link leads to `source`, relative to the home folder.
    fn linked(source: &str) -> Linked {
        let home = tempfile::tempdir().unwrap();
        let conn = database();
        let source = home.path().join(source);
        let link = home.path().join(".claude/skills/alpha");
        skill_folder(&source, "alpha body");
        fs::create_dir_all(link.parent().unwrap()).unwrap();
        symlink(&source, &link).unwrap();
        upsert_install_record(
            &conn,
            &legacy(
                "~/.claude/skills",
                "alpha",
                REGISTRY,
                &[&link],
                "2026-01-02T03:04:05.000Z",
            ),
        )
        .unwrap();
        Linked {
            home,
            conn,
            source,
            link,
        }
    }

    impl Linked {
        fn convert(&self) -> Vec<String> {
            let mirror = |id: &str| self.home.path().join("mirrors").join(id);
            convert_symlink_installs(&self.conn, self.home.path(), &mirror).unwrap()
        }
    }

    #[test]
    fn an_install_with_a_link_that_leaves_its_source_stays_a_symlink() {
        for source in ["mirrors/reg-a/skills/alpha", ".agents/skills/alpha"] {
            let f = linked(source);
            let secret = f.home.path().join("id_rsa");
            fs::write(&secret, "private key").unwrap();
            symlink(&secret, f.source.join("notes.txt")).unwrap();

            assert_eq!(
                f.convert(),
                ["could not convert alpha@~/.claude/skills: its link \"notes.txt\" points outside the repository's files"],
                "{source}"
            );
            assert!(is_symlink(&f.link), "{source}");
            assert_eq!(names(f.link.parent().unwrap()), ["alpha"]);
            let record = read_occupancy(&f.conn, "~/.claude/skills", "alpha").unwrap();
            assert_eq!(record.unwrap().method, InstallMethod::Symlink);
        }
    }

    #[test]
    fn an_install_linked_to_a_mirror_keeps_links_within_that_mirror() {
        let f = linked("mirrors/reg-a/skills/alpha");
        fs::write(f.home.path().join("mirrors/reg-a/LICENSE"), "licence").unwrap();
        symlink("../../LICENSE", f.source.join("LICENSE")).unwrap();

        assert!(f.convert().is_empty());

        assert!(!is_symlink(&f.link));
        assert_eq!(names(&f.link), ["LICENSE", "SKILL.md"]);
        assert_eq!(
            fs::read_to_string(f.link.join("LICENSE")).unwrap(),
            "licence"
        );
    }

    #[test]
    fn an_install_linked_to_a_whole_mirror_leaves_out_its_git_folder() {
        let f = linked("mirrors/reg-a");
        fs::create_dir_all(f.source.join(".git")).unwrap();
        fs::write(f.source.join(".git/config"), "https://user:token@host").unwrap();

        assert!(f.convert().is_empty());

        assert!(!is_symlink(&f.link));
        assert_eq!(names(&f.link), ["SKILL.md"]);
    }

    #[test]
    fn turns_old_layout_symlink_installs_into_independent_copies() {
        let home = tempfile::tempdir().unwrap();
        let conn = database();
        let claude = home.path().join(".claude/skills");
        let shared = home.path().join(".agents/skills");
        let cursor = home.path().join(".cursor/skills");
        skill_folder(&shared.join("alpha"), "alpha body");
        skill_folder(&shared.join("beta"), "beta body");
        fs::create_dir_all(&claude).unwrap();
        fs::create_dir_all(&cursor).unwrap();
        symlink(shared.join("alpha"), claude.join("alpha")).unwrap();
        symlink(shared.join("beta"), cursor.join("beta")).unwrap();

        upsert_install_record(
            &conn,
            &legacy(
                "~/.claude/skills",
                "alpha",
                "reg-a",
                &[&claude.join("alpha"), &shared.join("alpha")],
                "2026-01-02T03:04:05.000Z",
            ),
        )
        .unwrap();
        upsert_install_record(
            &conn,
            &legacy(
                "~/.agents/skills",
                "beta",
                "reg-b",
                &[&cursor.join("beta"), &shared.join("beta")],
                "2026-02-03T04:05:06.000Z",
            ),
        )
        .unwrap();

        assert!(convert_symlink_installs(&conn, home.path(), &no_mirror)
            .unwrap()
            .is_empty());

        assert!(fs::symlink_metadata(claude.join("alpha")).unwrap().is_dir());
        assert_eq!(
            fs::read_to_string(claude.join("alpha/SKILL.md")).unwrap(),
            "alpha body"
        );
        assert_eq!(names(&claude), vec!["alpha"]);
        assert_eq!(names(&shared), vec!["alpha", "beta"]);
        assert!(names(&cursor).is_empty());

        let rows = sorted_records(&conn);
        let summary: Vec<_> = rows
            .iter()
            .map(|r| {
                (
                    r.target.as_str(),
                    r.folder_name.as_str(),
                    r.registry_id.as_str(),
                    r.method,
                    r.paths.clone(),
                    r.cli_version.as_str(),
                    r.installed_at.as_str(),
                )
            })
            .collect();
        let path = |p: &Path| vec![p.to_string_lossy().into_owned()];
        assert_eq!(
            summary,
            vec![
                (
                    "~/.agents/skills",
                    "alpha",
                    "reg-a",
                    InstallMethod::Copy,
                    path(&shared.join("alpha")),
                    "1.6.0",
                    "2026-01-02T03:04:05.000Z"
                ),
                (
                    "~/.agents/skills",
                    "beta",
                    "reg-b",
                    InstallMethod::Copy,
                    path(&shared.join("beta")),
                    "1.6.0",
                    "2026-02-03T04:05:06.000Z"
                ),
                (
                    "~/.claude/skills",
                    "alpha",
                    "reg-a",
                    InstallMethod::Copy,
                    path(&claude.join("alpha")),
                    "1.6.0",
                    "2026-01-02T03:04:05.000Z"
                ),
            ]
        );

        let before = sorted_records(&conn);
        assert!(convert_symlink_installs(&conn, home.path(), &no_mirror)
            .unwrap()
            .is_empty());
        assert_eq!(sorted_records(&conn), before);
        assert_eq!(names(&claude), vec!["alpha"]);
        assert!(!claude.join("alpha.gotskills-copy").exists());
    }
}
