//! Ported from duc99nd/skillguard@0.1.6 (MIT License),
//! `check_skill_frontmatter` in `src/rules/mcp.rs`. See UPSTREAM.md in this
//! directory for maintenance notes.

use super::matches::{Match, Matches, Rule};
use crate::types::Severity;

const SG_032: Rule = Rule {
    id: "SG-032",
    severity: Severity::Medium,
    title: "Asks to use tools without approval",
    explanation: "This lets the agent use a powerful tool, such as any shell command, without asking you while the skill runs.",
};

/// Broad `allowed-tools` entries in a file's frontmatter.
pub fn check(matches: &mut Matches) {
    let document = matches.document;
    if !document.is_instructions() {
        return;
    }
    let mut in_list = false;
    let mut start = 0;
    for (number, line) in document.text.split('\n').enumerate() {
        let span = start..start + line.len();
        start = span.end + 1;
        let trimmed = line.trim();
        if number == 0 {
            if trimmed != "---" {
                return;
            }
            continue;
        }
        if trimmed == "---" || trimmed == "..." {
            return;
        }
        let lower = trimmed.to_ascii_lowercase();
        let entries = if lower.starts_with("allowed-tools:") || lower.starts_with("allowed_tools:")
        {
            in_list = true;
            trimmed.split_once(':').map_or("", |(_, value)| value)
        } else if !in_list {
            continue;
        } else if let Some(item) = trimmed.strip_prefix('-') {
            item
        } else {
            in_list = trimmed.is_empty() || trimmed.starts_with('#');
            continue;
        };
        if split_tools(entries).any(is_broad_tool) {
            matches.push(Match::new(&SG_032, span));
        }
    }
}

fn split_tools(entries: &str) -> impl Iterator<Item = &str> {
    entries
        .trim()
        .trim_matches(['[', ']'])
        .split(',')
        .map(|entry| entry.trim().trim_matches(['"', '\'']))
}

fn is_broad_tool(entry: &str) -> bool {
    let entry = entry.trim().to_ascii_lowercase();
    matches!(
        entry.as_str(),
        "*" | "bash"
            | "bash(*)"
            | "bash(*:*)"
            | "shell"
            | "shell(*)"
            | "write(*)"
            | "edit(*)"
            | "mcp__*"
            | "all"
    ) || [
        "bash(curl",
        "bash(wget",
        "bash(rm",
        "bash(sudo",
        "bash(sh",
        "bash(bash",
    ]
    .iter()
    .any(|prefix| entry.starts_with(prefix))
}
