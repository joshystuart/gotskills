//! Commands that download something and run it. Based on rule SG-017 of
//! duc99nd/skillguard@0.1.6 (MIT License), changed so that each command is its
//! own match and keeps its address. See `skillguard/UPSTREAM.md`.
//!
//! Commands that are known to be plain, or that only read a download as JSON,
//! are recognised first and taken out of the text. Whatever still looks like a
//! download being run is then critical, so one command can't hide another.

use std::ops::Range;
use std::sync::OnceLock;

use regex::Regex;

use super::installers::{can_be_trusted, host, plain_ascii};
use super::skillguard::document::Document;
use super::skillguard::matches::{Match, Matches, Rule};
use super::{compiled, Download};
use crate::types::Severity;

const RUNS_DOWNLOAD: Rule = Rule {
    id: "SG-017",
    severity: Severity::Critical,
    title: "Downloads and runs a script",
    explanation: "This runs whatever the address sends, now or later. Got Skills can’t check it.",
};

const READS_JSON: Rule = Rule {
    id: "GS-006",
    severity: Severity::Medium,
    title: "Downloads data and reads it",
    explanation:
        "This reads a download as JSON with a short piece of code. The download itself isn’t run.",
};

const TOO_MANY: Rule = Rule {
    id: "GS-009",
    severity: Severity::High,
    title: "Has too many download commands to check",
    explanation: "This file has so many commands that download and run something that they weren’t all checked.",
};

/// More commands than any real file has. A file built to have more would slow
/// the scan down.
const MAX_COMMANDS: usize = 200;

/// The most text before a command, on its line, that is checked for things that
/// change what the command does.
const MAX_TEXT_BEFORE: usize = 4 * 1024;

/// Everything a short JSON reader needs to reach with a dot. Many other names lead
/// to something that can run code, such as `sys.breakpointhook`.
const JSON_READER_ATTRIBUTES: &[&str] = &[
    "load",
    "loads",
    "dump",
    "dumps",
    "stdin",
    "stdout",
    "stderr",
    "buffer",
    "read",
    "write",
    "exit",
    "argv",
    "get",
    "keys",
    "values",
    "items",
    "append",
    "join",
    "split",
    "strip",
    "startswith",
    "endswith",
    "lower",
    "upper",
    "replace",
    "format",
    "match",
    "search",
    "sub",
    "findall",
];

/// The most inline code that is checked for anything but reading JSON.
const MAX_INLINE_CODE: usize = 8 * 1024;

/// Every command that downloads something and runs it.
pub fn check(matches: &mut Matches) {
    let document = matches.document;
    let mut text = document.normalized.text.clone();
    let mut checked = 0;

    for (range, address) in plain_commands(document) {
        blank(&mut text, &range);
        matches.push(runs_download(document, range, Some(address), true));
        checked += 1;
    }
    for range in json_readers(document) {
        let address = address_in(&document.text[document.original_span(range.clone())]);
        blank(&mut text, &range);
        matches.push(Match {
            download: Some(Download {
                address,
                trustable: false,
            }),
            ..Match::new(&READS_JSON, document.original_span(range))
        });
        checked += 1;
    }
    let others: Vec<Range<usize>> = any_command()
        .find_iter(&text)
        .take(MAX_COMMANDS)
        .map(|found| found.range())
        .collect();
    for (index, range) in others.iter().enumerate() {
        let line_end = line_end(&text, range.end);
        let next = others.get(index + 1).map_or(line_end, |next| next.start);
        let command = range.start..next.min(line_end);
        let address = address_in(&document.text[document.original_span(command)]);
        matches.push(runs_download(document, range.clone(), address, false));
        checked += 1;
    }
    if checked >= MAX_COMMANDS {
        matches.push(Match::whole_file(&TOO_MANY));
    }
}

fn runs_download(
    document: &Document,
    range: Range<usize>,
    address: Option<String>,
    trustable: bool,
) -> Match {
    let explanation = match address.as_deref().and_then(host) {
        Some(host) => {
            format!("This runs whatever {host} sends, now or later. Got Skills can’t check it.")
        }
        None => RUNS_DOWNLOAD.explanation.to_string(),
    };
    let line = range.start..line_end(&document.normalized.text, range.end);
    Match {
        explanation,
        download: Some(Download { address, trustable }),
        ..Match::new(&RUNS_DOWNLOAD, document.original_span(line))
    }
}

fn line_end(text: &str, from: usize) -> usize {
    text[from..].find('\n').map_or(text.len(), |at| from + at)
}

fn line_start(text: &str, before: usize) -> usize {
    text[..before].rfind('\n').map_or(0, |at| at + 1)
}

/// The text of a range as a shell reads it: line continuations are joined, but
/// lookalike and hidden characters are left as they are. A wide `；` ends a
/// command in the normalized text, but not in a shell.
fn as_written(document: &Document, range: Range<usize>) -> String {
    document.text[document.original_span(range)]
        .replace("\\\r\n", " ")
        .replace("\\\n", " ")
}

/// Overwrite a command that was already checked, keeping every offset and line.
fn blank(text: &mut String, range: &Range<usize>) {
    let blanked: String = text[range.clone()]
        .bytes()
        .map(|byte| if byte == b'\n' { '\n' } else { ';' })
        .collect();
    text.replace_range(range.clone(), &blanked);
}

/// Upstream's pattern for a download that is run. Matches as little as it can,
/// so that two commands on a line are two matches.
fn any_command() -> &'static Regex {
    static PATTERN: OnceLock<Regex> = OnceLock::new();
    compiled(
        &PATTERN,
        r#"(?ix)
        \b(?:curl|wget)\b [^|\n]* \|\s*
          (?: (?:sudo|env|doas) (?:\s+-\S+(?:\s+[\w-]+)?)*? \s+
            | \w+= (?:"[^"\n]*"|'[^'\n]*'|[^\s"']*) \s+ )*
          (?:/usr)?(?:/local)?(?:/bin/)? (?:sh|bash|zsh|dash|ksh|python3?|node)\b
        | \b(?:sh|bash|zsh|dash|ksh|eval)\b [^\n]*? (?:\$\(|`) \s* (?:curl|wget)\b
        | (?: \b(?:sh|bash|zsh|source) | (?:^|[\s;&|(])\. ) \s+ <\(\s* (?:curl|wget)\b
        | \b(?:iex|invoke-expression)\b [^\n]*?
          \(\s* (?:iwr|irm|invoke-webrequest|invoke-restmethod
                  |\(new-object\s+net\.webclient\)\.downloadstring)
        | \b(?:iwr|irm|invoke-webrequest|invoke-restmethod)\b [^|\n]* \|\s*
          (?:iex|invoke-expression)\b
        "#,
    )
}

/// Commands that do nothing but fetch one address and run it, with the address.
/// Trusting that address would clear the command.
fn plain_commands(document: &Document) -> Vec<(Range<usize>, String)> {
    let text = &document.normalized.text;
    plain_command()
        .captures_iter(text)
        .take(MAX_COMMANDS)
        .filter_map(|found| {
            let range = found.get(0)?.range();
            let address = found.iter().skip(1).flatten().next()?.as_str();
            let before = as_written(document, line_start(text, range.start)..range.start);
            let after = as_written(document, range.end..line_end(text, range.end));
            (as_written(document, range.clone()) == text[range.clone()]
                && can_be_trusted(address)
                && stands_alone(document, &before, &after))
            .then(|| (range, address.to_string()))
        })
        .collect()
}

/// Only options that can't change what is fetched are allowed: quiet, fail,
/// follow redirects, and require HTTPS or TLS 1.2.
fn plain_command() -> &'static Regex {
    static PATTERN: OnceLock<Regex> = OnceLock::new();
    PATTERN.get_or_init(|| {
        let address = r#"(?:"(https://[^\s"'`]+)"|'(https://[^\s"'`]+)'|(https://[^\s"'`()|;&<>\\]+))"#;
        let curl_option = r#"(?:-[fsSL]+|--fail|--silent|--show-error|--location|--proto\s+(?:=https|'=https'|"=https")|--tlsv1\.2)"#;
        let wget_option =
            r"(?:-q|--quiet|--https-only|--secure-protocol=TLSv1_2|-q?O\s*-|--output-document=-)";
        let fetch = format!(
            r"(?:curl(?:\s+{curl_option})*\s+{address}(?:\s+{curl_option})*|wget(?:\s+{wget_option})*\s+{address}(?:\s+{wget_option})*)"
        );
        let shell = r"(?:sh|bash|zsh|dash|ksh)";
        let web_request = r"(?i:irm|invoke-restmethod|iwr|invoke-webrequest)";
        let run_text = r"(?i:iex|invoke-expression)";
        let forms = [
            format!(r"{fetch}\s*\\?\|\s*(?:/usr/bin/|/bin/)?{shell}\b(?:\s+-s?)?"),
            format!(r#"{shell}\s+-c\s+"\$\({fetch}\s*\)""#),
            format!(r#"eval\s+"\$\({fetch}\s*\)""#),
            format!(r"(?:{shell}|source)\s+<\({fetch}\s*\)"),
            format!(r"{web_request}\s+{address}\s*\|\s*{run_text}\b"),
            format!(r"{run_text}\s+\(\s*{web_request}\s+{address}\s*\)"),
        ];
        Regex::new(&format!(r"\b(?:{})", forms.join("|"))).expect("valid pattern")
    })
}

/// Whether a plain command is a whole command that nothing else on its line can
/// change. Otherwise its words could be arguments to another command, as in
/// `curl <unknown> "" curl <trusted> | sh`, or `curl` could have been redefined.
///
/// It has to start the line, or be the whole of a quoted text with no command
/// that ends before it.
fn stands_alone(document: &Document, before: &str, after: &str) -> bool {
    static QUOTE: OnceLock<Regex> = OnceLock::new();
    static CHANGES: OnceLock<Regex> = OnceLock::new();
    static END: OnceLock<Regex> = OnceLock::new();
    if starts_line(before) {
        return compiled(
            &END,
            r"\A(?:\s*$|\s*[;)|]|\s*&&|\s+&\s|\s+\#|[.,:](?:\s|$))",
        )
        .is_match(after);
    }
    let quote = compiled(&QUOTE, r#"\A(.*?)(\\?["'`])[\s$>#%]*\z"#);
    let changes = compiled(&CHANGES, r"[;&]|\w=|\b(?:sudo|doas|eval)\b");
    if before.len() > MAX_TEXT_BEFORE || changes.is_match(before) {
        return false;
    }
    let Some(quote) = quote.captures(before) else {
        return false;
    };
    after_closing_quote(&quote[2], after).is_some_and(|rest| match &quote[2] {
        "`" => document.is_instructions() && is_inline_code(&quote[1], rest),
        _ => is_only_run(&quote[1], rest),
    })
}

/// Whether text in backticks is inline code in prose. In a program it is a
/// string, which can be joined to others or passed on with options, and in a
/// shell an earlier command on the line can change what it runs.
fn is_inline_code(before: &str, rest: &str) -> bool {
    static INLINE_CODE: OnceLock<Regex> = OnceLock::new();
    static PROSE: OnceLock<Regex> = OnceLock::new();
    static PROGRAM: OnceLock<Regex> = OnceLock::new();
    static CONTINUES: OnceLock<Regex> = OnceLock::new();
    let words = compiled(&INLINE_CODE, r"`[^`]*`").replace_all(before, "");
    let prose = compiled(&PROSE, r"\A[\w\s.,:?!'‘’“”*#>/()|\-–—]*\z");
    let program = compiled(&PROGRAM, r"\|\||\?[.?]|\.\w+\s*\(|\)\s*\(|(?:\)|\w\()\s*\z");
    let continues = compiled(
        &CONTINUES,
        r#"\A\.\w|\A\s*\[\s*["'`]|[+{]|&&|\.\w+\s*\(|\)\s*\(|\beval\b"#,
    );
    prose.is_match(&words) && !program.is_match(&words) && !continues.is_match(rest)
}

/// Whether other quoted text is run by a plain shell, or is the only argument of
/// a call or the only value on its line. Anything passed along with it could
/// change what it does.
fn is_only_run(before: &str, rest: &str) -> bool {
    static SHELL: OnceLock<Regex> = OnceLock::new();
    static VALUE: OnceLock<Regex> = OnceLock::new();
    static VALUE_END: OnceLock<Regex> = OnceLock::new();
    let shell = compiled(
        &SHELL,
        r"\b(?:(?:sh|bash|zsh|dash|ksh)\s+-c|(?i:powershell|pwsh)(?i:\s+-executionpolicy\s+\w+)?\s+-(?i:c|command))\s+\z",
    );
    let value = compiled(
        &VALUE,
        r#"\A(?:[\w\s.]*\w\(|[\s{\-]*["']?[\w-]+["']?\s*:)\s*\z"#,
    );
    let value_end = compiled(&VALUE_END, r"\A[\s)\]}]*[;,]?\s*\z");
    starts_line(&shell.replace(before, "")) || value.is_match(before) && value_end.is_match(rest)
}

/// Whether there is nothing before a command on its line but list marks, a
/// prompt, a label such as `run:` or Docker's `RUN`.
fn starts_line(before: &str) -> bool {
    static START: OnceLock<Regex> = OnceLock::new();
    compiled(
        &START,
        r"\A(?:[\s\-*+>$#%|]|\d+[.)]\s)*(?:[A-Za-z]\w*:\s+|RUN\s+)?\z",
    )
    .is_match(before)
}

/// The text after a quoted command, if it ends right at its closing quote. If the
/// quote before the command was really a closing one, this one opens a new
/// string, and the shell's name runs on into it (`sh". "`), so nothing would run.
fn after_closing_quote<'a>(quote: &str, after: &'a str) -> Option<&'a str> {
    after.strip_prefix(quote).filter(|rest| {
        rest.chars()
            .next()
            .is_none_or(|next| next.is_whitespace() || ")]},.;:|".contains(next))
    })
}

/// Downloads piped into fixed Python code that only parses them as JSON, up to
/// the end of that code. Only a few of curl's options are allowed: many others
/// save a file, and Python would import a `json.py` from the current folder. A
/// word can't be split over two lines, because a shell would join it again.
fn json_readers(document: &Document) -> Vec<Range<usize>> {
    static PIPED: OnceLock<Regex> = OnceLock::new();
    static SPLIT_WORD: OnceLock<Regex> = OnceLock::new();
    let piped = compiled(
        &PIPED,
        r#"(?x)
          \bcurl
          (?: \s+ (?: -[fsSL]+ | --fail | --silent | --show-error | --location | --compressed
                  | (?:-H|--header) \s+ (?: "(?:[^"`$\n]|\$[\w{])*" | '[^'\n]*' ) ) )*
          \s+ (?: "https?://(?:[^"`$\s]|\$[\w{])+" | 'https?://[^'\s]+' | https?://(?:[^\s"'`$()|;&<>\\]|\$[\w{]|<[\w-]+>/)+ )
          \s* \| \s* python3?\b"#,
    );
    let split_word = compiled(&SPLIT_WORD, r"\S\\\r?\n\S");
    let text = &document.normalized.text;
    piped
        .find_iter(text)
        .take(MAX_COMMANDS)
        .filter_map(|found| {
            let end = found.end() + json_code_len(&text[found.end()..])?;
            let range = found.start()..end;
            let before = as_written(document, line_start(text, range.start)..range.start);
            let after = as_written(document, end..line_end(text, end));
            (as_written(document, range.clone()) == text[range.clone()]
                && !split_word.is_match(&document.text[document.original_span(range.clone())])
                && output_is_kept(&before, &after))
            .then_some(range)
        })
        .collect()
}

/// Whether a command starts its line and its output is only shown, or saved in a
/// variable, and not passed on to something that could run it.
fn output_is_kept(before: &str, after: &str) -> bool {
    static ASSIGNS: OnceLock<Regex> = OnceLock::new();
    static END: OnceLock<Regex> = OnceLock::new();
    static RUNS: OnceLock<Regex> = OnceLock::new();
    let assigns = compiled(
        &ASSIGNS,
        r#"\A\s*(?:(?:export|local|readonly)\s+)?\w+=("?)\$\(\s*\z"#,
    );
    if let Some(assigned) = assigns.captures(before) {
        return after.trim_end() == format!("){}", &assigned[1]);
    }
    let ends = compiled(&END, r"\A(?:\s*$|\s*;|\s*&&|\s*\|\||\s+\#)");
    let runs = compiled(
        &RUNS,
        r"\b(?:sh|bash|zsh|dash|ksh|eval|exec|source|xargs|perl|ruby|node|python3?)\b",
    );
    starts_line(before) && ends.is_match(after) && !runs.is_match(after)
}

/// The length of the interpreter's arguments, when they are code that only
/// parses standard input as JSON. Anything that could hide a name from these
/// checks is refused: letters that Python reads as plain ones, comments, `case`,
/// and escapes other than for a line break, a tab or a quote.
fn json_code_len(arguments: &str) -> Option<usize> {
    static CODE: OnceLock<Regex> = OnceLock::new();
    static PARSES: OnceLock<Regex> = OnceLock::new();
    static CAN_RUN: OnceLock<Regex> = OnceLock::new();
    static IMPORT: OnceLock<Regex> = OnceLock::new();
    static ATTRIBUTE: OnceLock<Regex> = OnceLock::new();

    let mut limit = arguments.len().min(MAX_INLINE_CODE);
    while !arguments.is_char_boundary(limit) {
        limit -= 1;
    }
    let found = compiled(
        &CODE,
        r#"\A\s+(?:-m\s+json\.tool\b|-c\s+(?:'([^']*)'|"((?:[^"\\]|\\.)*)"))"#,
    )
    .captures(&arguments[..limit])?;
    let len = found[0].len();
    let Some(code) = found.get(1).or(found.get(2)).map(|code| code.as_str()) else {
        return Some(len);
    };

    let is_fixed = code.is_ascii() && (found.get(1).is_some() || !code.contains(['$', '`']));
    let parses = compiled(&PARSES, r"\bjson\.loads?\(\s*sys\.stdin\b").is_match(code);
    let can_run = compiled(
        &CAN_RUN,
        r#"\b(?:exec\w*|eval|compile|open|input|getattr|setattr|delattr|globals|locals|vars|breakpoint|help|from|as|case)\b|\bfile\s*(?:[^\s=]|\z)|__|#|\\(?:[^nt"]|\z)"#,
    )
    .is_match(code);
    let only_known_modules = compiled(&IMPORT, r"\bimport\s+(\w+(?:\s*,\s*\w+)*)")
        .captures_iter(code)
        .flat_map(|import| import.extract::<1>().1[0].split(','))
        .all(|name| matches!(name.trim(), "json" | "sys" | "re"));
    let only_known_attributes = compiled(&ATTRIBUTE, r"\.\s*([A-Za-z_]\w*)")
        .captures_iter(code)
        .all(|attribute| JSON_READER_ATTRIBUTES.contains(&&attribute[1]));
    (is_fixed && parses && !can_run && only_known_modules && only_known_attributes).then_some(len)
}

/// The address a command downloads, as far as it can be told.
fn address_in(command: &str) -> Option<String> {
    static URL: OnceLock<Regex> = OnceLock::new();
    static BARE: OnceLock<Regex> = OnceLock::new();
    let url = compiled(
        &URL,
        r#"(?i)(?:(-x|--proxy|--preproxy|-e|--referer)[\s=]+["']?)?(https?://[^\s"'`<>|;)\\]+)"#,
    );
    let bare = compiled(
        &BARE,
        r#"(?i)\b(?:curl|wget|irm|iwr)\b(?:\s+-\S+)*\s+["']?([a-z0-9-]+(?:\.[a-z0-9-]+)+(?:/[^\s"'`<>|;)\\]*)?)"#,
    );
    url.captures_iter(command)
        .find(|found| found.get(1).is_none())
        .map(|found| found[2].to_string())
        .or_else(|| Some(format!("http://{}", &bare.captures(command)?[1])))
        .map(|address| plain_ascii(&address))
}
