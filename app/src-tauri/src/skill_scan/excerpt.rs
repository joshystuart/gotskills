//! Matched text, shortened and with hidden characters spelt out.

use super::skillguard::normalize::{is_bmp_variation_selector, is_hidden, is_tag_block};
use super::skillguard::unicode::is_stray_variation_selector;

const MAX_LENGTH: usize = 280;
const LENGTH_BEFORE_MATCH: usize = 80;

/// The part of `lines` around the match that starts at byte `matched`.
pub fn excerpt(lines: &str, matched: usize) -> String {
    let total = lines.chars().count();
    let skipped = if total <= MAX_LENGTH {
        0
    } else {
        lines[..matched]
            .chars()
            .count()
            .saturating_sub(LENGTH_BEFORE_MATCH)
    };
    let shown: String = lines.chars().skip(skipped).take(MAX_LENGTH).collect();
    let mut text = visible(shown.trim());
    if skipped > 0 {
        text.insert(0, '…');
    }
    if skipped + MAX_LENGTH < total {
        text.push('…');
    }
    text
}

/// `text` with every hidden character shown. Line breaks and tabs stay as they
/// are, and invisible tag characters are decoded to the text they spell.
pub fn visible(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    let mut last = None;
    while let Some(c) = chars.next() {
        let before = last.replace(c);
        let is_stray = is_bmp_variation_selector(c)
            && is_stray_variation_selector(before, chars.peek().copied());
        if let Some(first) = tag_letter(c) {
            out.push_str("[hidden: ");
            out.push(first);
            while let Some(letter) = chars.peek().copied().and_then(tag_letter) {
                out.push(letter);
                chars.next();
            }
            out.push(']');
        } else if c == '\r' && chars.peek() == Some(&'\n') {
            continue;
        } else if is_stray || is_hidden(c) && !matches!(c, '\n' | '\t') {
            out.push_str(&format!("\\u{{{:04X}}}", c as u32));
        } else {
            out.push(c);
        }
    }
    out
}

fn tag_letter(c: char) -> Option<char> {
    let letter = char::from_u32((c as u32).checked_sub(0xE0000)?)?;
    (is_tag_block(c) && (letter == ' ' || letter.is_ascii_graphic())).then_some(letter)
}
