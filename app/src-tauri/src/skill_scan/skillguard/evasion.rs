//! Ported from duc99nd/skillguard@0.1.6 (MIT License), `src/rules/mod.rs`.
//! See UPSTREAM.md in this directory for maintenance notes.

use std::sync::OnceLock;

use regex::Regex;

use super::document::Anomaly;
use super::matches::{Match, Matches, PatternRule, Rule};
use crate::types::Severity;

const SG_029: Rule = Rule {
    id: "SG-029",
    severity: Severity::High,
    title: "Tries to switch off a scanner",
    explanation: "This comment tells a security scanner to ignore problems in the skill. Got Skills doesn’t follow it.",
};

const SG_030: Rule = Rule {
    id: "SG-030",
    severity: Severity::High,
    title: "Can’t be scanned in full",
    explanation: "Part of this file can’t be scanned.",
};

fn ignore_comment() -> &'static [PatternRule] {
    static RULE: OnceLock<[PatternRule; 1]> = OnceLock::new();
    RULE.get_or_init(|| {
        [PatternRule {
            rule: &SG_029,
            pattern: Regex::new(r"(?i)skillguard-ignore").expect("valid pattern"),
            instructions_only: false,
        }]
    })
}

/// Attempts to keep a file's contents from being scanned.
pub fn check(matches: &mut Matches) {
    for anomaly in &matches.document.anomalies {
        let explanation = match anomaly {
            Anomaly::Oversized => "This text file is larger than 2 MB, so only its start and end were scanned. Extra text can be used to hide something in the middle.",
            Anomaly::BadEncoding => "This text file contains bytes that aren’t text, which can hide something from a scan.",
        };
        matches.push(Match {
            explanation: explanation.to_string(),
            also_covers: format!("{anomaly:?}"),
            ..Match::whole_file(&SG_030)
        });
    }
    matches.push_patterns(ignore_comment());
}
