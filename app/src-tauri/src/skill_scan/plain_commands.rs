//! Decides which download commands could be cleared by trusting their address:
//! the ones that do nothing but fetch it and run it. Anything that isn't sure to
//! be one is left for `downloads`, which reports it as critical.
//!
//! The same words can mean something else inside a string, a folded YAML value or
//! a here-document. So a command also has to be somewhere that nothing changes
//! it, which depends on what kind of text it is in.

use std::ops::Range;
use std::sync::OnceLock;

use regex::Regex;

use super::downloads::{line_end, MAX_COMMANDS};
use super::installers::can_be_trusted;
use super::skillguard::document::Document;
use super::skillguard::normalize::normalize_as_shell;
use super::{compiled, with_ascii_boundaries};

/// The most text before a command, on its line, that is checked for things that
/// change what the command does.
const MAX_TEXT_BEFORE: usize = 4 * 1024;

const CURL: &str = "curl";
const WGET: &str = "wget";
const SHELL: &str = "(?:sh|bash|zsh|dash|ksh)";
const EVAL: &str = "eval";
const SOURCE: &str = "source";
const WEB_REQUEST: &str = "(?i:irm|invoke-restmethod|iwr|invoke-webrequest)";
const RUN_TEXT: &str = "(?i:iex|invoke-expression)";
const POWERSHELL: &str = "(?i:powershell|pwsh)";
const DOCKER_RUN: &str = "(?-i:RUN)";

/// Every command that a trusted one can be made of. Nothing is trusted in a file
/// that gives one of them another meaning, so a command that is added to a form
/// below has to be in here.
const COMMANDS: [&str; 9] = [
    CURL,
    WGET,
    SHELL,
    EVAL,
    SOURCE,
    WEB_REQUEST,
    RUN_TEXT,
    POWERSHELL,
    DOCKER_RUN,
];

/// The folder that a shell can be written with.
const SHELL_FOLDER: &str = "(?:/usr/bin/|/bin/)";

/// A command that looks like it only fetches one address and runs it.
pub struct PlainCommand {
    pub range: Range<usize>,
    pub address: String,
    /// Whether it is certain to do only that, so that trusting the address would
    /// clear it.
    pub is_certain: bool,
}

/// Every command that only fetches one address and runs it, as far as its own
/// words tell.
pub fn plain_commands(document: &Document) -> Vec<PlainCommand> {
    let text = &document.normalized.text;
    let mut found = plain_command().captures_iter(text).peekable();
    if found.peek().is_none() {
        return Vec::new();
    }
    let is_redefined =
        redefines_a_command(text) || redefines_a_command(&normalize_as_shell(&document.text).text);
    let passages = passages(document);
    let mut nesting = Nesting::new(text, 0, Setting::Program);
    found
        .take(MAX_COMMANDS)
        .filter_map(|found| {
            let range = found.get(0)?.range();
            let address = found.iter().skip(1).flatten().next()?.as_str();
            let (start, end) = (line_start(text, range.start), line_end(text, range.end));
            let passage = passages.iter().rfind(|passage| passage.start <= start)?;
            let place = Place {
                setting: passage.setting,
                text,
                line: start..end,
                before: as_written(document, start..range.start),
                after: as_written(document, range.end..end),
            };
            let is_certain = !is_redefined
                && as_written(document, range.clone()) == text[range.clone()]
                && !joins_words(document, range.clone())
                && can_be_trusted(address)
                && stands_alone(&place, passage.start, &mut nesting);
            Some(PlainCommand {
                address: address.to_string(),
                range,
                is_certain,
            })
        })
        .collect()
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

/// Whether the file gives any of [`COMMANDS`] another meaning. Commands that use
/// it aren't what they seem.
pub fn redefines_a_command(text: &str) -> bool {
    static PATTERN: OnceLock<Regex> = OnceLock::new();
    PATTERN
        .get_or_init(|| {
            let names = format!("(?:{})", COMMANDS.join("|"));
            with_ascii_boundaries(&format!(
                r#"(?ix)
                  \b{names}\s*\(\s*\)
                | \bfunction\s+(?:\w+:|{SHELL_FOLDER})?{names}\b | \b(?:function|alias):{names}\b
                | \balias\s [^\n]*? \b{names}\s*["'=] | \b(?:sal|nal|set-alias|new-alias)\s [^\n]*? \b{names}\b
                | \bhash\s+-p\b | \bfunctions\[ | \.(?:curlrc|wgetrc)\b | \bCURL_HOME\b"#
            ))
        })
        .is_match(text)
}

/// Whether a `\` at a line end, with no space around it, joins two words of the
/// command's line. A shell reads them as one, so its address or its options
/// aren't what they seem.
fn joins_words(document: &Document, range: Range<usize>) -> bool {
    static JOINED: OnceLock<Regex> = OnceLock::new();
    let line = document.whole_lines(&document.original_span(range));
    compiled(&JOINED, r"\S\\\r?\n[^\s|]").is_match(&document.text[line])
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
            r"(?:{CURL}(?:\s+{curl_option})*\s+{address}(?:\s+{curl_option})*|{WGET}(?:\s+{wget_option})*\s+{address}(?:\s+{wget_option})*)"
        );
        let forms = [
            format!(r"{fetch}\s*\\?\|\s*{SHELL_FOLDER}?{SHELL}\b(?:\s+-s?)?"),
            format!(r#"{SHELL}\s+-c\s+"\$\({fetch}\s*\)""#),
            format!(r#"{EVAL}\s+"\$\({fetch}\s*\)""#),
            format!(r"(?:{SHELL}|{SOURCE})\s+<\({fetch}\s*\)"),
            format!(r"{WEB_REQUEST}\s+{address}\s*\|\s*{RUN_TEXT}\b"),
            format!(r"{RUN_TEXT}\s+\(\s*{WEB_REQUEST}\s+{address}\s*\)"),
        ];
        Regex::new(&format!(r"\b(?:{})", forms.join("|"))).expect("valid pattern")
    })
}

/// What kind of text a command is in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Setting {
    /// Commands on their own lines, and nothing that isn't one.
    Script,
    /// Commands as people show them, perhaps with a prompt or their output.
    Shown,
    Prose,
    Yaml,
    /// Values, such as JSON.
    Data,
    /// Any other language, where a command can only be in a string.
    Program,
}

/// A part of a document that is all of one kind, from here to the next one.
struct Passage {
    start: usize,
    setting: Setting,
}

/// A file is one passage, except that a document has others in its code blocks.
fn passages(document: &Document) -> Vec<Passage> {
    let extension = document.extension();
    let is_prose = document.is_instructions()
        || matches!(
            extension.as_str(),
            "markdown" | "rst" | "adoc" | "asciidoc" | "org"
        );
    if is_prose {
        return prose_passages(&document.normalized.text);
    }
    let setting = match document.normalized.text.lines().next() {
        Some(line) if line.starts_with("#!") => match line.contains("sh") {
            true => Setting::Script,
            false => Setting::Program,
        },
        _ if document.is_data => Setting::Script,
        _ => match extension.as_str() {
            "" | "sh" | "bash" | "zsh" | "ksh" | "fish" | "command" | "ps1" | "psm1" | "bat"
            | "cmd" | "mk" | "dockerfile" => Setting::Script,
            "yaml" | "yml" => Setting::Yaml,
            "json" | "jsonc" | "toml" | "ini" | "cfg" | "conf" => Setting::Data,
            _ => Setting::Program,
        },
    };
    vec![Passage { start: 0, setting }]
}

fn prose_passages(text: &str) -> Vec<Passage> {
    static FENCE: OnceLock<Regex> = OnceLock::new();
    let fence = compiled(
        &FENCE,
        r"(?m)^[ \t>]*(?:[-*+][ \t]+)?(```+|~~~+)[ \t]*([\w+.-]*)[^\n]*(?:\n|\z)",
    );
    let mut passages = vec![Passage {
        start: 0,
        setting: Setting::Prose,
    }];
    let mut open: Option<&str> = None;
    for found in fence.captures_iter(text) {
        let marks = found.get(1).map_or("", |marks| marks.as_str());
        let language = found.get(2).map_or("", |language| language.as_str());
        let setting = match open {
            Some(opened) if marks.starts_with(opened) && language.is_empty() => {
                open = None;
                Setting::Prose
            }
            Some(_) => continue,
            None => {
                open = Some(marks);
                setting_of(language)
            }
        };
        passages.push(Passage {
            start: found.get(0).map_or(0, |fence| fence.end()),
            setting,
        });
    }
    passages
}

/// What a code block in this language holds.
fn setting_of(language: &str) -> Setting {
    match language.to_ascii_lowercase().as_str() {
        "sh" | "bash" | "zsh" | "shell" | "ksh" | "fish" | "powershell" | "ps1" | "pwsh"
        | "dockerfile" | "docker" | "make" | "makefile" | "bat" | "cmd" | "batch" => {
            Setting::Script
        }
        "" | "console" | "terminal" | "shell-session" | "shellsession" | "sh-session" | "text"
        | "txt" | "plain" | "plaintext" => Setting::Shown,
        "yaml" | "yml" => Setting::Yaml,
        "json" | "jsonc" | "json5" | "toml" | "ini" => Setting::Data,
        _ => Setting::Program,
    }
}

/// Where a command is.
struct Place<'a> {
    setting: Setting,
    text: &'a str,
    line: Range<usize>,
    /// The line up to the command, and from it on.
    before: String,
    after: String,
}

impl Place<'_> {
    /// The next line, without its indentation.
    fn next_line(&self) -> &str {
        let below = &self.text[self.line.end..];
        below.lines().nth(1).unwrap_or("").trim_start()
    }

    /// The next line that isn't blank.
    fn next_text(&self) -> &str {
        self.text[self.line.end..].trim_start()
    }
}

/// Whether a plain command is a whole command that nothing around it can change.
/// Otherwise its words could be arguments to another command, as in
/// `curl <unknown> "" curl <trusted> | sh`, or text that is edited before it runs.
///
/// It has to start the line, or be the whole of a quoted text with no command
/// that ends before it.
fn stands_alone(place: &Place, passage: usize, nesting: &mut Nesting) -> bool {
    static QUOTE: OnceLock<Regex> = OnceLock::new();
    static CHANGES: OnceLock<Regex> = OnceLock::new();
    static END: OnceLock<Regex> = OnceLock::new();
    let (before, after) = (place.before.as_str(), place.after.as_str());
    if starts_line(before) {
        let ends = compiled(
            &END,
            r"\A(?:\s*$|\s*[;)|]|\s*&&|\s+&\s|\s+\#|[.,:](?:\s|$))",
        );
        return ends.is_match(after) && is_command_line(place, passage, nesting);
    }
    let quote = compiled(&QUOTE, r#"\A(.*?)(\\?["'`])(?:\s|[$>#%]\s)*\z"#);
    let changes = compiled(&CHANGES, r"[;&]|\w=|\b(?:sudo|doas|eval)\b");
    if before.len() > MAX_TEXT_BEFORE || changes.is_match(before) {
        return false;
    }
    let Some(quote) = quote.captures(before) else {
        return false;
    };
    let Some(rest) = after_closing_quote(&quote[2], after) else {
        return false;
    };
    if &quote[2] == "`" {
        return place.setting == Setting::Prose && is_inline_code(&quote[1], rest, place);
    }
    match shell_for(&quote[1]) {
        Some(shell) => starts_line(shell) && is_command_line(place, passage, nesting),
        None => is_only_run(&quote[1], rest, place),
    }
}

/// Whether the line that a command starts is run as it is, and isn't part of a
/// longer text.
fn is_command_line(place: &Place, passage: usize, nesting: &mut Nesting) -> bool {
    let above = place.text[passage..place.line.start].trim_end_matches(['\r', '\n']);
    let last = above.rsplit('\n').next().unwrap_or("").trim_end();
    let is_continued = last.ends_with('^') || last.ends_with(" `");
    let from = match place.setting {
        Setting::Data | Setting::Program => return false,
        Setting::Yaml => match yaml_command_start(place, passage) {
            Some(from) => from,
            None => return false,
        },
        Setting::Script | Setting::Shown | Setting::Prose => passage,
    };
    !is_continued && nesting.is_top_level(place, from)
}

/// Where the commands start that a line of YAML belongs to. A text that goes on
/// over several lines is joined to one command, unless it is under a `|`.
fn yaml_command_start(place: &Place, passage: usize) -> Option<usize> {
    static LITERAL: OnceLock<Regex> = OnceLock::new();
    let indent = |line: &str| line.len() - line.trim_start().len();
    let line = &place.text[place.line.clone()];
    let key = line.trim_start_matches([' ', '-']);
    if place.before.trim().is_empty() {
        let mut end = place.line.start;
        while end > passage {
            let start = line_start(place.text, end - 1);
            let above = &place.text[start..end - 1];
            if !above.trim().is_empty() && indent(above) < indent(line) {
                let literal = compiled(&LITERAL, r":\s*\|[-+\d]*\s*(?:#.*)?\z");
                return literal.is_match(above).then_some(end);
            }
            end = start;
        }
        return None;
    }
    let below = place.text[place.line.end..]
        .lines()
        .find(|line| !line.trim().is_empty());
    let is_continued = below.is_some_and(|below| indent(below) > line.len() - key.len());
    (!is_continued).then_some(place.line.start)
}

/// Follows quotes and here-documents down a text, to tell the lines that are
/// commands from the ones that are inside another command's text.
struct Nesting<'a> {
    text: &'a str,
    from: usize,
    at: usize,
    setting: Setting,
    open: Open<'a>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Open<'a> {
    Nothing,
    /// Up to this character, with whether a `\` escapes it.
    Quote(char, bool),
    /// Up to a line that is only this word. Without one, nothing below it is
    /// known to be outside it.
    HereDocument(Option<&'a str>),
}

impl<'a> Nesting<'a> {
    fn new(text: &'a str, from: usize, setting: Setting) -> Self {
        Nesting {
            text,
            from,
            at: from,
            setting,
            open: Open::Nothing,
        }
    }

    /// Whether nothing that starts after `from` is still open at the start of a
    /// line. Lines have to be asked about in order.
    fn is_top_level(&mut self, place: &Place, from: usize) -> bool {
        if self.from != from || self.setting != place.setting {
            *self = Nesting::new(self.text, from, place.setting);
        }
        while self.at < place.line.start {
            let end = line_end(self.text, self.at);
            self.read_line(&self.text[self.at..end]);
            self.at = end + 1;
        }
        self.open == Open::Nothing
    }

    /// A line can start several here-documents. Only one with a plain closing
    /// word, on its own, is followed to its end.
    fn read_line(&mut self, line: &'a str) {
        if let Open::HereDocument(word) = self.open {
            if word == Some(line.trim()) {
                self.open = Open::Nothing;
            }
            return;
        }
        if line.trim().is_empty() && self.open == Open::Quote('`', false) {
            self.open = Open::Nothing;
        }
        let mut document = None;
        let mut last = ' ';
        let mut chars = line.char_indices();
        while let Some((at, c)) = chars.next() {
            let starts_word = last.is_whitespace() || "=([{,:;|&".contains(last);
            match self.open {
                Open::Quote(end, _) if c == end => self.open = Open::Nothing,
                Open::Quote(_, true) | Open::Nothing if c == '\\' => {
                    chars.next();
                }
                Open::Quote(..) | Open::HereDocument(_) => {}
                Open::Nothing => match c {
                    '#' if starts_word => break,
                    '"' if starts_word || self.setting == Setting::Script => {
                        self.open = Open::Quote(c, true);
                    }
                    '\'' if starts_word || self.setting == Setting::Script => {
                        self.open = Open::Quote(c, last == '$');
                    }
                    '`' if self.setting == Setting::Prose => self.open = Open::Quote(c, false),
                    '<' if last != '<' && starts_here_document(&line[at..]) => {
                        let word = closing_word(&line[at..]).filter(|_| document.is_none());
                        document = Some(Open::HereDocument(word));
                    }
                    _ => {}
                },
            }
            last = c;
        }
        if let (Open::Nothing, Some(document)) = (self.open, document) {
            self.open = document;
        }
    }
}

/// Whether text that starts with `<` starts a here-document. `<<<` passes on a
/// single string.
fn starts_here_document(text: &str) -> bool {
    text.starts_with("<<") && !text.starts_with("<<<")
}

/// The word that ends a here-document, if it is a plain name. In any other, such
/// as `E-F` or `'E F'`, a part of it could be taken for the whole word.
fn closing_word(text: &str) -> Option<&str> {
    static WORD: OnceLock<Regex> = OnceLock::new();
    let name = r"([A-Za-z_]\w*)";
    let pattern = format!(r#"\A<<-?\s*(?:'{name}'|"{name}"|\\?{name})(?:[\s;&|<>()]|\z)"#);
    let word = compiled(&WORD, &pattern).captures(text)?;
    word.iter()
        .skip(1)
        .flatten()
        .next()
        .map(|word| word.as_str())
}

/// Whether text in backticks is inline code in prose. In a program it is a
/// string, which can be joined to others or passed on with options, and in a
/// shell an earlier command on the line can change what it runs.
fn is_inline_code(before: &str, rest: &str, place: &Place) -> bool {
    static INLINE_CODE: OnceLock<Regex> = OnceLock::new();
    static PROSE: OnceLock<Regex> = OnceLock::new();
    static PROGRAM: OnceLock<Regex> = OnceLock::new();
    static CONTINUES: OnceLock<Regex> = OnceLock::new();
    static NEXT_CONTINUES: OnceLock<Regex> = OnceLock::new();
    let words = compiled(&INLINE_CODE, r"`[^`]*`").replace_all(before, "");
    let prose = compiled(&PROSE, r"\A[\w\s.,:?!'‘’“”*#>/()|\-–—]*\z");
    let program = compiled(&PROGRAM, r"\|\||\?[.?]|\.\w+\s*\(|\)\s*\(|(?:\)|\w\()\s*\z");
    let continues = compiled(
        &CONTINUES,
        r#"\A\.\w|\A\s*\[\s*["'`]|[+{]|&&|\.\w+\s*\(|\)\s*\(|\beval\b"#,
    );
    let next_continues = compiled(&NEXT_CONTINUES, r"\A(?:\.\w|\+\s|,|\{)");
    prose.is_match(&words)
        && !program.is_match(&words)
        && !continues.is_match(rest)
        && !next_continues.is_match(place.next_line())
}

/// What comes before a plain shell that runs quoted text, as in `bash -c "`.
fn shell_for(before: &str) -> Option<&str> {
    static PATTERN: OnceLock<Regex> = OnceLock::new();
    let pattern = format!(
        r"\b(?:{SHELL}\s+-c|{POWERSHELL}(?i:\s+-executionpolicy\s+\w+)?\s+-(?i:c|command))\s+\z"
    );
    let shell = compiled(&PATTERN, &pattern).find(before)?;
    Some(&before[..shell.start()])
}

/// Whether other quoted text is the only argument of a call that runs it, or a
/// value of its own. Anything passed along with it, or done to it, could change
/// what it does.
fn is_only_run(before: &str, rest: &str, place: &Place) -> bool {
    static CALL: OnceLock<Regex> = OnceLock::new();
    static CALL_END: OnceLock<Regex> = OnceLock::new();
    static KEY: OnceLock<Regex> = OnceLock::new();
    static VALUE_END: OnceLock<Regex> = OnceLock::new();
    let next = place.next_text();
    let goes_on = next.starts_with(['.', '+', '[', '(', '?', '&', '|', '%', ',']);
    let call = compiled(
        &CALL,
        r"\A\s*(?:(?:await|return)\s+)?(?:\w+\.)*(?:exec|execSync|execa|run|run_command|command|system|popen|spawn|call|check_call|check_output|shell|sh|bash)\(\s*\z",
    );
    if call.is_match(before) {
        let ends = compiled(&CALL_END, r"\A\s*\)\s*;?\s*\z").is_match(rest);
        return ends && !goes_on && !next.starts_with(')');
    }
    let is_listed = starts_line(before) && !before.trim().is_empty();
    let key = compiled(&KEY, r#"\A[\s{\-]*["']?[\w-]+["']?\s*:\s*\z"#);
    let value_end = compiled(&VALUE_END, r"\A[\s)\]}]*[;,]?\s*\z");
    let is_ended = !rest.trim().is_empty() || !(goes_on || next.starts_with(['"', '\'', '`']));
    (is_listed || key.is_match(before)) && value_end.is_match(rest) && is_ended
}

/// Whether there is nothing before a command on its line but list marks, a
/// prompt, a label such as `run:` or Docker's `RUN`. A mark needs a space after
/// it: `$curl` is a variable.
fn starts_line(before: &str) -> bool {
    static START: OnceLock<Regex> = OnceLock::new();
    let pattern =
        format!(r"\A(?:\s|[>|]|(?:[\-*+$#%]|\d+[.)])\s)*(?:[A-Za-z]\w*:\s+|{DOCKER_RUN}\s+)?\z");
    compiled(&START, &pattern).is_match(before)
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
