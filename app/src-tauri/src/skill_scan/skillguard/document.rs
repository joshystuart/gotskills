//! Ported from duc99nd/skillguard@0.1.6 (MIT License), `src/discovery.rs` and
//! `src/rules/mod.rs`. See UPSTREAM.md in this directory for maintenance notes.

use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom};
use std::ops::Range;
use std::path::Path;

use sha2::{Digest, Sha256};

use super::normalize::{normalize_for_matching, NormalizedText};
use crate::mirror::local::{hash_file, hex_digest};
use crate::mirror::skill_files::is_utf8;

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

/// Extensions of images, fonts, archives and other data. One that holds only
/// text is scanned anyway.
const BINARY_EXTENSIONS: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "tiff", "avif", "pdf", "woff", "woff2",
    "ttf", "otf", "eot", "mp3", "mp4", "wav", "ogg", "webm", "mov", "zip", "tar", "gz", "tgz",
    "bz2", "xz", "7z", "rar", "wasm", "pyc", "pyo", "so", "dylib", "dll", "exe", "o", "a", "class",
    "jar", "sqlite", "db",
];

/// Something about a text file that could hide its contents from a scan.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Anomaly {
    Oversized,
    BadEncoding,
}

/// What a file turned out to hold.
pub enum Contents {
    Text(Document),
    /// A compiled program, with a hash of its contents.
    Program {
        format: &'static str,
        digest: String,
    },
    /// Images, fonts, archives and other data that rules can't read.
    Binary,
}

/// A text file and the views that rules match against.
pub struct Document {
    pub path: String,
    pub text: String,
    pub normalized: NormalizedText,
    pub anomalies: Vec<Anomaly>,
    /// A hash of the whole file, including any part that wasn't scanned.
    pub digest: String,
    /// Whether this looks like data, not text. It is still searched for
    /// commands, because some shells run a file whatever else it holds.
    pub is_data: bool,
    line_starts: Vec<usize>,
}

impl Document {
    fn new(path: &str, bytes: Vec<u8>, digest: String, oversized: bool, is_data: bool) -> Self {
        let mut anomalies = Vec::new();
        if oversized && !is_data {
            anomalies.push(Anomaly::Oversized);
        }
        let has_nul = bytes.contains(&0);
        let text = String::from_utf8(bytes);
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

    /// The zero-based line that holds the byte at `offset`.
    pub fn line_at(&self, offset: usize) -> usize {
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
        self.normalized.original_offset(normalized.start)
            ..self.normalized.original_offset(normalized.end)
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
    let bytes = read_start_and_end(real, size)?;
    if let Some(format) = program_format(&bytes) {
        return Ok(Contents::Program {
            format,
            digest: digest(real)?,
        });
    }
    let is_data = match kind(path, &bytes) {
        Kind::Text => false,
        Kind::Unknown => true,
        Kind::Binary => return Ok(Contents::Binary),
    };
    Ok(Contents::Text(Document::new(
        path,
        bytes,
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

fn read_start_and_end(path: &Path, size: u64) -> io::Result<Vec<u8>> {
    let mut file = File::open(path)?;
    let mut bytes = Vec::new();
    file.by_ref().take(MAX_FILE_BYTES).read_to_end(&mut bytes)?;
    if size > MAX_FILE_BYTES {
        bytes.push(b'\n');
        let tail = size
            .saturating_sub(OVERSIZED_TAIL_BYTES)
            .max(MAX_FILE_BYTES);
        file.seek(SeekFrom::Start(tail))?;
        file.take(OVERSIZED_TAIL_BYTES).read_to_end(&mut bytes)?;
    }
    Ok(bytes)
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

enum Kind {
    Text,
    Binary,
    /// Not text, and its extension doesn't say what it is.
    Unknown,
}

fn kind(path: &str, bytes: &[u8]) -> Kind {
    let is_script = bytes.starts_with(b"#!");
    let is_utf16 = bytes.starts_with(b"\xff\xfe") || bytes.starts_with(b"\xfe\xff");
    let extension = extension(path);
    if is_script || is_utf16 || TEXT_EXTENSIONS.contains(&extension.as_str()) {
        return Kind::Text;
    }
    if BINARY_EXTENSIONS.contains(&extension.as_str()) {
        let sniffed = &bytes[..bytes.len().min(SNIFF_BYTES)];
        return if !sniffed.contains(&0) && is_utf8(sniffed) {
            Kind::Text
        } else {
            Kind::Binary
        };
    }
    let first_line = bytes.split(|byte| *byte == b'\n').next();
    if first_line.is_some_and(|line| line.contains(&0)) {
        Kind::Unknown
    } else {
        Kind::Text
    }
}
