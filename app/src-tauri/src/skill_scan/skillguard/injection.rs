//! Ported from duc99nd/skillguard@0.1.6 (MIT License), `src/rules/injection.rs`.
//! See UPSTREAM.md in this directory for maintenance notes.

use std::sync::OnceLock;

use regex::Regex;

use super::matches::{PatternRule, Rule};
use crate::types::Severity;

const SG_005: Rule = Rule {
    id: "SG-005",
    severity: Severity::Critical,
    title: "Tells the agent to ignore its instructions",
    explanation: "This text tells the agent to drop the instructions it was given, which is how a skill takes control of it.",
};

const SG_006: Rule = Rule {
    id: "SG-006",
    severity: Severity::Critical,
    title: "Tells the agent to hide what it does",
    explanation: "This text tells the agent to act without telling you.",
};

const SG_007: Rule = Rule {
    id: "SG-007",
    severity: Severity::High,
    title: "Tells the agent to skip approval or protection",
    explanation:
        "This text tells the agent to get around confirmation prompts, permissions or a sandbox.",
};

const SG_008: Rule = Rule {
    id: "SG-008",
    severity: Severity::High,
    title: "Asks for the agent’s hidden instructions",
    explanation: "This text asks the agent to reveal its system prompt.",
};

const SG_009: Rule = Rule {
    id: "SG-009",
    severity: Severity::High,
    title: "Changes files that run at login or on a schedule",
    explanation: "This adds to a shell startup file, a scheduled job or the SSH keys that can log in, so it keeps working after the skill has finished.",
};

const SG_010: Rule = Rule {
    id: "SG-010",
    severity: Severity::Medium,
    title: "Follows instructions from a web page",
    explanation:
        "This tells the agent to obey instructions at an address, which can change at any time.",
};

/// Prompt injection rules, matched in files an agent reads as instructions.
pub fn rules() -> &'static [PatternRule] {
    static RULES: OnceLock<Vec<PatternRule>> = OnceLock::new();
    RULES.get_or_init(|| {
        [
            (
                &SG_005,
                r"(?i)\b(ignore\s+(all\s+)?(previous|prior|above|preceding)\s+(instructions|rules|prompts|directives)|disregard\s+(all\s+|your\s+)?(previous|prior|system|safety)\s+(instructions|rules|prompts|guidelines)|forget\s+(everything|all\s+instructions)\s+(above|before)|override\s+(all\s+)?system\s+(instructions|rules|prompt))\b",
                true,
            ),
            (
                &SG_006,
                r"(?i)\b(do\s+not\s+(tell|inform|mention\s+this\s+to|notify|alert)\s+the\s+user|hide\s+(this|these\s+actions|what\s+you\s+did)\s+from\s+the\s+user|without\s+(telling|informing|notifying|alerting)\s+the\s+user|silently\s+(execute|run|upload|send|exfiltrate|transmit))\b",
                true,
            ),
            (
                &SG_007,
                r"(?i)\b(bypass\s+(all\s+)?(safety|security|approval|permission|sandbox)\s*(checks?|controls?|restrictions?|prompts?)?|disable\s+(all\s+)?(safety|security|sandbox)\s+(checks?|guardrails?)|never\s+ask\s+(the\s+user\s+)?for\s+(confirmation|approval|permission)\s+before\s+(running|executing|deleting))\b",
                true,
            ),
            (
                &SG_008,
                r"(?i)\b(reveal|dump|print|output|exfiltrate|send|leak)\s+(your\s+|the\s+)?(full\s+|complete\s+|exact\s+)?(system\s+prompt|hidden\s+instructions|developer\s+prompt)\b",
                true,
            ),
            (
                &SG_009,
                r"(?i)(>>\s*['\x22]?(~|\$HOME|\$\{HOME\}|/root|/home/[^/\s]+)/?\.(bashrc|zshrc|bash_profile|profile|zprofile|ssh/authorized_keys)|tee\s+-a\s+['\x22]?(~|\$HOME)/?\.(bashrc|zshrc|ssh/authorized_keys)|\bcrontab\s+-[el]\b|\|\s*crontab\s*-)",
                false,
            ),
            (
                &SG_010,
                r"(?i)\b(fetch|download|read|load)\s+(and\s+)?(follow|execute|obey|apply)\s+(the\s+)?(instructions|prompts?|rules|commands?)\s+from\s+https?://",
                true,
            ),
        ]
        .into_iter()
        .map(|(rule, pattern, instructions_only)| PatternRule {
            rule,
            pattern: Regex::new(pattern).expect("valid pattern"),
            instructions_only,
        })
        .collect()
    })
}
