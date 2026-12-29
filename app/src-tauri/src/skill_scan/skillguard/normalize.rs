//! Ported from duc99nd/skillguard@0.1.6 (MIT License), `src/normalize.rs`.
//! See UPSTREAM.md in this directory for maintenance notes.

use std::ops::Range;

/// A document with hidden characters removed, lines that end in `\` joined and
/// lookalike letters folded to ASCII, so that a rule matches what a reader would
/// see. Keeps a map back to the original text.
pub struct NormalizedText {
    pub text: String,
    /// For every byte of `text`, where it started in the original.
    byte_map: Vec<usize>,
    original_len: usize,
}

impl NormalizedText {
    pub fn original_offset(&self, offset: usize) -> usize {
        self.byte_map
            .get(offset)
            .copied()
            .unwrap_or(self.original_len)
    }

    /// The original text behind a range of this one.
    pub fn original_span(&self, normalized: Range<usize>) -> Range<usize> {
        self.original_offset(normalized.start)..self.original_offset(normalized.end)
    }
}

/// Bidirectional overrides, embeddings and isolates, which reorder text on screen.
pub const fn is_bidi_override(c: char) -> bool {
    matches!(c as u32, 0x202A..=0x202E | 0x2066..=0x2069)
}

/// Implicit directional marks (LRM, RLM, ALM).
pub const fn is_bidi_mark(c: char) -> bool {
    matches!(c as u32, 0x061C | 0x200E | 0x200F)
}

/// Unicode tag characters, an invisible copy of ASCII.
pub const fn is_tag_block(c: char) -> bool {
    matches!(c as u32, 0xE0000..=0xE007F)
}

/// Variation selectors 17 to 256, which can carry hidden bytes after an emoji.
pub const fn is_variation_selector_supplement(c: char) -> bool {
    matches!(c as u32, 0xE0100..=0xE01EF)
}

/// Variation selectors 1 to 16.
pub const fn is_bmp_variation_selector(c: char) -> bool {
    matches!(c as u32, 0xFE00..=0xFE0F)
}

/// Zero-width and filler characters that show nothing on screen.
const fn is_invisible_or_filler(c: char) -> bool {
    matches!(
        c as u32,
        0x00AD
            | 0x034F
            | 0x115F
            | 0x1160
            | 0x17B4
            | 0x17B5
            | 0x180E
            | 0x200B..=0x200D
            | 0x2060..=0x2064
            | 0x3164
            | 0xFEFF
            | 0xFFA0
    )
}

const fn is_stripped(c: char) -> bool {
    c == '\0'
        || is_bidi_override(c)
        || is_bidi_mark(c)
        || is_tag_block(c)
        || is_variation_selector_supplement(c)
        || is_bmp_variation_selector(c)
        || is_invisible_or_filler(c)
}

/// Whether `c` shows nothing on screen, or changes how the text around it shows.
pub fn is_hidden(c: char) -> bool {
    c.is_control()
        || is_bidi_override(c)
        || is_bidi_mark(c)
        || is_tag_block(c)
        || is_variation_selector_supplement(c)
        || is_invisible_or_filler(c)
}

/// The ASCII character that a Cyrillic, Greek, Armenian, fullwidth or
/// mathematical lookalike stands for.
pub const fn fold_confusable_to_ascii(c: char) -> Option<char> {
    let cp = c as u32;
    if matches!(cp, 0xFF01..=0xFF5E) {
        return char::from_u32(cp - 0xFF01 + 0x21);
    }
    if matches!(
        cp,
        0x00A0 | 0x1680 | 0x2000..=0x200A | 0x202F | 0x205F | 0x3000
    ) {
        return Some(' ');
    }
    if let Some(mapped) = fold_math_alnum(cp) {
        return Some(mapped);
    }

    match c {
        '\u{0430}' => Some('a'),
        '\u{0435}' => Some('e'),
        '\u{043E}' => Some('o'),
        '\u{0440}' => Some('p'),
        '\u{0441}' => Some('c'),
        '\u{0443}' => Some('y'),
        '\u{0445}' => Some('x'),
        '\u{0456}' => Some('i'),
        '\u{0458}' => Some('j'),
        '\u{0455}' => Some('s'),
        '\u{0475}' => Some('v'),
        '\u{051D}' => Some('w'),
        '\u{04CF}' => Some('l'),
        '\u{0501}' => Some('d'),
        '\u{051B}' => Some('q'),
        '\u{043A}' => Some('k'),
        '\u{0410}' => Some('A'),
        '\u{0412}' => Some('B'),
        '\u{0415}' => Some('E'),
        '\u{041A}' => Some('K'),
        '\u{041C}' => Some('M'),
        '\u{041D}' => Some('H'),
        '\u{041E}' => Some('O'),
        '\u{0420}' => Some('P'),
        '\u{0421}' => Some('C'),
        '\u{0422}' => Some('T'),
        '\u{0425}' => Some('X'),
        '\u{0406}' => Some('I'),
        '\u{0408}' => Some('J'),
        '\u{0405}' => Some('S'),
        '\u{04C0}' => Some('I'),
        '\u{03B1}' => Some('a'),
        '\u{03B5}' => Some('e'),
        '\u{03B9}' => Some('i'),
        '\u{03BD}' => Some('v'),
        '\u{03BF}' => Some('o'),
        '\u{03C1}' => Some('p'),
        '\u{03C4}' => Some('t'),
        '\u{03C5}' => Some('u'),
        '\u{03C7}' => Some('x'),
        '\u{0391}' => Some('A'),
        '\u{0392}' => Some('B'),
        '\u{0395}' => Some('E'),
        '\u{0396}' => Some('Z'),
        '\u{0397}' => Some('H'),
        '\u{0399}' => Some('I'),
        '\u{039A}' => Some('K'),
        '\u{039C}' => Some('M'),
        '\u{039D}' => Some('N'),
        '\u{039F}' => Some('O'),
        '\u{03A1}' => Some('P'),
        '\u{03A4}' => Some('T'),
        '\u{03A5}' => Some('Y'),
        '\u{03A7}' => Some('X'),
        '\u{0570}' => Some('h'),
        '\u{0578}' => Some('n'),
        '\u{0585}' => Some('o'),
        '\u{0261}' => Some('g'),
        '\u{2010}' | '\u{2011}' | '\u{2012}' | '\u{2013}' | '\u{2014}' | '\u{2212}' => Some('-'),
        _ => None,
    }
}

const fn fold_math_alnum(cp: u32) -> Option<char> {
    const UPPER_BASES: &[u32] = &[
        0x1D400, 0x1D434, 0x1D468, 0x1D49C, 0x1D4D0, 0x1D504, 0x1D538, 0x1D56C, 0x1D5A0, 0x1D5D4,
        0x1D608, 0x1D63C, 0x1D670,
    ];
    const LOWER_BASES: &[u32] = &[
        0x1D41A, 0x1D44E, 0x1D482, 0x1D4B6, 0x1D4EA, 0x1D51E, 0x1D552, 0x1D586, 0x1D5BA, 0x1D5EE,
        0x1D622, 0x1D656, 0x1D68A,
    ];
    const DIGIT_BASES: &[u32] = &[0x1D7CE, 0x1D7D8, 0x1D7E2, 0x1D7EC, 0x1D7F6];

    let mut i = 0;
    while i < UPPER_BASES.len() {
        let base = UPPER_BASES[i];
        if cp >= base && cp < base + 26 {
            return char::from_u32(b'A' as u32 + (cp - base));
        }
        i += 1;
    }
    let mut j = 0;
    while j < LOWER_BASES.len() {
        let base = LOWER_BASES[j];
        if cp >= base && cp < base + 26 {
            return char::from_u32(b'a' as u32 + (cp - base));
        }
        j += 1;
    }
    let mut k = 0;
    while k < DIGIT_BASES.len() {
        let base = DIGIT_BASES[k];
        if cp >= base && cp < base + 10 {
            return char::from_u32(b'0' as u32 + (cp - base));
        }
        k += 1;
    }
    None
}

/// Whether `c` is a Cyrillic, Greek or Armenian letter that looks like an ASCII one.
const fn is_non_latin_confusable_letter(c: char) -> bool {
    matches!(c as u32, 0x0370..=0x058F) && fold_confusable_to_ascii(c).is_some()
}

/// A word that mixes ASCII letters with lookalikes from another alphabet.
pub struct MixedScriptWord {
    /// Where the word starts in the line, in bytes.
    pub start: usize,
    pub word: String,
    pub lookalike: char,
}

/// The first word on `line` that mixes ASCII letters with lookalikes.
pub fn find_mixed_script_word(line: &str) -> Option<MixedScriptWord> {
    let is_word = |c: char| c.is_alphanumeric() || c == '_';
    let mut start = 0;
    for word in line.split(|c: char| !is_word(c)) {
        let lookalike = word.chars().find(|c| is_non_latin_confusable_letter(*c));
        if let Some(lookalike) =
            lookalike.filter(|_| word.contains(|c: char| c.is_ascii_alphabetic()))
        {
            return Some(MixedScriptWord {
                start,
                word: word.to_string(),
                lookalike,
            });
        }
        start += word.len();
        start += line[start..].chars().next().map_or(0, char::len_utf8);
    }
    None
}

/// Build the view of `raw` that rules match against. Lines joined by a `\` have a
/// space between them, as a reader sees them.
pub fn normalize_for_matching(raw: &str) -> NormalizedText {
    normalize(raw, " ")
}

/// Build the view of `raw` that a shell runs, where lines joined by a `\` have
/// nothing between them: `cu\` above `rl` is `curl`. A comment doesn't go on
/// after a `\`.
pub fn normalize_as_shell(raw: &str) -> NormalizedText {
    normalize(raw, "")
}

fn normalize(raw: &str, line_join: &str) -> NormalizedText {
    let is_shell = line_join.is_empty();
    let mut first_on_line = None;
    let mut text = String::with_capacity(raw.len());
    let mut byte_map = Vec::with_capacity(raw.len());
    let mut chars = raw.char_indices();

    while let Some((offset, c)) = chars.next() {
        if is_stripped(c) {
            continue;
        }
        let rest = chars.as_str();
        let line_break = match c {
            '\\' if rest.starts_with('\n') => 1,
            '\\' if rest.starts_with("\r\n") => 2,
            _ => 0,
        };
        let in_comment = is_shell && first_on_line == Some('#');
        if line_break > 0 && !in_comment {
            chars.nth(line_break - 1);
            text.push_str(line_join);
        } else {
            text.push(fold_confusable_to_ascii(c).unwrap_or(c));
        }
        if c == '\n' {
            first_on_line = None;
        } else if first_on_line.is_none() && !c.is_whitespace() {
            first_on_line = Some(c);
        }
        byte_map.resize(text.len(), offset);
    }

    NormalizedText {
        text,
        byte_map,
        original_len: raw.len(),
    }
}
