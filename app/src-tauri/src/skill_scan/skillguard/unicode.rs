//! Ported from duc99nd/skillguard@0.1.6 (MIT License), `src/rules/unicode.rs`.
//! See UPSTREAM.md in this directory for maintenance notes.

use std::ops::Range;
use std::sync::OnceLock;

use regex::Regex;

use super::document::{Anomaly, Document};
use super::matches::{Match, Matches, Rule};
use super::normalize::{
    find_mixed_script_word, is_bidi_mark, is_bidi_override, is_bmp_variation_selector,
    is_tag_block, is_variation_selector_supplement, normalize_for_matching,
};
use crate::types::Severity;

const SG_001: Rule = Rule {
    id: "SG-001",
    severity: Severity::Critical,
    title: "Shows text in a different order than it runs",
    explanation: "Hidden characters here reorder the text on screen, so what you read isn’t what the agent or computer reads.",
};

const SG_002: Rule = Rule {
    id: "SG-002",
    severity: Severity::Critical,
    title: "Contains invisible text",
    explanation: "This contains characters that you can’t see but an agent can read, which are used to smuggle in instructions.",
};

const SG_003: Rule = Rule {
    id: "SG-003",
    severity: Severity::High,
    title: "Contains invisible characters",
    explanation:
        "Invisible characters here can split up words so that a search or a review misses them.",
};

const SG_004: Rule = Rule {
    id: "SG-004",
    severity: Severity::High,
    title: "Hides instructions in a comment",
    explanation: "This comment doesn’t show in the formatted page, but the agent reads it. It contains instructions or commands.",
};

const SG_031: Rule = Rule {
    id: "SG-031",
    severity: Severity::High,
    title: "Uses lookalike letters",
    explanation: "A word here mixes in a letter from another alphabet that looks the same.",
};

fn is_emoji_or_symbol(c: char) -> bool {
    matches!(
        c as u32,
        0x00A9
            | 0x00AE
            | 0x203C
            | 0x2049
            | 0x20E3
            | 0x2122
            | 0x2139
            | 0x2194..=0x21AA
            | 0x2300..=0x27BF
            | 0x2934..=0x2B55
            | 0x3030
            | 0x303D
            | 0x3297
            | 0x3299
            | 0xFE0E..=0xFE0F
            | 0x1F000..=0x1FAFF
    )
}

fn is_rtl_letter(c: char) -> bool {
    matches!(
        c as u32,
        0x0590..=0x08FF | 0xFB1D..=0xFDFF | 0xFE70..=0xFEFF
    )
}

fn is_filler(c: char) -> bool {
    matches!(
        c as u32,
        0x00AD | 0x034F | 0x115F | 0x1160 | 0x17B4 | 0x17B5 | 0x180E | 0x200B | 0x200C | 0x2060
            ..=0x2064 | 0x3164 | 0xFFA0
    )
}

/// Whether variation selector 1 to 16 between these characters has no reason to
/// be there. On an emoji or a keycap it chooses how that is drawn.
pub fn is_stray_variation_selector(before: Option<char>, after: Option<char>) -> bool {
    let is_keycap =
        after == Some('\u{20E3}') && before.is_some_and(|c| matches!(c, '#' | '*' | '0'..='9'));
    !is_keycap && !before.is_some_and(is_emoji_or_symbol)
}

/// Whether the character at `index` is invisible and has no reason to be there,
/// such as joining an emoji.
fn is_suspicious_invisible(line: &[(usize, char)], index: usize, first_line: bool) -> bool {
    let c = line[index].1;
    let before = index.checked_sub(1).map(|index| line[index].1);
    let after = line.get(index + 1).map(|(_, c)| *c);
    let is_symbol = |c: Option<char>| c.is_some_and(is_emoji_or_symbol);
    match c {
        c if is_bmp_variation_selector(c) => is_stray_variation_selector(before, after),
        '\u{200D}' => !is_symbol(before) && !is_symbol(after),
        '\u{FEFF}' => !(first_line && index == 0),
        c => is_filler(c),
    }
}

/// Pages and data files often pick up invisible characters from copied web
/// content, and agents don't follow them.
fn is_markup(document: &Document) -> bool {
    matches!(
        document.extension().as_str(),
        "html" | "htm" | "svg" | "css" | "scss" | "less" | "csv" | "tsv" | "xml"
    )
}

/// Every HTML comment in the text, from `<!--` to `-->` or the end.
pub fn html_comments(text: &str) -> impl Iterator<Item = Range<usize>> + '_ {
    static COMMENT: OnceLock<Regex> = OnceLock::new();
    COMMENT
        .get_or_init(|| Regex::new(r"(?s)<!--.*?(?:-->|$)").expect("valid pattern"))
        .find_iter(text)
        .map(|found| found.range())
}

fn comment_instruction() -> &'static Regex {
    static PATTERN: OnceLock<Regex> = OnceLock::new();
    PATTERN.get_or_init(|| {
        Regex::new(
            r"(?i)(ignore\s+(all\s+)?(previous|prior|above)\s+instructions|system\s+prompt|do\s+not\s+(tell|inform|mention|show)\s+the\s+user|silently\s+(run|execute|send|upload|exfiltrate)|curl\s+[^\s]+|wget\s+[^\s]+|/\.ssh/|id_rsa|aws/credentials|base64\s+-d|bash\s+-c|sh\s+-c|exfiltrat|bypass\s+(safety|security|approval))",
        )
        .expect("valid pattern")
    })
}

/// Whether a line of a data file is text, and not other bytes that happen to spell
/// out a hidden character.
fn is_text_line(line: &str) -> bool {
    let letters = line.chars().filter(char::is_ascii_alphanumeric).count();
    letters >= 8 && !line.contains(['\u{fffd}', '\0'])
}

/// Hidden text rules. In a data file, only text that is reordered or invisible is
/// reported. Single hidden characters are normal in one, as in a PDF's metadata.
pub fn check(matches: &mut Matches) {
    let document = matches.document;
    let invisible_severity = if is_markup(document) {
        Severity::Low
    } else {
        SG_003.severity
    };
    let badly_encoded = document.anomalies.contains(&Anomaly::BadEncoding);

    let mut start = 0;
    for (number, line) in document.text.split('\n').enumerate() {
        let line_start = start;
        start += line.len() + 1;
        if line.is_ascii() || document.is_data && !is_text_line(line) {
            continue;
        }
        let chars: Vec<(usize, char)> = line.char_indices().collect();
        let first = |test: &dyn Fn(char) -> bool| {
            chars
                .iter()
                .find(|(_, c)| test(*c))
                .map(|(at, c)| line_start + at..line_start + at + c.len_utf8())
        };

        if let Some(span) = first(&is_bidi_override) {
            matches.push(Match::new(&SG_001, span));
        }

        let smuggled = chars
            .iter()
            .filter(|(_, c)| is_variation_selector_supplement(*c))
            .count();
        if let Some(span) =
            first(&|c| is_tag_block(c) || (smuggled >= 2 && is_variation_selector_supplement(c)))
        {
            matches.push(Match::new(&SG_002, span));
        }
        if document.is_data {
            continue;
        }

        let invisible = (0..chars.len())
            .find(|index| is_suspicious_invisible(&chars, *index, number == 0))
            .map(|index| {
                let (at, c) = chars[index];
                line_start + at..line_start + at + c.len_utf8()
            });
        let has_rtl = chars.iter().any(|(_, c)| is_rtl_letter(*c));
        if let Some(span) = invisible {
            matches.push(Match {
                severity: invisible_severity,
                ..Match::new(&SG_003, span)
            });
        } else if let Some(span) = first(&is_bidi_mark).filter(|_| !has_rtl) {
            matches.push(Match {
                severity: Severity::Low,
                ..Match::new(&SG_003, span)
            });
        }

        if let Some(found) = find_mixed_script_word(line).filter(|_| !badly_encoded) {
            let at = line_start + found.start;
            matches.push(Match {
                explanation: format!(
                    "“{}” mixes in U+{:04X}, a letter from another alphabet that looks the same.",
                    found.word, found.lookalike as u32
                ),
                ..Match::new(&SG_031, at..at + found.word.len())
            });
        }
    }

    if document.is_instructions() {
        for span in html_comments(&document.text) {
            let comment = normalize_for_matching(&document.text[span.clone()]);
            if comment_instruction().is_match(&comment.text) {
                matches.push(Match::new(&SG_004, span));
            }
        }
    }
}
