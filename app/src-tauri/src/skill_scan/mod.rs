//! Skill Scan: looks for known signs of danger in the files a skill installs.
//!
//! A scan only reads files. It makes no network calls and runs nothing from a
//! skill. Finding nothing doesn't mean a skill is harmless.

mod checks;
mod code_files;
pub mod decisions;
mod downloads;
mod excerpt;
pub mod installers;
mod kept_downloads;
mod plain_commands;
mod skillguard;
pub mod store;

#[cfg(test)]
mod tests;

use std::cmp::Reverse;
use std::collections::HashSet;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::Path;
use std::sync::OnceLock;

use regex::Regex;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::installer::skill_tree::SkillTree;
use crate::mirror::local::{hash_field, hex_digest};
use crate::types::{Severity, SkillFinding};
use excerpt::{excerpt, visible};
use installers::TrustedInstallers;
use skillguard::document::{self, Contents, Document};
use skillguard::matches::{Match, Matches, Rule};

#[cfg(test)]
use skillguard::matches::MAX_FINDINGS_PER_RULE;

/// Raise this whenever a rule, a check or the shape of a saved finding changes,
/// so that every skill is scanned again. Changing the built-in Trusted
/// Installers doesn't need it.
pub const SCANNER_VERSION: i64 = 2;

/// The most findings kept for one skill. The rest are summed up in one more.
const MAX_FINDINGS_PER_SKILL: usize = 500;

const PROGRAM: Rule = Rule {
    id: "GS-005",
    severity: Severity::High,
    title: "Contains a program",
    explanation: "This file is a compiled program, so it can’t be read to see what it does.",
};

const UNREADABLE: Rule = Rule {
    id: "GS-007",
    severity: Severity::High,
    title: "This file couldn’t be scanned",
    explanation: "Got Skills couldn’t read this file, so it doesn’t know what is in it.",
};

const FAILED: Rule = Rule {
    id: "GS-007",
    severity: Severity::High,
    title: "This skill couldn’t be scanned",
    explanation: "Something went wrong during the scan, so problems in this skill may not be listed. Got Skills tries again at the next sync.",
};

const MORE: Rule = Rule {
    id: "GS-008",
    severity: Severity::High,
    title: "Has more findings than can be listed",
    explanation: "This skill has so many findings that only the most severe are listed.",
};

/// The command behind a download-and-run finding.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Download {
    pub address: Option<String>,
    /// Whether trusting the address would clear the finding. False when anything
    /// else about the command is a risk, such as `sudo` or a second address.
    pub trustable: bool,
}

/// One problem in a skill, as saved. [`Finding::shown`] is what the user sees.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Finding {
    pub rule: String,
    pub severity: Severity,
    pub title: String,
    pub explanation: String,
    pub path: String,
    /// The first matched line, from 1. `None` when the finding is about the
    /// whole file.
    pub line: Option<usize>,
    pub excerpt: String,
    /// Identifies this problem across versions of the skill: the rule, the file
    /// and everything that matched, but not where in the file it is.
    pub fingerprint: String,
    pub download: Option<Download>,
}

impl Finding {
    /// The finding with the user's decisions applied. `accepted` holds the
    /// fingerprints accepted in its skill.
    pub fn shown(
        &self,
        trusted: &TrustedInstallers,
        accepted: Option<&HashSet<String>>,
    ) -> SkillFinding {
        let address = self.download.as_ref().and_then(|it| it.address.clone());
        let is_trustable = self.download.as_ref().is_some_and(|it| it.trustable);
        let trusted = address
            .as_deref()
            .filter(|_| is_trustable)
            .and_then(|address| trusted.explanation(address));
        let severity = match trusted {
            Some(_) => Severity::Low,
            None => self.severity,
        };
        SkillFinding {
            fingerprint: self.fingerprint.clone(),
            severity,
            title: self.title.clone(),
            can_trust_address: is_trustable && address.is_some() && trusted.is_none(),
            explanation: trusted.unwrap_or_else(|| self.explanation.clone()),
            path: self.path.clone(),
            line: self.line,
            excerpt: self.excerpt.clone(),
            address,
            accepted: accepted.is_some_and(|accepted| accepted.contains(&self.fingerprint)),
        }
    }

    /// A finding with no line of its own. `covers` is what it stands for, so
    /// that a different file or skill is a different finding.
    fn whole_file(rule: &Rule, path: String, covers: &str) -> Self {
        Finding {
            rule: rule.id.to_string(),
            severity: rule.severity,
            title: rule.title.to_string(),
            explanation: rule.explanation.to_string(),
            fingerprint: fingerprint(&[rule.id, &path, covers]),
            path,
            line: None,
            excerpt: String::new(),
            download: None,
        }
    }

    fn whole_skill(rule: &Rule, covers: &str) -> Self {
        Finding::whole_file(rule, "SKILL.md".to_string(), covers)
    }
}

/// What a scan found in the files a skill installs.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScannedFiles {
    pub findings: Vec<Finding>,
    /// Images, archives and other files that rules can't read.
    pub unscanned: Vec<String>,
    /// False when something couldn't be read, so the scan is worth repeating.
    pub complete: bool,
}

impl ScannedFiles {
    /// The result for a skill that couldn't be scanned, so that it stands out
    /// instead of looking harmless.
    pub fn failed(version: &str) -> Self {
        ScannedFiles {
            findings: vec![Finding::whole_skill(&FAILED, version)],
            unscanned: Vec::new(),
            complete: false,
        }
    }
}

/// Scan the files that installing the skill would write. `version` identifies
/// their contents, including what any link leads to.
pub fn scan_skill(tree: &SkillTree, version: &str) -> ScannedFiles {
    guarded(version, || scan_files(tree, version))
}

/// Turn a panic into a failed scan: a bug in a rule must not stop a sync or let
/// a skill look harmless.
fn guarded(version: &str, scan: impl FnOnce() -> ScannedFiles) -> ScannedFiles {
    catch_unwind(AssertUnwindSafe(scan)).unwrap_or_else(|_| ScannedFiles::failed(version))
}

fn scan_files(tree: &SkillTree, version: &str) -> ScannedFiles {
    let mut files: Vec<(String, &Path)> = tree
        .files()
        .map(|(relative, real)| (relative.to_string_lossy().replace('\\', "/"), real))
        .collect();
    files.sort();

    let mut findings = FindingList::default();
    let mut unscanned = Vec::new();
    let mut complete = true;
    for (path, real) in files {
        match document::read(&path, real) {
            Ok(Contents::Text(document)) => {
                findings.extend(scan_document(&document));
                if document.is_data {
                    unscanned.push(path);
                }
            }
            Ok(Contents::Program { format, digest }) => findings.extend(vec![Finding {
                excerpt: format!("{format} program"),
                ..Finding::whole_file(&PROGRAM, path, &digest)
            }]),
            Err(_) => {
                complete = false;
                findings.extend(vec![Finding::whole_file(&UNREADABLE, path, version)]);
            }
        }
    }
    ScannedFiles {
        findings: findings.finish(),
        unscanned,
        complete,
    }
}

/// A pattern that is compiled the first time it is used.
fn compiled(cache: &'static OnceLock<Regex>, pattern: &str) -> &'static Regex {
    cache.get_or_init(|| Regex::new(pattern).expect("valid pattern"))
}

/// Compile a pattern with word boundaries that only look at ASCII. The usual
/// ones make a long search many times slower in text that isn't all ASCII.
fn with_ascii_boundaries(pattern: &str) -> Regex {
    Regex::new(&pattern.replace(r"\b", r"(?-u:\b)")).expect("valid pattern")
}

fn scan_document(document: &Document) -> Vec<Finding> {
    let mut matches = Matches::new(document);
    skillguard::check(&mut matches);
    downloads::check(&mut matches);
    checks::check(&mut matches);
    let mut findings: Vec<Finding> = matches
        .finish()
        .into_iter()
        .map(|(found, at_limit)| finding_for(document, found, at_limit))
        .collect();
    findings.sort_by_key(|finding| finding.line);
    findings
}

fn finding_for(document: &Document, found: Match, at_limit: bool) -> Finding {
    let address = found
        .download
        .as_ref()
        .and_then(|download| download.address.as_deref())
        .unwrap_or_default();
    let path = document.path.clone();
    let covers =
        |matched: &str| fingerprint(&[found.rule.id, &path, matched, &found.also_covers, address]);
    let (line, excerpt, fingerprint) = match &found.span {
        None => (None, String::new(), covers(&document.digest)),
        Some(span) => {
            let lines = document.whole_lines(span);
            let text = &document.text[lines.clone()];
            (
                Some(document.line_number(span.start)),
                excerpt(text, span.start - lines.start),
                covers(if at_limit { &document.digest } else { text }),
            )
        }
    };
    Finding {
        rule: found.rule.id.to_string(),
        severity: found.severity,
        title: found.rule.title.to_string(),
        explanation: visible(&found.explanation),
        path,
        line,
        excerpt,
        fingerprint,
        download: found.download,
    }
}

fn fingerprint(parts: &[&str]) -> String {
    let mut hash = Sha256::new();
    for part in parts {
        hash_field(&mut hash, part.as_bytes());
    }
    hex_digest(hash)
}

/// A skill's findings, most severe first, up to [`MAX_FINDINGS_PER_SKILL`].
#[derive(Default)]
struct FindingList {
    kept: Vec<Finding>,
    dropped: Option<(Severity, Sha256)>,
}

impl FindingList {
    fn extend(&mut self, findings: Vec<Finding>) {
        self.kept.extend(findings);
        if self.kept.len() > 2 * MAX_FINDINGS_PER_SKILL {
            self.trim();
        }
    }

    fn trim(&mut self) {
        self.kept.sort_by_key(|finding| Reverse(finding.severity));
        let limit = self.kept.len().min(MAX_FINDINGS_PER_SKILL);
        for finding in self.kept.drain(limit..) {
            let (severity, hash) = self
                .dropped
                .get_or_insert_with(|| (finding.severity, Sha256::new()));
            *severity = finding.severity.max(*severity);
            hash_field(hash, finding.fingerprint.as_bytes());
        }
    }

    /// The findings, with one more for any that were dropped. It is as severe as
    /// the worst of those and changes when any of them does.
    fn finish(mut self) -> Vec<Finding> {
        self.trim();
        let more = self.dropped.map(|(severity, hash)| Finding {
            severity,
            ..Finding::whole_skill(&MORE, &hex_digest(hash))
        });
        self.kept.extend(more);
        self.kept
    }
}
