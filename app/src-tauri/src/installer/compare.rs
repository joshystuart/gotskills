//! Compare installed skills with the registry's latest version, and find the
//! files someone changed since the app installed them.

use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use crate::env::Environment;
use crate::error::AppResult;
use crate::mirror::git_exec::{git, git_bytes, GitError};
use crate::mirror::local::skill_content_hash;
use crate::mirror::skill_files::read_file_content;
use crate::types::{
    ChangedFile, FileChange, InstallComparison, InstallRecord, LocalEdits, RegistrySource,
};

use super::copy::is_excluded;
use super::skill_tree::resolve_from_mirror;
use super::targets::target_install_path;

const HASH_BATCH: usize = 200;

/// Inputs of [`compare_installs`].
pub struct CompareDeps<'a> {
    pub environment: &'a Environment,
    pub source: RegistrySource,
    pub mirror_path: &'a Path,
    /// The skill's directory inside the mirror.
    pub skill_dir: &'a Path,
    pub folder_name: &'a str,
}

type Files = BTreeMap<String, PathBuf>;

/// The files in the installed copy at `dir`, by relative POSIX path.
fn installed_files(dir: &Path, prefix: &str, files: &mut Files) -> io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().into_owned();
        let metadata = match fs::metadata(entry.path()) {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == io::ErrorKind::NotFound => continue,
            Err(error) => return Err(error),
        };
        if is_excluded(&name, metadata.is_dir()) {
            continue;
        }
        let path = format!("{prefix}{name}");
        if metadata.is_dir() {
            installed_files(&entry.path(), &format!("{path}/"), files)?;
        } else {
            files.insert(path, entry.path());
        }
    }
    Ok(())
}

fn same_content(a: &Path, b: &Path) -> io::Result<bool> {
    Ok(fs::metadata(a)?.len() == fs::metadata(b)?.len() && fs::read(a)? == fs::read(b)?)
}

fn is_excluded_path(path: &str) -> bool {
    let mut parts = path.split('/').rev();
    parts.next().is_some_and(|name| is_excluded(name, false))
        || parts.any(|directory| is_excluded(directory, true))
}

/// The files whose Git hash, computed with `options`, isn't the original one.
fn differing<'a>(
    mirror_path: &Path,
    options: &[&str],
    files: Vec<(&'a String, &'a PathBuf)>,
    original: &BTreeMap<String, String>,
) -> Result<Vec<(&'a String, &'a PathBuf)>, GitError> {
    let mut changed = Vec::new();
    for batch in files.chunks(HASH_BATCH) {
        let paths: Vec<_> = batch
            .iter()
            .map(|(_, file)| file.to_string_lossy())
            .collect();
        let mut args = vec!["hash-object"];
        args.extend(options);
        args.push("--");
        args.extend(paths.iter().map(|path| path.as_ref()));
        let output = git(mirror_path, &args)?;
        let hashes: Vec<_> = output.lines().collect();
        if hashes.len() != batch.len() {
            return Err(GitError::new("Invalid git hash output"));
        }
        changed.extend(
            batch
                .iter()
                .zip(hashes)
                .filter(|((path, _), hash)| original[*path] != *hash)
                .map(|(file, _)| *file),
        );
    }
    Ok(changed)
}

/// Paths that differ from the Git tree they were installed from. Symlinks are
/// installed as the files they point at, so they can't be checked and are left out.
/// Git may or may not have converted a file's line endings on checkout, so a file
/// is unedited when its hash matches either way.
fn edited_since_tree(
    mirror_path: &Path,
    tree: &str,
    installed: &Files,
) -> Result<HashSet<String>, GitError> {
    let listing = git_bytes(mirror_path, &["ls-tree", "-r", "-z", tree])?;
    let mut original = BTreeMap::new();
    let mut linked = Vec::new();
    for entry in String::from_utf8_lossy(&listing).split_terminator('\0') {
        let (metadata, path) = entry
            .split_once('\t')
            .ok_or_else(|| GitError::new("Invalid git tree output"))?;
        let mut fields = metadata.split(' ');
        let mode = fields.next().unwrap_or_default();
        let oid = fields.nth(1).unwrap_or_default();
        if !mode.starts_with("100") {
            linked.push(path.to_string());
        } else if !is_excluded_path(path) {
            original.insert(path.to_string(), oid.to_string());
        }
    }

    let mut edited: HashSet<String> = original
        .keys()
        .filter(|path| !installed.contains_key(*path))
        .cloned()
        .collect();
    let is_linked = |path: &str| {
        linked.iter().any(|link| {
            path.strip_prefix(link.as_str())
                .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
        })
    };
    let (kept, added): (Vec<_>, Vec<_>) = installed
        .iter()
        .filter(|(path, _)| !is_linked(path))
        .partition(|(path, _)| original.contains_key(*path));
    edited.extend(added.into_iter().map(|(path, _)| path.clone()));

    let changed = differing(mirror_path, &[], kept, &original)?;
    let changed = differing(mirror_path, &["--no-filters"], changed, &original)?;
    edited.extend(changed.into_iter().map(|(path, _)| path.clone()));
    Ok(edited)
}

/// Whether the record's hash covers the file contents, as a Local Registry's
/// does, rather than naming a Git tree. A registry can switch between the two.
fn has_local_hash(record: &InstallRecord) -> bool {
    record.content_hash.starts_with(&record.provenance_sha)
}

fn compare_install(
    deps: &CompareDeps,
    latest: &Files,
    record: &InstallRecord,
) -> AppResult<InstallComparison> {
    let install_dir =
        target_install_path(&deps.environment.home, &record.target, &record.folder_name);
    let mut installed = Files::new();
    installed_files(&install_dir, "", &mut installed)?;

    let edited_paths = if has_local_hash(record) {
        None
    } else {
        edited_since_tree(deps.mirror_path, &record.content_hash, &installed).ok()
    };

    let mut files = Vec::new();
    for path in installed
        .keys()
        .chain(latest.keys())
        .collect::<BTreeSet<_>>()
    {
        let (before, after) = (installed.get(path), latest.get(path));
        let change = match (before, after) {
            (Some(before), Some(after)) if same_content(before, after)? => continue,
            (Some(_), Some(_)) => FileChange::Modified,
            (Some(_), None) => FileChange::Removed,
            _ => FileChange::Added,
        };
        let read =
            |file: Option<&PathBuf>| file.map(|file| read_file_content(file, path)).transpose();
        files.push(ChangedFile {
            path: path.clone(),
            change,
            locally_edited: edited_paths
                .as_ref()
                .is_some_and(|edited| edited.contains(path)),
            installed: read(before)?,
            latest: read(after)?,
        });
    }

    let edited = if has_local_hash(record) {
        skill_content_hash(&install_dir)
            .ok()
            .map(|hash| hash != record.content_hash)
    } else {
        edited_paths.map(|_| files.iter().any(|file| file.locally_edited))
    };
    let local_edits = match edited {
        Some(true) => LocalEdits::Edited,
        Some(false) => LocalEdits::None,
        None => LocalEdits::Unknown,
    };
    Ok(InstallComparison {
        targets: vec![record.target.clone()],
        local_edits,
        files,
    })
}

/// What updating changes in each recorded install, with targets that would
/// change in the same way reported together. A skill that an install would
/// refuse is refused here too, before any of its files are read.
pub fn compare_installs(
    deps: &CompareDeps,
    records: &[InstallRecord],
) -> AppResult<Vec<InstallComparison>> {
    let skill = resolve_from_mirror(
        deps.source,
        deps.mirror_path,
        deps.skill_dir,
        deps.folder_name,
    )?;
    let latest: Files = skill
        .files()
        .map(|(relative, real)| (relative.to_string_lossy().into_owned(), real.to_path_buf()))
        .collect();
    let mut comparisons: Vec<InstallComparison> = Vec::new();
    for record in records {
        let comparison = compare_install(deps, &latest, record)?;
        match comparisons.iter_mut().find(|other| {
            other.local_edits == comparison.local_edits && other.files == comparison.files
        }) {
            Some(same) => same.targets.extend(comparison.targets),
            None => comparisons.push(comparison),
        }
    }
    Ok(comparisons)
}
