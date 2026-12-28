//! Resolves the links in a skill before any of it is copied, so that a skill
//! from a Git registry can only supply files from its own repository.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use super::copy::{copy_file, is_excluded};

/// Why a skill's links are refused. Names the link, never what it points to.
#[derive(Debug, thiserror::Error)]
pub enum LinkError {
    #[error("its folder links outside the repository's files")]
    FolderOutside,
    #[error("its link \"{0}\" points outside the repository's files")]
    Outside(String),
    #[error("its link \"{0}\" points to a folder that contains it")]
    Loop(String),
    #[error("its link \"{0}\" can't be resolved")]
    Unresolvable(String),
    #[error(transparent)]
    Io(#[from] io::Error),
}

struct Entry {
    real: PathBuf,
    relative: PathBuf,
}

/// The files and folders a skill installs, each by its real path. Copying never
/// follows a link, so nothing can redirect it after [`SkillTree::resolve`].
pub struct SkillTree {
    pub(super) skill_dir: PathBuf,
    entries: Vec<Entry>,
}

impl SkillTree {
    /// Resolve the skill at `skill_dir`. Every link in it must resolve inside
    /// `boundary` but not inside its `.git` folder. Broken links are left out.
    pub fn resolve(skill_dir: &Path, boundary: &Path) -> Result<Self, LinkError> {
        let mut walker = Walker {
            boundary: fs::canonicalize(boundary)?,
            open: Vec::new(),
            entries: Vec::new(),
        };
        let root = fs::canonicalize(skill_dir)?;
        if !walker.allows(&root) {
            return Err(LinkError::FolderOutside);
        }
        walker.walk(root, Path::new(""), false)?;
        Ok(SkillTree {
            skill_dir: skill_dir.to_path_buf(),
            entries: walker.entries,
        })
    }

    /// Copy the resolved files into `dest`, creating it.
    pub fn copy_to(&self, dest: &Path) -> io::Result<()> {
        fs::create_dir_all(dest)?;
        for entry in &self.entries {
            let to = dest.join(&entry.relative);
            let metadata = fs::metadata(&entry.real)?;
            if metadata.is_dir() {
                fs::create_dir_all(&to)?;
            } else {
                copy_file(&entry.real, &to, &metadata)?;
            }
        }
        Ok(())
    }
}

struct Walker {
    boundary: PathBuf,
    open: Vec<PathBuf>,
    entries: Vec<Entry>,
}

impl Walker {
    fn allows(&self, real: &Path) -> bool {
        real.strip_prefix(&self.boundary).is_ok_and(|inside| {
            inside
                .iter()
                .next()
                .is_none_or(|first| !first.eq_ignore_ascii_case(".git"))
        })
    }

    fn walk(&mut self, dir: PathBuf, relative_dir: &Path, excluded: bool) -> Result<(), LinkError> {
        let listing = fs::read_dir(&dir)?;
        self.open.push(dir);
        for entry in listing {
            let entry = entry?;
            let relative = relative_dir.join(entry.file_name());
            let real = if entry.file_type()?.is_symlink() {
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
            let is_dir = real.is_dir();
            let excluded = excluded || is_excluded(&entry.file_name().to_string_lossy(), is_dir);
            if !excluded {
                self.entries.push(Entry {
                    real: real.clone(),
                    relative: relative.clone(),
                });
            }
            if is_dir {
                self.walk(real, &relative, excluded)?;
            }
        }
        self.open.pop();
        Ok(())
    }

    fn resolve_link(&self, link: &Path, relative: &Path) -> Result<Option<PathBuf>, LinkError> {
        let name = || relative.to_string_lossy().into_owned();
        match fs::canonicalize(link) {
            Ok(real) if !self.allows(&real) => Err(LinkError::Outside(name())),
            Ok(real) if self.open.iter().any(|dir| dir.starts_with(&real)) => {
                Err(LinkError::Loop(name()))
            }
            Ok(real) => Ok(Some(real)),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(_) => Err(LinkError::Unresolvable(name())),
        }
    }
}
