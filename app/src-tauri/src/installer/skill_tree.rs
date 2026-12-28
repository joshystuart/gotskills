//! Resolves the links in a skill before any of it is copied, so that a skill
//! from a Git registry can only supply files from its own repository.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use crate::error::{AppError, AppResult};
use crate::types::RegistrySource;

use super::copy::{copy_file, is_excluded};

/// How much a skill may hold once its links are followed.
#[derive(Debug, Clone, Copy)]
pub struct Limits {
    entries: usize,
    bytes: u64,
    path_length: usize,
}

impl Limits {
    /// For skills from a Git registry, where a few nested links can multiply a
    /// small repository without end. The largest real skills hold about 5,000
    /// files and 100 MB.
    pub const GIT: Limits = Limits {
        entries: 20_000,
        bytes: 500_000_000,
        path_length: 512,
    };
    /// For a Local Registry, whose folder is the user's own.
    pub const NONE: Limits = Limits {
        entries: usize::MAX,
        bytes: u64::MAX,
        path_length: usize::MAX,
    };
}

/// Why a skill is refused. Names a refused link, never what it points to.
#[derive(Debug, thiserror::Error)]
pub enum RefusedSkill {
    #[error("its folder links outside the repository's files")]
    FolderOutside,
    #[error("its link \"{0}\" points outside the repository's files")]
    Outside(String),
    #[error("its link \"{0}\" points to a folder that contains it")]
    Loop(String),
    #[error("its link \"{0}\" can't be resolved")]
    Unresolvable(String),
    #[error("it has more than 20,000 files and folders")]
    TooMany,
    #[error("it is larger than 500 MB")]
    TooLarge,
    #[error("its folders are nested too deeply")]
    TooDeep,
    #[error(transparent)]
    Io(#[from] io::Error),
}

struct Entry {
    real: PathBuf,
    relative: PathBuf,
    is_dir: bool,
}

/// The files and folders a skill installs, each by its real path. Copying never
/// follows a link, so nothing can redirect it after [`SkillTree::resolve`].
pub struct SkillTree {
    pub(super) skill_dir: PathBuf,
    entries: Vec<Entry>,
    has_links: bool,
}

impl SkillTree {
    /// Resolve the skill at `skill_dir` in a registry's mirror, with the limits
    /// for that kind of registry.
    pub fn from_mirror(
        source: RegistrySource,
        mirror_path: &Path,
        skill_dir: &Path,
    ) -> Result<Self, RefusedSkill> {
        let limits = match source {
            RegistrySource::Git => Limits::GIT,
            RegistrySource::Local => Limits::NONE,
        };
        SkillTree::resolve(skill_dir, mirror_path, limits)
    }

    /// Resolve the skill at `skill_dir`. Every link in it must resolve inside
    /// `boundary` but not inside its `.git` folder. Broken links are left out.
    pub fn resolve(
        skill_dir: &Path,
        boundary: &Path,
        limits: Limits,
    ) -> Result<Self, RefusedSkill> {
        let mut walker = Walker {
            boundary: fs::canonicalize(boundary)?,
            limits,
            visited: 0,
            bytes: 0,
            open: Vec::new(),
            entries: Vec::new(),
            has_links: false,
        };
        let root = fs::canonicalize(skill_dir)?;
        if !walker.allows(&root) {
            return Err(RefusedSkill::FolderOutside);
        }
        walker.walk(root, Path::new(""), false)?;
        Ok(SkillTree {
            skill_dir: skill_dir.to_path_buf(),
            entries: walker.entries,
            has_links: walker.has_links,
        })
    }

    /// Copy the resolved files into `dest`, creating it.
    pub fn copy_to(&self, dest: &Path) -> io::Result<()> {
        fs::create_dir_all(dest)?;
        for entry in &self.entries {
            let to = dest.join(&entry.relative);
            if entry.is_dir {
                fs::create_dir_all(&to)?;
            } else {
                copy_file(&entry.real, &to, &fs::metadata(&entry.real)?)?;
            }
        }
        Ok(())
    }

    /// The files, without folders, as skill-relative and real paths.
    pub fn files(&self) -> impl Iterator<Item = (&Path, &Path)> {
        self.entries
            .iter()
            .filter(|entry| !entry.is_dir)
            .map(|entry| (entry.relative.as_path(), entry.real.as_path()))
    }

    /// Whether the skill holds any link, even a broken one that isn't installed.
    /// What a link leads to can change while the skill itself doesn't.
    pub fn has_links(&self) -> bool {
        self.has_links
    }
}

/// What a registry installs for the skill at `skill_dir` in its mirror, or the
/// user-facing reason it is refused.
pub fn resolve_from_mirror(
    source: RegistrySource,
    mirror_path: &Path,
    skill_dir: &Path,
    folder_name: &str,
) -> AppResult<SkillTree> {
    SkillTree::from_mirror(source, mirror_path, skill_dir).map_err(|refused| {
        AppError::failed(format!("\"{folder_name}\" can't be installed: {refused}"))
    })
}

struct Walker {
    boundary: PathBuf,
    limits: Limits,
    visited: usize,
    bytes: u64,
    open: Vec<PathBuf>,
    entries: Vec<Entry>,
    has_links: bool,
}

/// Whether a resolved path is one of a repository's own files: inside `root` but
/// not in its `.git` folder. Both paths must already be canonical.
pub(crate) fn is_repository_file(real: &Path, root: &Path) -> bool {
    real.strip_prefix(root).is_ok_and(|inside| {
        inside
            .iter()
            .next()
            .is_none_or(|first| !first.eq_ignore_ascii_case(".git"))
    })
}

impl Walker {
    fn allows(&self, real: &Path) -> bool {
        is_repository_file(real, &self.boundary)
    }

    fn walk(
        &mut self,
        dir: PathBuf,
        relative_dir: &Path,
        excluded: bool,
    ) -> Result<(), RefusedSkill> {
        let listing = fs::read_dir(&dir)?;
        self.open.push(dir);
        for entry in listing {
            let entry = entry?;
            let relative = relative_dir.join(entry.file_name());
            let real = if entry.file_type()?.is_symlink() {
                self.has_links = true;
                match self.resolve_link(&entry.path(), &relative)? {
                    Some(real) => real,
                    None => continue,
                }
            } else {
                entry.path()
            };
            if !self.allows(&real) {
                continue;
            }
            let metadata = fs::metadata(&real)?;
            self.count(&relative, &metadata)?;
            let is_dir = metadata.is_dir();
            let excluded = excluded || is_excluded(&entry.file_name().to_string_lossy(), is_dir);
            if !excluded {
                self.entries.push(Entry {
                    real: real.clone(),
                    relative: relative.clone(),
                    is_dir,
                });
            }
            if is_dir {
                self.walk(real, &relative, excluded)?;
            }
        }
        self.open.pop();
        Ok(())
    }

    fn count(&mut self, relative: &Path, metadata: &fs::Metadata) -> Result<(), RefusedSkill> {
        self.visited += 1;
        if metadata.is_file() {
            self.bytes += metadata.len();
        }
        if self.visited > self.limits.entries {
            return Err(RefusedSkill::TooMany);
        }
        if self.bytes > self.limits.bytes {
            return Err(RefusedSkill::TooLarge);
        }
        if relative.as_os_str().len() > self.limits.path_length {
            return Err(RefusedSkill::TooDeep);
        }
        Ok(())
    }

    fn resolve_link(&self, link: &Path, relative: &Path) -> Result<Option<PathBuf>, RefusedSkill> {
        let name = || relative.to_string_lossy().into_owned();
        match fs::canonicalize(link) {
            Ok(real) if !self.allows(&real) => Err(RefusedSkill::Outside(name())),
            Ok(real) if self.open.iter().any(|dir| dir.starts_with(&real)) => {
                Err(RefusedSkill::Loop(name()))
            }
            Ok(real) => Ok(Some(real)),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(_) => Err(RefusedSkill::Unresolvable(name())),
        }
    }
}
