//! Ported from duc99nd/skillguard@0.1.6 (MIT License), `src/model.rs` and
//! `src/rules/mod.rs`. See UPSTREAM.md in this directory for maintenance notes.

use std::collections::{HashMap, HashSet};
use std::ops::Range;

use regex::Regex;

use super::document::Document;
use crate::skill_scan::Download;
use crate::types::Severity;

/// The most matches of one rule and severity that are kept for one file.
pub const MAX_FINDINGS_PER_RULE: usize = 50;

/// One thing a scan looks for, in words the user reads.
pub struct Rule {
    pub id: &'static str,
    pub severity: Severity,
    pub title: &'static str,
    pub explanation: &'static str,
}

/// A rule that is a single pattern over the normalized text.
pub struct PatternRule {
    pub rule: &'static Rule,
    pub pattern: Regex,
    /// Matches only files an agent reads as instructions.
    pub instructions_only: bool,
}

/// Where a rule matched.
pub struct Match {
    pub rule: &'static Rule,
    pub severity: Severity,
    pub explanation: String,
    /// What matched, in bytes of the original text. `None` means the whole file.
    pub span: Option<Range<usize>>,
    /// Text the fingerprint covers besides the matched lines.
    pub also_covers: String,
    pub download: Option<Download>,
}

impl Match {
    pub fn new(rule: &'static Rule, span: Range<usize>) -> Self {
        Match {
            span: Some(span),
            ..Match::whole_file(rule)
        }
    }

    pub fn whole_file(rule: &'static Rule) -> Self {
        Match {
            rule,
            severity: rule.severity,
            explanation: rule.explanation.to_string(),
            span: None,
            also_covers: String::new(),
            download: None,
        }
    }

    fn limit_key(&self) -> LimitKey {
        let trustable = self.download.as_ref().filter(|download| download.trustable);
        (
            self.rule.id,
            self.severity,
            trustable.and_then(|download| download.address.clone()),
        )
    }
}

/// Matches are limited apart by severity, and by address where trusting it could
/// clear them, so that harmless ones can't crowd out a dangerous one.
type LimitKey = (&'static str, Severity, Option<String>);

/// The matches in one document, up to a limit for each rule.
pub struct Matches<'a> {
    pub document: &'a Document,
    found: Vec<Match>,
    counts: HashMap<LimitKey, usize>,
}

impl<'a> Matches<'a> {
    pub fn new(document: &'a Document) -> Self {
        Matches {
            document,
            found: Vec::new(),
            counts: HashMap::new(),
        }
    }

    /// Keep a match, or return false when its rule is at the limit.
    pub fn push(&mut self, found: Match) -> bool {
        let count = self.counts.entry(found.limit_key()).or_default();
        if *count == MAX_FINDINGS_PER_RULE {
            return false;
        }
        *count += 1;
        self.found.push(found);
        true
    }

    /// Keep the first match of each pattern on every line. The finding covers
    /// the whole line, so a second match on it would add nothing.
    pub fn push_patterns(&mut self, rules: &[PatternRule]) {
        let document = self.document;
        let text = &document.normalized.text;
        for rule in rules {
            if rule.instructions_only && !document.is_instructions() {
                continue;
            }
            let mut from = 0;
            while let Some(found) = rule.pattern.find_at(text, from) {
                let span = document.original_span(found.range());
                if !self.push(Match::new(rule.rule, span)) {
                    break;
                }
                let Some(line_break) = text[found.end()..].find('\n') else {
                    break;
                };
                from = found.end() + line_break + 1;
            }
        }
    }

    /// The matches, each with whether its rule reached the limit in this file.
    pub fn finish(self) -> Vec<(Match, bool)> {
        let limited: HashSet<LimitKey> = self
            .counts
            .into_iter()
            .filter(|(_, count)| *count >= MAX_FINDINGS_PER_RULE)
            .map(|(key, _)| key)
            .collect();
        self.found
            .into_iter()
            .map(|found| {
                let at_limit = limited.contains(&found.limit_key());
                (found, at_limit)
            })
            .collect()
    }
}
