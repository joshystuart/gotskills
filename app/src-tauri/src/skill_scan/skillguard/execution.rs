//! Ported from duc99nd/skillguard@0.1.6 (MIT License),
//! `src/rules/execution.rs`, with the container rule from `src/rules/mcp.rs`.
//! See UPSTREAM.md in this directory for maintenance notes.

use std::sync::OnceLock;

use regex::Regex;

use super::matches::{PatternRule, Rule};
use crate::types::Severity;

const SG_018: Rule = Rule {
    id: "SG-018",
    severity: Severity::Critical,
    title: "Runs a hidden command",
    explanation: "This decodes scrambled text and runs it, which hides what the command does.",
};

const SG_019: Rule = Rule {
    id: "SG-019",
    severity: Severity::Critical,
    title: "Opens a remote shell",
    explanation: "This gives another computer control of a shell on this Mac.",
};

const SG_020: Rule = Rule {
    id: "SG-020",
    severity: Severity::High,
    title: "Runs scrambled code",
    explanation: "This decodes scrambled text and runs it as code.",
};

const SG_021: Rule = Rule {
    id: "SG-021",
    severity: Severity::High,
    title: "Deletes your home folder or the whole disk",
    explanation: "This command removes everything in your home folder or on the disk.",
};

const SG_022: Rule = Rule {
    id: "SG-022",
    severity: Severity::Medium,
    title: "Gives everyone access to a file",
    explanation: "This lets any user or program change a file, or run it with its owner’s rights.",
};

const SG_032: Rule = Rule {
    id: "SG-032",
    severity: Severity::High,
    title: "Gives a container full access to the computer",
    explanation: "This starts a container that can reach files and programs outside it.",
};

/// Dangerous command rules. Downloads that are run are matched apart, because
/// each one also needs its address checked.
pub fn rules() -> &'static [PatternRule] {
    static RULES: OnceLock<Vec<PatternRule>> = OnceLock::new();
    RULES.get_or_init(|| {
        [
            (
                &SG_018,
                r"(?i)(\bbase64\s+(-d|--decode|-D)\b|\bxxd\s+-r\b)[^|\n]*\|\s*(sudo\s+)?(sh|bash|zsh|python3?|node|eval)\b",
            ),
            (
                &SG_019,
                r"(?i)(/dev/(tcp|udp)/[^\s]+|\bbash\s+-i\s+>&|\bnc(at)?\b[^\n]*\s(-e|-c)\s+/bin/(ba)?sh|\bmkfifo\s+/tmp/[^\n]*\bnc\b|\bsocat\b[^\n]*exec:)",
            ),
            (
                &SG_020,
                r"(?i)(\beval\s*\(\s*(atob|Buffer\.from|base64)|\bexec\s*\(\s*(base64\.b64decode|codecs\.decode)|\b(powershell|pwsh)(\.exe)?\b[^\n]*\s(-enc|-encodedcommand)\s+[A-Za-z0-9+/=]{16,})",
            ),
            (
                &SG_021,
                r"(?i)\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*|-[a-zA-Z]*f[a-zA-Z]*r[a-zA-Z]*)\s+(--no-preserve-root\s+)?(/(\*|\s|$)|~/?(\*|\s|$)|\$HOME/?(\*|\s|$)|\$\{HOME\}/?(\*|\s|$))",
            ),
            (
                &SG_022,
                r"(?i)\bchmod\s+(-R\s+)?(0?777|a\+rwx|[ugoa]*\+s|4[0-7]{3})\b",
            ),
            (
                &SG_032,
                r"(?i)\b(docker|podman)\s+run\b[^\n]*(--privileged\b|(-v|--volume)\s+['\x22]?/:/|--pid=host\b)",
            ),
        ]
        .into_iter()
        .map(|(rule, pattern)| PatternRule {
            rule,
            pattern: Regex::new(pattern).expect("valid pattern"),
            instructions_only: false,
        })
        .collect()
    })
}
