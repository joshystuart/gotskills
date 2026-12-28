//! Install a Skill from the local mirror into targets.

use std::fs;
use std::io;
use std::path::Path;

use chrono::{SecondsFormat, Utc};
use rusqlite::{Connection, OptionalExtension};

use crate::env::Environment;
use crate::error::{AppError, AppResult, Occupant};
use crate::types::{
    skill_id, InstallMethod, InstallRecord, InstallRequest, InstallResult, RegistrySource,
    TargetOutcome, TargetResult,
};

use super::copy::{install_copy, is_safe_folder_name};
use super::errors::redact_error;
use super::records::{read_occupancy, upsert_install_record};
use super::skill_tree::{Limits, SkillTree};
use super::targets::target_install_path;

/// Recorded as `cli_version`: the vendored `skills` CLI release whose copy
/// behaviour [`super::copy`] reproduces.
pub const INSTALLER_VERSION: &str = "1.7.0";

pub const REVISION_REFUSED_MESSAGE: &str = "Catalogue changed since you selected this skill. Refresh and re-select to install the current version.";

/// Everything an install needs besides the request.
pub struct InstallDeps<'a> {
    pub conn: &'a Connection,
    pub registry_id: &'a str,
    pub source: RegistrySource,
    pub mirror_path: &'a Path,
    pub environment: &'a Environment,
    /// Current mirror HEAD SHA (the caller validates it under the mirror lock).
    pub current_revision: &'a str,
    /// Moves a replaced real folder or file to the Trash; [`move_to_trash`] in production.
    pub trash: &'a dyn Fn(&Path) -> io::Result<()>,
}

/// Move `path` to the Trash, from where the user can restore it. On macOS this
/// uses `NSFileManager`, which needs no Apple Events permission under the
/// hardened runtime, unlike asking Finder.
pub fn move_to_trash(path: &Path) -> io::Result<()> {
    #[cfg_attr(not(target_os = "macos"), allow(unused_mut))]
    let mut context = trash::TrashContext::default();
    #[cfg(target_os = "macos")]
    {
        use trash::macos::{DeleteMethod, TrashContextExtMacos};
        context.set_delete_method(DeleteMethod::NsFileManager);
    }
    context.delete(path).map_err(io::Error::other)
}

struct SkillHead {
    content_hash: String,
    provenance_sha: String,
    skill_path: Option<String>,
}

fn read_skill_head(deps: &InstallDeps, folder_name: &str) -> AppResult<SkillHead> {
    let row: Option<(Option<String>, Option<String>, Option<String>)> = deps
        .conn
        .query_row(
            "SELECT head_content_hash, head_provenance_sha, skill_path
             FROM skill WHERE registry_id = ?1 AND folder_name = ?2 AND soft_deleted = 0",
            (deps.registry_id, folder_name),
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()?;
    match row {
        Some((Some(content_hash), Some(provenance_sha), skill_path))
            if !content_hash.is_empty() && !provenance_sha.is_empty() =>
        {
            Ok(SkillHead {
                content_hash,
                provenance_sha,
                skill_path,
            })
        }
        _ => Err(AppError::not_found(format!(
            "Skill \"{folder_name}\" is not in the catalogue"
        ))),
    }
}

fn assert_no_collision(deps: &InstallDeps, folder_name: &str, target: &str) -> AppResult<()> {
    let occupant = read_occupancy(deps.conn, target, folder_name)?;
    let collision = |message: String, occupant: Occupant| AppError::InstallationCollision {
        message,
        occupant,
        folder_name: folder_name.to_string(),
        target: target.to_string(),
    };
    match occupant {
        Some(record) if record.registry_id != deps.registry_id => Err(collision(
            format!(
                "\"{folder_name}\" is already installed for {target} from another registry. Uninstall it first."
            ),
            Occupant::Managed,
        )),
        None if target_install_path(&deps.environment.home, target, folder_name).exists() => {
            Err(collision(
                format!("\"{folder_name}\" already exists for {target} outside this app. Remove it first."),
                Occupant::External,
            ))
        }
        _ => Ok(()),
    }
}

fn is_external_real_entry(deps: &InstallDeps, folder_name: &str, target: &str) -> AppResult<bool> {
    let path = target_install_path(&deps.environment.home, target, folder_name);
    let real_entry =
        fs::symlink_metadata(&path).is_ok_and(|metadata| !metadata.file_type().is_symlink());
    Ok(real_entry && read_occupancy(deps.conn, target, folder_name)?.is_none())
}

fn install_one_target(
    deps: &InstallDeps,
    skill: &SkillTree,
    folder_name: &str,
    target: &str,
    trash_first: bool,
) -> TargetResult {
    let path = target_install_path(&deps.environment.home, target, folder_name);
    let failed = |error: String, present: bool| TargetResult {
        target: target.to_string(),
        outcome: TargetOutcome::Failed,
        method: InstallMethod::Copy,
        paths: if present {
            vec![path.to_string_lossy().into_owned()]
        } else {
            Vec::new()
        },
        error: Some(redact_error(&error)),
    };
    if trash_first {
        if let Err(error) = (deps.trash)(&path) {
            return failed(error.to_string(), path.exists());
        }
    }
    match install_copy(skill, &path) {
        Ok(_) if path.exists() => TargetResult {
            target: target.to_string(),
            outcome: TargetOutcome::Installed,
            method: InstallMethod::Copy,
            paths: vec![path.to_string_lossy().into_owned()],
            error: None,
        },
        Ok(_) => failed("install failed".to_string(), false),
        Err(error) => failed(error.to_string(), path.exists()),
    }
}

/// Install a Skill from the local mirror into the requested targets. The caller
/// holds the mirror lock and supplies the current HEAD revision. A skill with a
/// link that leaves the mirror, or that is past the [`Limits`], is refused before
/// any target is touched. Targets are otherwise independent: one may fail while
/// others succeed.
pub fn install_skill(deps: &InstallDeps, request: &InstallRequest) -> AppResult<InstallResult> {
    if request.mirror_revision != deps.current_revision {
        return Err(AppError::failed(REVISION_REFUSED_MESSAGE));
    }
    if !is_safe_folder_name(&request.folder_name) {
        return Err(AppError::invalid(
            "Invalid skill name: potential path traversal detected",
        ));
    }
    let head = read_skill_head(deps, &request.folder_name)?;
    for target in &request.targets {
        if !request.replace_targets.contains(target) {
            assert_no_collision(deps, &request.folder_name, target)?;
        }
    }

    let skill_dir = match &head.skill_path {
        Some(path) if !path.is_empty() => path
            .split('/')
            .fold(deps.mirror_path.to_path_buf(), |dir, part| dir.join(part)),
        _ => deps.mirror_path.join("skills").join(&request.folder_name),
    };
    if !fs::metadata(&skill_dir)
        .map(|m| m.is_dir())
        .unwrap_or(false)
    {
        return Err(AppError::not_found(format!(
            "Skill \"{}\" is missing from the local mirror",
            request.folder_name
        )));
    }
    let limits = match deps.source {
        RegistrySource::Git => Limits::GIT,
        RegistrySource::Local => Limits::NONE,
    };
    let skill = SkillTree::resolve(&skill_dir, deps.mirror_path, limits).map_err(|error| {
        AppError::failed(format!(
            "\"{}\" can't be installed: {error}",
            request.folder_name
        ))
    })?;

    let installed_at = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);
    let mut per_target = Vec::new();
    for target in &request.targets {
        let trash_first = request.replace_targets.contains(target)
            && is_external_real_entry(deps, &request.folder_name, target)?;
        let result = install_one_target(deps, &skill, &request.folder_name, target, trash_first);
        if result.outcome == TargetOutcome::Installed {
            upsert_install_record(
                deps.conn,
                &InstallRecord {
                    registry_id: deps.registry_id.to_string(),
                    folder_name: request.folder_name.clone(),
                    target: target.clone(),
                    content_hash: head.content_hash.clone(),
                    provenance_sha: head.provenance_sha.clone(),
                    method: result.method,
                    paths: result.paths.clone(),
                    cli_version: INSTALLER_VERSION.to_string(),
                    installed_at: installed_at.clone(),
                },
            )?;
        }
        per_target.push(result);
    }

    Ok(InstallResult {
        registry_id: deps.registry_id.to_string(),
        folder_name: request.folder_name.clone(),
        skill_id: skill_id(deps.registry_id, &request.folder_name),
        mirror_revision: request.mirror_revision.clone(),
        content_hash: head.content_hash,
        provenance_sha: head.provenance_sha,
        cli_version: INSTALLER_VERSION.to_string(),
        per_target,
        installed_at,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::installer::records::{read_install_records, InstallRecordFilter};
    use crate::installer::test_support::*;

    struct Fixture {
        home: tempfile::TempDir,
        mirror: tempfile::TempDir,
        conn: Connection,
        env: Environment,
    }

    fn fixture() -> Fixture {
        let home = tempfile::tempdir().unwrap();
        let mirror = tempfile::tempdir().unwrap();
        let conn = database();
        add_skill(&conn, REGISTRY, "alpha", "h1", false);
        write_mirror_skill(mirror.path(), "alpha", "alpha body");
        let env = Environment::fake_home(home.path());
        Fixture {
            home,
            mirror,
            conn,
            env,
        }
    }

    impl Fixture {
        fn deps(&self) -> InstallDeps<'_> {
            InstallDeps {
                conn: &self.conn,
                registry_id: REGISTRY,
                source: RegistrySource::Git,
                mirror_path: self.mirror.path(),
                environment: &self.env,
                current_revision: "rev1",
                trash: &no_trash,
            }
        }

        fn request(&self, targets: &[&str]) -> InstallRequest {
            InstallRequest {
                registry_id: REGISTRY.into(),
                folder_name: "alpha".into(),
                targets: targets.iter().map(|t| t.to_string()).collect(),
                mirror_revision: "rev1".into(),
                acknowledge_stale: None,
                replace_targets: Vec::new(),
            }
        }

        fn replacing(&self, targets: &[&str], replace: &[&str]) -> InstallRequest {
            InstallRequest {
                replace_targets: replace.iter().map(|t| t.to_string()).collect(),
                ..self.request(targets)
            }
        }

        #[cfg(unix)]
        fn link(&self, target: impl AsRef<Path>, skill_relative: &str) -> std::path::PathBuf {
            let link = self.mirror.path().join("skills/alpha").join(skill_relative);
            fs::create_dir_all(link.parent().unwrap()).unwrap();
            std::os::unix::fs::symlink(target, &link).unwrap();
            link
        }

        #[cfg(unix)]
        fn write_secret(&self) -> std::path::PathBuf {
            let secret = self.home.path().join(".ssh/id_rsa");
            fs::create_dir_all(secret.parent().unwrap()).unwrap();
            fs::write(&secret, "private key").unwrap();
            secret
        }

        #[cfg(unix)]
        fn installed_files(&self) -> Vec<String> {
            let mut names: Vec<String> =
                fs::read_dir(self.home.path().join(".claude/skills/alpha"))
                    .unwrap()
                    .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
                    .collect();
            names.sort();
            names
        }
    }

    #[test]
    fn installs_a_real_copy_into_each_target_and_records_it() {
        let f = fixture();
        let result = install_skill(
            &f.deps(),
            &f.request(&["~/.claude/skills", "~/.agents/skills"]),
        )
        .unwrap();

        let claude = f.home.path().join(".claude/skills/alpha");
        let shared = f.home.path().join(".agents/skills/alpha");
        assert_eq!(result.skill_id, "reg-a/alpha");
        assert_eq!(result.cli_version, "1.7.0");
        assert_eq!(result.content_hash, "h1");
        assert_eq!(result.provenance_sha, "sha-h1");
        assert_eq!(
            result.per_target,
            vec![
                TargetResult {
                    target: "~/.claude/skills".into(),
                    outcome: TargetOutcome::Installed,
                    method: InstallMethod::Copy,
                    paths: vec![claude.to_string_lossy().into_owned()],
                    error: None,
                },
                TargetResult {
                    target: "~/.agents/skills".into(),
                    outcome: TargetOutcome::Installed,
                    method: InstallMethod::Copy,
                    paths: vec![shared.to_string_lossy().into_owned()],
                    error: None,
                },
            ]
        );
        for dir in [&claude, &shared] {
            assert!(fs::symlink_metadata(dir).unwrap().is_dir());
            assert_eq!(
                fs::read_to_string(dir.join("SKILL.md")).unwrap(),
                "alpha body"
            );
        }
        assert!(!f.home.path().join(".cursor/skills/alpha").exists());

        let records = read_install_records(&f.conn, &InstallRecordFilter::default()).unwrap();
        assert_eq!(records.len(), 2);
        assert!(records.iter().all(|r| r.cli_version == "1.7.0"
            && r.registry_id == REGISTRY
            && r.content_hash == "h1"
            && r.method == InstallMethod::Copy));
    }

    #[test]
    fn refuses_a_changed_revision() {
        let f = fixture();
        let mut request = f.request(&["~/.claude/skills"]);
        request.mirror_revision = "other".into();
        let error = install_skill(&f.deps(), &request).unwrap_err();
        assert_eq!(error.message(), REVISION_REFUSED_MESSAGE);
        assert!(!f.home.path().join(".claude").exists());
    }

    #[test]
    fn rejects_unknown_skills_and_unsafe_names() {
        let f = fixture();
        let mut request = f.request(&["~/.claude/skills"]);
        request.folder_name = "ghost".into();
        assert!(matches!(
            install_skill(&f.deps(), &request),
            Err(AppError::NotFound { .. })
        ));
        request.folder_name = "../escape".into();
        assert!(matches!(
            install_skill(&f.deps(), &request),
            Err(AppError::InvalidInput { .. })
        ));
    }

    #[test]
    fn soft_deleted_skills_cannot_be_installed() {
        let f = fixture();
        add_skill(&f.conn, REGISTRY, "gone", "h2", true);
        let mut request = f.request(&["~/.claude/skills"]);
        request.folder_name = "gone".into();
        assert!(install_skill(&f.deps(), &request).is_err());
    }

    #[test]
    fn nested_layout_installs_by_folder_name_from_skill_path() {
        let f = fixture();
        f.conn
            .execute(
                "UPDATE skill SET folder_name = 'code-review', skill_path = 'skills/engineering/code-review' WHERE folder_name = 'alpha'",
                [],
            )
            .unwrap();
        let nested = f.mirror.path().join("skills/engineering/code-review");
        fs::create_dir_all(&nested).unwrap();
        fs::write(nested.join("SKILL.md"), "nested").unwrap();
        let mut request = f.request(&["~/.claude/skills"]);
        request.folder_name = "code-review".into();

        let result = install_skill(&f.deps(), &request).unwrap();

        assert_eq!(result.per_target[0].outcome, TargetOutcome::Installed);
        let installed = f.home.path().join(".claude/skills/code-review/SKILL.md");
        assert_eq!(fs::read_to_string(installed).unwrap(), "nested");
    }

    #[test]
    fn an_outside_skill_blocks_only_its_own_target() {
        for (outside, blocked, allowed, allowed_dir) in [
            (
                ".claude/skills",
                "~/.claude/skills",
                "~/.agents/skills",
                ".agents/skills",
            ),
            (
                ".agents/skills",
                "~/.agents/skills",
                "~/.claude/skills",
                ".claude/skills",
            ),
        ] {
            let f = fixture();
            let existing = f.home.path().join(outside).join("alpha");
            fs::create_dir_all(&existing).unwrap();
            fs::write(existing.join("SKILL.md"), "outside this app").unwrap();

            let error = install_skill(&f.deps(), &f.request(&[blocked])).unwrap_err();
            match &error {
                AppError::InstallationCollision {
                    occupant,
                    folder_name,
                    target,
                    ..
                } => {
                    assert_eq!(*occupant, Occupant::External);
                    assert_eq!(folder_name, "alpha");
                    assert_eq!(target, blocked);
                }
                other => panic!("{other:?}"),
            }
            assert!(error.message().contains("outside this app"));

            let result = install_skill(&f.deps(), &f.request(&[allowed])).unwrap();
            assert_eq!(result.per_target[0].outcome, TargetOutcome::Installed);
            assert!(f
                .home
                .path()
                .join(allowed_dir)
                .join("alpha/SKILL.md")
                .exists());
            assert_eq!(
                fs::read_to_string(existing.join("SKILL.md")).unwrap(),
                "outside this app"
            );
        }
    }

    #[test]
    fn another_registrys_install_is_a_managed_collision() {
        let f = fixture();
        add_registry(&f.conn, "reg-b", true, false);
        upsert_install_record(
            &f.conn,
            &crate::installer::records::fixtures::record("~/.claude/skills", "alpha", "reg-b"),
        )
        .unwrap();
        let error = install_skill(&f.deps(), &f.request(&["~/.claude/skills"])).unwrap_err();
        assert!(matches!(
            error,
            AppError::InstallationCollision {
                occupant: Occupant::Managed,
                ..
            }
        ));
        assert!(error.message().contains("another registry"));
    }

    #[test]
    fn reinstalling_over_our_own_record_replaces_the_copy() {
        let f = fixture();
        install_skill(&f.deps(), &f.request(&["~/.claude/skills"])).unwrap();
        let installed = f.home.path().join(".claude/skills/alpha");
        fs::write(installed.join("stale.txt"), "stale").unwrap();
        fs::write(f.mirror.path().join("skills/alpha/SKILL.md"), "v2").unwrap();

        let result = install_skill(&f.deps(), &f.request(&["~/.claude/skills"])).unwrap();

        assert_eq!(result.per_target[0].outcome, TargetOutcome::Installed);
        assert_eq!(
            fs::read_to_string(installed.join("SKILL.md")).unwrap(),
            "v2"
        );
        assert!(!installed.join("stale.txt").exists());
    }

    #[test]
    fn one_target_can_fail_while_another_succeeds() {
        let f = fixture();
        fs::write(f.home.path().join("blocker"), "a file, not a folder").unwrap();

        let result = install_skill(
            &f.deps(),
            &f.request(&["~/.claude/skills", "~/blocker/skills"]),
        )
        .unwrap();

        assert_eq!(result.per_target[0].outcome, TargetOutcome::Installed);
        assert_eq!(result.per_target[1].outcome, TargetOutcome::Failed);
        assert!(result.per_target[1].error.is_some());
        let records = read_install_records(&f.conn, &InstallRecordFilter::default()).unwrap();
        assert_eq!(records.len(), 1);
        assert_eq!(records[0].target, "~/.claude/skills");
    }

    #[cfg(unix)]
    #[test]
    fn a_listed_external_symlink_loses_only_its_link() {
        let f = fixture();
        let own = f.home.path().join("my-skills/alpha");
        fs::create_dir_all(&own).unwrap();
        fs::write(own.join("SKILL.md"), "my own copy").unwrap();
        let link = f.home.path().join(".agents/skills/alpha");
        fs::create_dir_all(link.parent().unwrap()).unwrap();
        std::os::unix::fs::symlink(&own, &link).unwrap();

        let result = install_skill(
            &f.deps(),
            &f.replacing(&["~/.agents/skills"], &["~/.agents/skills"]),
        )
        .unwrap();

        assert_eq!(result.per_target[0].outcome, TargetOutcome::Installed);
        assert!(fs::symlink_metadata(&link).unwrap().is_dir());
        assert_eq!(
            fs::read_to_string(link.join("SKILL.md")).unwrap(),
            "alpha body"
        );
        assert_eq!(
            fs::read_to_string(own.join("SKILL.md")).unwrap(),
            "my own copy"
        );
        assert_eq!(fs::read_dir(&own).unwrap().count(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn a_link_leaving_the_mirror_refuses_the_install_and_keeps_the_installed_copy() {
        let f = fixture();
        let request = f.request(&["~/.claude/skills"]);
        install_skill(&f.deps(), &request).unwrap();
        let secret = f.write_secret();
        f.link(&secret, "docs/notes.txt");

        let error = install_skill(&f.deps(), &request).unwrap_err();

        assert_eq!(
            error.message(),
            "\"alpha\" can't be installed: its link \"docs/notes.txt\" points outside the repository's files"
        );
        assert_eq!(f.installed_files(), ["SKILL.md"]);
    }

    #[cfg(unix)]
    #[test]
    fn every_way_out_of_the_mirror_is_refused() {
        let f = fixture();
        let secret = f.write_secret();
        let mirror = f.mirror.path();
        for git_dir in [".git", ".GIT"] {
            fs::create_dir_all(mirror.join(git_dir)).unwrap();
            fs::write(mirror.join(git_dir).join("config"), "credentials").unwrap();
        }
        fs::create_dir_all(mirror.join("shared")).unwrap();
        std::os::unix::fs::symlink(&secret, mirror.join("shared/notes.txt")).unwrap();
        let climbing = format!("{}{}", "../".repeat(40), secret.display());

        for (target, name, reported) in [
            (Path::new(&climbing), "relative.txt", "relative.txt"),
            (secret.parent().unwrap(), "folder", "folder"),
            (Path::new("../../shared/notes.txt"), "chain", "chain"),
            (Path::new("../../shared"), "shared", "shared/notes.txt"),
            (Path::new("../../.git/config"), "config", "config"),
            (Path::new("../../.GIT/config"), "config", "config"),
            (&secret, "metadata.json", "metadata.json"),
            (&secret, "__pycache__/a.pyc", "__pycache__/a.pyc"),
        ] {
            let link = f.link(target, name);

            let error = install_skill(&f.deps(), &f.request(&["~/.claude/skills"])).unwrap_err();

            assert_eq!(
                error.message(),
                format!("\"alpha\" can't be installed: its link \"{reported}\" points outside the repository's files")
            );
            assert!(!f.home.path().join(".claude").exists(), "{name}");
            fs::remove_file(link).unwrap();
        }
    }

    #[cfg(unix)]
    #[test]
    fn links_inside_the_mirror_install_as_real_files_and_broken_ones_are_skipped() {
        let f = fixture();
        let mirror = f.mirror.path();
        fs::create_dir_all(mirror.join("shared/deep")).unwrap();
        fs::write(mirror.join("LICENSE"), "licence").unwrap();
        fs::write(mirror.join("shared/deep/guide.md"), "guide").unwrap();
        fs::write(mirror.join("shared/metadata.json"), "{}").unwrap();
        f.link("../../LICENSE", "LICENSE");
        f.link("LICENSE", "COPYING");
        f.link(mirror.join("shared"), "shared");
        f.link("../../shared", "again");
        f.link("missing.txt", "broken");

        let result = install_skill(&f.deps(), &f.request(&["~/.claude/skills"])).unwrap();

        assert_eq!(result.per_target[0].outcome, TargetOutcome::Installed);
        assert_eq!(
            f.installed_files(),
            ["COPYING", "LICENSE", "SKILL.md", "again", "shared"]
        );
        let installed = f.home.path().join(".claude/skills/alpha");
        for (path, text) in [
            ("LICENSE", "licence"),
            ("COPYING", "licence"),
            ("shared/deep/guide.md", "guide"),
            ("again/deep/guide.md", "guide"),
        ] {
            let path = installed.join(path);
            assert_eq!(fs::read_to_string(&path).unwrap(), text);
            assert!(fs::symlink_metadata(&path).unwrap().is_file());
        }
        assert!(fs::symlink_metadata(installed.join("shared"))
            .unwrap()
            .is_dir());
        assert!(!installed.join("shared/metadata.json").exists());
    }

    #[cfg(unix)]
    #[test]
    fn a_linked_skill_folder_or_parent_must_stay_inside_the_mirror() {
        use std::os::unix::fs::symlink;
        for linked in ["skills", "skills/alpha"] {
            for inside in [true, false] {
                let f = fixture();
                let outside = tempfile::tempdir().unwrap();
                let moved = if inside {
                    f.mirror.path().join("moved")
                } else {
                    outside.path().join("moved")
                };
                let linked = f.mirror.path().join(linked);
                fs::rename(&linked, &moved).unwrap();
                symlink(&moved, &linked).unwrap();

                let result = install_skill(&f.deps(), &f.request(&["~/.claude/skills"]));

                if inside {
                    result.unwrap();
                    assert_eq!(f.installed_files(), ["SKILL.md"]);
                } else {
                    assert_eq!(
                        result.unwrap_err().message(),
                        "\"alpha\" can't be installed: its folder links outside the repository's files"
                    );
                    assert!(!f.home.path().join(".claude").exists());
                }
            }
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_link_that_never_ends_refuses_the_install_and_keeps_the_installed_copy() {
        let contains = "points to a folder that contains it";
        for (target, name, reason) in [
            (".", "loop", format!("\"loop\" {contains}")),
            ("..", "docs/up", format!("\"docs/up\" {contains}")),
            ("../..", "repository", format!("\"repository\" {contains}")),
            (
                "../../shared",
                "shared",
                format!("\"shared/back\" {contains}"),
            ),
            (
                "itself",
                "itself",
                "\"itself\" can't be resolved".to_string(),
            ),
        ] {
            let f = fixture();
            let request = f.request(&["~/.claude/skills"]);
            install_skill(&f.deps(), &request).unwrap();
            let shared = f.mirror.path().join("shared");
            fs::create_dir_all(&shared).unwrap();
            std::os::unix::fs::symlink("../skills/alpha", shared.join("back")).unwrap();
            f.link(target, name);

            let error = install_skill(&f.deps(), &request).unwrap_err();

            assert_eq!(
                error.message(),
                format!("\"alpha\" can't be installed: its link {reason}")
            );
            assert_eq!(f.installed_files(), ["SKILL.md"]);
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_skill_whose_links_multiply_past_a_limit_is_refused_and_keeps_the_installed_copy() {
        use std::os::unix::fs::symlink;
        type Build = fn(&Path);
        let doubling: Build = |shared| {
            for level in 0..15 {
                let dir = shared.join(level.to_string());
                fs::create_dir(&dir).unwrap();
                for name in ["a", "b"] {
                    symlink(format!("../{}", level + 1), dir.join(name)).unwrap();
                }
            }
            fs::create_dir(shared.join("15")).unwrap();
        };
        let repeated_file: Build = |shared| {
            fs::create_dir(shared.join("0")).unwrap();
            let file = fs::File::create(shared.join("0/a")).unwrap();
            file.set_len(200_000_000).unwrap();
            symlink("a", shared.join("0/b")).unwrap();
            symlink("a", shared.join("0/c")).unwrap();
        };
        let chain: Build = |shared| {
            for level in 0..300 {
                let dir = shared.join(level.to_string());
                fs::create_dir(&dir).unwrap();
                symlink(format!("../{}", level + 1), dir.join("a")).unwrap();
            }
            fs::create_dir(shared.join("300")).unwrap();
        };
        for (build, reason) in [
            (doubling, "it has more than 20,000 files and folders"),
            (repeated_file, "it is larger than 500 MB"),
            (chain, "its folders are nested too deeply"),
        ] {
            let f = fixture();
            let request = f.request(&["~/.claude/skills"]);
            install_skill(&f.deps(), &request).unwrap();
            let shared = f.mirror.path().join("shared");
            fs::create_dir(&shared).unwrap();
            build(&shared);
            f.link("../../shared/0", "shared");

            let error = install_skill(&f.deps(), &request).expect_err(reason);

            assert_eq!(
                error.message(),
                format!("\"alpha\" can't be installed: {reason}")
            );
            assert_eq!(f.installed_files(), ["SKILL.md"]);
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_link_that_only_resolves_once_the_install_has_started_is_not_followed() {
        let f = fixture();
        f.write_secret();
        fs::create_dir_all(f.home.path().join(".claude/skills")).unwrap();
        let through_install = f
            .home
            .path()
            .join(".claude/skills/alpha/../../../.ssh/id_rsa");
        f.link(through_install, "notes.txt");

        install_skill(&f.deps(), &f.request(&["~/.claude/skills"])).unwrap();

        assert_eq!(f.installed_files(), ["SKILL.md"]);
    }

    #[cfg(unix)]
    #[test]
    fn a_refused_install_leaves_the_external_folder_it_would_replace() {
        let f = fixture();
        let existing = f.home.path().join(".claude/skills/alpha");
        fs::create_dir_all(&existing).unwrap();
        fs::write(existing.join("own.md"), "outside this app").unwrap();
        f.link(f.write_secret(), "notes.txt");
        let trash = |path: &Path| fs::remove_dir_all(path);
        let deps = InstallDeps {
            trash: &trash,
            ..f.deps()
        };

        let result = install_skill(
            &deps,
            &f.replacing(&["~/.claude/skills"], &["~/.claude/skills"]),
        );

        assert!(result.is_err());
        assert_eq!(f.installed_files(), ["own.md"]);
    }

    #[test]
    fn a_listed_external_folder_goes_to_the_trash_and_is_replaced() {
        let f = fixture();
        let existing = f.home.path().join(".claude/skills/alpha");
        fs::create_dir_all(&existing).unwrap();
        fs::write(existing.join("SKILL.md"), "outside this app").unwrap();
        let bin = tempfile::tempdir().unwrap();
        let trashed = std::cell::RefCell::new(Vec::new());
        let trash = |path: &Path| {
            trashed.borrow_mut().push(path.to_path_buf());
            fs::rename(path, bin.path().join("alpha"))
        };
        let deps = InstallDeps {
            trash: &trash,
            ..f.deps()
        };

        let result = install_skill(
            &deps,
            &f.replacing(&["~/.claude/skills"], &["~/.claude/skills"]),
        )
        .unwrap();

        assert_eq!(result.per_target[0].outcome, TargetOutcome::Installed);
        assert_eq!(*trashed.borrow(), vec![existing.clone()]);
        assert_eq!(
            fs::read_to_string(bin.path().join("alpha/SKILL.md")).unwrap(),
            "outside this app"
        );
        assert_eq!(
            fs::read_to_string(existing.join("SKILL.md")).unwrap(),
            "alpha body"
        );
        let records = read_install_records(&f.conn, &InstallRecordFilter::default()).unwrap();
        assert_eq!(records.len(), 1);
        assert_eq!(records[0].target, "~/.claude/skills");
        assert_eq!(records[0].registry_id, REGISTRY);
    }

    #[test]
    fn a_listed_external_file_goes_to_the_trash_and_is_replaced() {
        let f = fixture();
        let existing = f.home.path().join(".claude/skills/alpha");
        fs::create_dir_all(existing.parent().unwrap()).unwrap();
        fs::write(&existing, "a plain file").unwrap();
        let bin = tempfile::tempdir().unwrap();
        let trashed = std::cell::RefCell::new(Vec::new());
        let trash = |path: &Path| {
            trashed.borrow_mut().push(path.to_path_buf());
            fs::rename(path, bin.path().join("alpha"))
        };
        let deps = InstallDeps {
            trash: &trash,
            ..f.deps()
        };

        let result = install_skill(
            &deps,
            &f.replacing(&["~/.claude/skills"], &["~/.claude/skills"]),
        )
        .unwrap();

        assert_eq!(result.per_target[0].outcome, TargetOutcome::Installed);
        assert_eq!(*trashed.borrow(), vec![existing.clone()]);
        assert_eq!(
            fs::read_to_string(bin.path().join("alpha")).unwrap(),
            "a plain file"
        );
        assert_eq!(
            fs::read_to_string(existing.join("SKILL.md")).unwrap(),
            "alpha body"
        );
    }

    #[test]
    fn an_unlisted_collision_refuses_the_whole_request_before_writing() {
        let f = fixture();
        for dir in [".claude/skills/alpha", ".agents/skills/alpha"] {
            let existing = f.home.path().join(dir);
            fs::create_dir_all(&existing).unwrap();
            fs::write(existing.join("SKILL.md"), "outside this app").unwrap();
        }

        let error = install_skill(
            &f.deps(),
            &f.replacing(
                &["~/.claude/skills", "~/.agents/skills", "~/.cursor/skills"],
                &["~/.claude/skills"],
            ),
        )
        .unwrap_err();

        match &error {
            AppError::InstallationCollision { target, .. } => {
                assert_eq!(target, "~/.agents/skills")
            }
            other => panic!("{other:?}"),
        }
        for dir in [".claude/skills/alpha", ".agents/skills/alpha"] {
            assert_eq!(
                fs::read_to_string(f.home.path().join(dir).join("SKILL.md")).unwrap(),
                "outside this app"
            );
        }
        assert!(!f.home.path().join(".cursor").exists());
        assert!(
            read_install_records(&f.conn, &InstallRecordFilter::default())
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn replacing_another_registrys_install_deletes_it_and_records_this_registry() {
        let f = fixture();
        add_registry(&f.conn, "reg-b", true, false);
        upsert_install_record(
            &f.conn,
            &crate::installer::records::fixtures::record("~/.claude/skills", "alpha", "reg-b"),
        )
        .unwrap();
        let existing = f.home.path().join(".claude/skills/alpha");
        fs::create_dir_all(&existing).unwrap();
        fs::write(existing.join("SKILL.md"), "from reg-b").unwrap();
        fs::write(existing.join("extra.md"), "only in reg-b").unwrap();
        let trash_calls = std::cell::Cell::new(0);
        let trash = |_: &Path| {
            trash_calls.set(trash_calls.get() + 1);
            Ok(())
        };
        let deps = InstallDeps {
            trash: &trash,
            ..f.deps()
        };

        let result = install_skill(
            &deps,
            &f.replacing(&["~/.claude/skills"], &["~/.claude/skills"]),
        )
        .unwrap();

        assert_eq!(result.per_target[0].outcome, TargetOutcome::Installed);
        assert_eq!(trash_calls.get(), 0);
        assert_eq!(
            fs::read_to_string(existing.join("SKILL.md")).unwrap(),
            "alpha body"
        );
        assert!(!existing.join("extra.md").exists());
        let records = read_install_records(&f.conn, &InstallRecordFilter::default()).unwrap();
        assert_eq!(records.len(), 1);
        assert_eq!(records[0].registry_id, REGISTRY);
        assert_eq!(records[0].content_hash, "h1");
    }

    #[test]
    fn a_failing_trash_step_fails_only_its_target_and_keeps_the_folder() {
        let f = fixture();
        let existing = f.home.path().join(".claude/skills/alpha");
        fs::create_dir_all(&existing).unwrap();
        fs::write(existing.join("SKILL.md"), "outside this app").unwrap();
        let trash = |path: &Path| {
            Err(io::Error::other(format!(
                "could not move {} to the Trash",
                path.display()
            )))
        };
        let deps = InstallDeps {
            trash: &trash,
            ..f.deps()
        };

        let result = install_skill(
            &deps,
            &f.replacing(
                &["~/.claude/skills", "~/.agents/skills"],
                &["~/.claude/skills"],
            ),
        )
        .unwrap();

        let claude = &result.per_target[0];
        assert_eq!(claude.outcome, TargetOutcome::Failed);
        let error = claude.error.as_deref().unwrap();
        assert!(error.contains("could not move"), "{error}");
        assert!(
            !error.contains(&*f.home.path().to_string_lossy()),
            "{error}"
        );
        assert_eq!(
            fs::read_to_string(existing.join("SKILL.md")).unwrap(),
            "outside this app"
        );
        assert_eq!(result.per_target[1].outcome, TargetOutcome::Installed);
        assert_eq!(
            fs::read_to_string(f.home.path().join(".agents/skills/alpha/SKILL.md")).unwrap(),
            "alpha body"
        );
        let records = read_install_records(&f.conn, &InstallRecordFilter::default()).unwrap();
        assert_eq!(records.len(), 1);
        assert_eq!(records[0].target, "~/.agents/skills");
    }
}
