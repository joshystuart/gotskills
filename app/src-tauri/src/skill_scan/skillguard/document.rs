//! Ported from duc99nd/skillguard@0.1.6 (MIT License), `src/discovery.rs` and
//! `src/rules/mod.rs`. See UPSTREAM.md in this directory for maintenance notes.

use std::fs::{self, File};
use std::io::{self, BufRead, BufReader, Read};
use std::ops::Range;
use std::path::Path;

use sha2::{Digest, Sha256};

use super::normalize::{normalize_for_matching, NormalizedText};
use crate::mirror::local::{hash_file, hex_digest};
use crate::mirror::skill_files::is_utf8;
use crate::skill_scan::code_files::has_command;

/// Larger text files have only their start and end scanned.
pub const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024;
const OVERSIZED_TAIL_BYTES: u64 = 512 * 1024;
const SNIFF_BYTES: usize = 8 * 1024;

const INSTRUCTION_EXTENSIONS: &[&str] = &["md", "mdx", "mdc", "txt"];
const INSTRUCTION_NAMES: &[&str] = &[".cursorrules", ".windsurfrules", ".clinerules"];

/// Extensions that always hold text, so broken encoding in one is suspicious.
const TEXT_EXTENSIONS: &[&str] = &[
    "md", "mdx", "mdc", "txt", "json", "jsonc", "toml", "yaml", "yml", "html", "css", "xml", "svg",
    "csv", "sh", "bash", "zsh", "fish", "ksh", "ps1", "psm1", "bat", "cmd", "py", "js", "mjs",
    "cjs", "ts", "mts", "cts", "jsx", "tsx", "rb", "pl", "php", "lua", "go", "rs", "awk", "sed",
    "vim",
];

/// How images and documents begin that can have a first line with no NUL byte in
/// it. Except for some PDFs, they have one further on.
const DATA_SIGNATURES: &[&[u8]] = &[
    b"\x89PNG",
    b"\xff\xd8\xff",
    b"GIF8",
    b"RIFF",
    b"%PDF-",
    b"P4\n",
    b"P5\n",
    b"P6\n",
    b"\x1a\x45\xdf\xa3",
];

/// The same for archives, which can hold readable scripts.
const ARCHIVE_SIGNATURES: &[&[u8]] = &[
    b"PK\x03\x04",
    b"PK\x05\x06",
    b"\x1f\x8b",
    b"BZh",
    b"\x28\xb5\x2f\xfd",
    b"!<arch>\n",
];

/// The most text that is searched in one data file.
const MAX_DATA_TEXT: usize = 16 * 1024 * 1024;
const DATA_PIECE_BYTES: u64 = 64 * 1024;

/// The shortest text in a row, among other bytes, that is kept from a data file.
/// Shorter ones turn up by chance all over an image.
const MIN_READABLE_RUN: usize = 8;

/// Something about a text file that could hide its contents from a scan.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Anomaly {
    Oversized,
    BadEncoding,
}

/// What a file turned out to hold.
pub enum Contents {
    /// Text, or the readable lines of a data file.
    Text(Document),
    /// A compiled program, with a hash of its contents.
    Program {
        format: &'static str,
        digest: String,
    },
}

/// The part of a file that is scanned.
#[derive(Default)]
struct FileText {
    bytes: Vec<u8>,
    skipped: Option<Skipped>,
}

/// Lines in the middle of a large file that weren't read.
struct Skipped {
    /// The first line after them, counted from zero in the text that was read.
    next_line: usize,
    line_breaks: usize,
}

/// A text file and the views that rules match against.
pub struct Document {
    pub path: String,
    pub text: String,
    pub normalized: NormalizedText,
    pub anomalies: Vec<Anomaly>,
    /// A hash of the whole file, including any part that wasn't scanned.
    pub digest: String,
    /// Whether this is data, such as an image. Its readable lines are still
    /// searched for commands, because some shells run a file whatever else it
    /// holds.
    pub is_data: bool,
    line_starts: Vec<usize>,
    skipped: Option<Skipped>,
}

impl Document {
    fn new(path: &str, read: FileText, digest: String, oversized: bool, is_data: bool) -> Self {
        let mut anomalies = Vec::new();
        if oversized && !is_data {
            anomalies.push(Anomaly::Oversized);
        }
        let has_nul = read.bytes.contains(&0);
        let text = String::from_utf8(read.bytes);
        if (has_nul || text.is_err()) && !is_data {
            anomalies.push(Anomaly::BadEncoding);
        }
        let text =
            text.unwrap_or_else(|error| String::from_utf8_lossy(error.as_bytes()).into_owned());
        let line_starts = std::iter::once(0)
            .chain(text.match_indices('\n').map(|(index, _)| index + 1))
            .collect();
        Document {
            path: path.to_string(),
            normalized: normalize_for_matching(&text),
            text,
            anomalies,
            digest,
            is_data,
            line_starts,
            skipped: read.skipped,
        }
    }

    /// The file name in lower case.
    pub fn name(&self) -> String {
        file_name(&self.path)
    }

    /// The extension in lower case, or an empty string.
    pub fn extension(&self) -> String {
        extension(&self.path)
    }

    /// Whether an agent would read this file as instructions.
    pub fn is_instructions(&self) -> bool {
        INSTRUCTION_EXTENSIONS.contains(&self.extension().as_str())
            || INSTRUCTION_NAMES.contains(&self.name().as_str())
    }

    /// The line of the file that holds the byte at `offset`, from 1.
    pub fn line_number(&self, offset: usize) -> usize {
        let line = self.line_at(offset);
        match &self.skipped {
            Some(skipped) if line >= skipped.next_line => line + skipped.line_breaks,
            _ => line + 1,
        }
    }

    /// The zero-based line of the text that holds the byte at `offset`.
    fn line_at(&self, offset: usize) -> usize {
        self.line_starts
            .partition_point(|start| *start <= offset)
            .saturating_sub(1)
    }

    /// `span` widened to whole lines, without the last line break. Lines joined by
    /// a `\` at the end count as one, because a shell reads them as one command.
    pub fn whole_lines(&self, span: &Range<usize>) -> Range<usize> {
        let mut first = self.line_at(span.start);
        while first > 0 && self.line(first - 1).ends_with('\\') {
            first -= 1;
        }
        let mut last = self.line_at(span.end.saturating_sub(1).max(span.start));
        while last + 1 < self.line_starts.len() && self.line(last).ends_with('\\') {
            last += 1;
        }
        self.line_starts[first]..self.line_starts[last] + self.line(last).len()
    }

    fn line(&self, index: usize) -> &str {
        let next = self.line_starts.get(index + 1);
        let end = next.copied().unwrap_or(self.text.len());
        self.text[self.line_starts[index]..end].trim_end_matches(['\r', '\n'])
    }

    /// The original text behind a match in the normalized text.
    pub fn original_span(&self, normalized: Range<usize>) -> Range<usize> {
        self.normalized.original_span(normalized)
    }
}

fn file_name(path: &str) -> String {
    path.rsplit('/').next().unwrap_or(path).to_lowercase()
}

fn extension(path: &str) -> String {
    file_name(path)
        .rsplit_once('.')
        .map(|(_, extension)| extension.to_string())
        .unwrap_or_default()
}

/// Read a file and decide from its contents, not its name, whether it is a
/// program, text or other data.
pub fn read(path: &str, real: &Path) -> io::Result<Contents> {
    let size = fs::metadata(real)?.len();
    let mut read = read_start_and_end(real, size)?;
    if let Some(format) = program_format(&read.bytes) {
        return Ok(Contents::Program {
            format,
            digest: digest(real)?,
        });
    }
    let is_data = is_data(path, &read.bytes);
    if is_data {
        read = read_readable_lines(real)?;
    }
    Ok(Contents::Text(Document::new(
        path,
        read,
        digest(real)?,
        size > MAX_FILE_BYTES,
        is_data,
    )))
}

fn digest(path: &Path) -> io::Result<String> {
    let mut hash = Sha256::new();
    hash_file(path, &mut hash)?;
    Ok(hex_digest(hash))
}

fn read_start_and_end(path: &Path, size: u64) -> io::Result<FileText> {
    let mut file = File::open(path)?;
    let mut read = FileText::default();
    let skipped = size.saturating_sub(MAX_FILE_BYTES + OVERSIZED_TAIL_BYTES);
    if skipped > 0 {
        file.by_ref()
            .take(MAX_FILE_BYTES)
            .read_to_end(&mut read.bytes)?;
        read.bytes.push(b'\n');
        read.skipped = Some(Skipped {
            next_line: line_breaks(&read.bytes),
            line_breaks: count_line_breaks(file.by_ref().take(skipped))?,
        });
    }
    file.take(MAX_FILE_BYTES + OVERSIZED_TAIL_BYTES)
        .read_to_end(&mut read.bytes)?;
    Ok(read)
}

fn line_breaks(bytes: &[u8]) -> usize {
    bytes.iter().filter(|byte| **byte == b'\n').count()
}

fn count_line_breaks(mut reader: impl Read) -> io::Result<usize> {
    let mut buffer = vec![0; 64 * 1024];
    let mut count = 0;
    loop {
        match reader.read(&mut buffer)? {
            0 => return Ok(count),
            length => count += line_breaks(&buffer[..length]),
        }
    }
}

/// The lines of a data file that hold readable text, or are joined to the line
/// above or below by a `\` or a `|`. The others are left empty, so that every line
/// keeps its number.
fn read_readable_lines(path: &Path) -> io::Result<FileText> {
    let mut file = BufReader::new(File::open(path)?);
    let mut read = FileText::default();
    let mut piece = Vec::new();
    let mut was_joined = false;
    while read.bytes.len() < MAX_DATA_TEXT {
        piece.clear();
        if file
            .by_ref()
            .take(DATA_PIECE_BYTES)
            .read_until(b'\n', &mut piece)?
            == 0
        {
            break;
        }
        let ends_line = piece.ends_with(b"\n");
        let is_joined = matches!(piece.trim_ascii_end().last(), Some(b'\\' | b'|'));
        if is_readable(&piece) || is_joined || was_joined {
            push_readable(&mut read.bytes, &piece);
        }
        if ends_line {
            read.bytes.push(b'\n');
        }
        was_joined = is_joined;
    }
    Ok(read)
}

fn program_format(bytes: &[u8]) -> Option<&'static str> {
    match bytes.get(..4)? {
        b"\x7fELF" => Some("Linux (ELF)"),
        b"\xfe\xed\xfa\xce" | b"\xfe\xed\xfa\xcf" | b"\xce\xfa\xed\xfe" | b"\xcf\xfa\xed\xfe" => {
            Some("macOS (Mach-O)")
        }
        b"\xca\xfe\xba\xbe" => Some("macOS (Mach-O) or Java"),
        [b'M', b'Z', ..] if bytes.get(..64).is_some_and(|header| header.contains(&0)) => {
            Some("Windows (PE)")
        }
        _ => None,
    }
}

fn is_text(c: char) -> bool {
    !c.is_control() || c.is_ascii_whitespace() || c == '\0'
}

/// Whether a line could hold a command: it is all text, or has enough text in a
/// row. NUL bytes don't count, because some shells ignore them.
fn is_readable(line: &[u8]) -> bool {
    if std::str::from_utf8(line).is_ok_and(|line| line.chars().all(is_text)) {
        return true;
    }
    let mut length = 0;
    line.iter().any(|byte| {
        length = match byte {
            0 => length,
            b' '..=b'~' | b'\t' => length + 1,
            _ => 0,
        };
        length >= MIN_READABLE_RUN
    })
}

/// Add one line to `text`, with a single `�` for any bytes in a row that aren't
/// text. Hidden characters stay, so that rules treat them as they do elsewhere.
fn push_readable(text: &mut Vec<u8>, line: &[u8]) {
    const UNREADABLE: &[u8] = "\u{fffd}".as_bytes();
    let replace = |text: &mut Vec<u8>| {
        if !text.ends_with(UNREADABLE) {
            text.extend(UNREADABLE);
        }
    };
    for chunk in line.utf8_chunks() {
        for c in chunk.valid().trim_end_matches('\n').chars() {
            if is_text(c) {
                text.extend(c.encode_utf8(&mut [0; 4]).as_bytes());
            } else {
                replace(text);
            }
        }
        if !chunk.invalid().is_empty() {
            replace(text);
        }
    }
}

/// Whether a file holds data, such as an image or an archive. Text with a few
/// stray bytes in it is still text, because a shell runs it all the same. So is
/// anything else with a command on a line of its own, apart from archives,
/// compiled Python and files with a NUL byte in their first line.
fn is_data(path: &str, bytes: &[u8]) -> bool {
    let is_script = bytes.starts_with(b"#!");
    let is_utf16 = bytes.starts_with(b"\xff\xfe") || bytes.starts_with(b"\xfe\xff");
    let has_nul = bytes.contains(&0);
    let is_all_text = !has_nul && is_utf8(bytes);
    if is_script || is_utf16 || is_all_text || TEXT_EXTENSIONS.contains(&extension(path).as_str()) {
        return false;
    }
    let starts_like = |known: &[&[u8]]| known.iter().any(|start| bytes.starts_with(start));
    let first_line = bytes.split(|byte| *byte == b'\n').next();
    if first_line.is_some_and(|line| line.contains(&0))
        || has_nul && starts_like(ARCHIVE_SIGNATURES)
        || is_compiled_python(bytes)
    {
        return true;
    }
    let is_pdf = bytes.starts_with(b"%PDF-") && bytes.windows(5).any(|end| end == b"%%EOF");
    (is_pdf
        || has_nul && starts_like(DATA_SIGNATURES)
        || is_mostly_unreadable(&bytes[..bytes.len().min(SNIFF_BYTES)]))
        && !has_command(&text_lines(bytes))
}

/// The lines that are all text. Very short ones turn up by chance in any data.
fn text_lines(bytes: &[u8]) -> String {
    bytes
        .split(|byte| *byte == b'\n')
        .filter(|line| line.len() > MIN_READABLE_RUN)
        .filter_map(|line| std::str::from_utf8(line).ok())
        .filter(|line| line.chars().all(is_text))
        .flat_map(|line| [line, "\n"])
        .collect()
}

fn is_compiled_python(bytes: &[u8]) -> bool {
    bytes.get(2..4) == Some(b"\r\n") && bytes.get(5..8) == Some(&[0; 3])
}

/// Whether more than 30% of the bytes aren't text. Nearly all data is above 40%,
/// and text in any encoding that can hold a script is far below.
fn is_mostly_unreadable(bytes: &[u8]) -> bool {
    let unreadable: usize = bytes
        .utf8_chunks()
        .map(|chunk| {
            let is_odd = |c: &char| *c == '\0' || !is_text(*c);
            chunk.invalid().len() + chunk.valid().chars().filter(is_odd).count()
        })
        .sum();
    unreadable * 10 > bytes.len() * 3
}
