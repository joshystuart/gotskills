//! Commands that download something and run it. Based on rule SG-017 of
//! duc99nd/skillguard@0.1.6 (MIT License), changed so that each command is its
//! own match and keeps its address. See `skillguard/UPSTREAM.md`.
//!
//! Commands that are known to be plain are recognised first and taken out of the
//! text. Whatever still looks like a download being run can't be trusted, so one
//! command can't hide another. Neither can anything found by reading lines as a
//! shell joins them, or a download that is kept first and run later.

use std::ops::Range;
use std::sync::OnceLock;

use regex::Regex;

use super::installers::{can_be_trusted, host, plain_ascii};
use super::kept_downloads::kept_downloads;
use super::skillguard::document::Document;
use super::skillguard::matches::{Match, Matches, Rule};
use super::skillguard::normalize::{normalize_as_shell, NormalizedText};
use super::{compiled, with_ascii_boundaries, Download};
use crate::types::Severity;

const RUNS_DOWNLOAD: Rule = Rule {
    id: "SG-017",
    severity: Severity::Critical,
    title: "Downloads and runs a script",
    explanation: "This runs whatever the address sends, now or later. Got Skills can’t check it.",
};

const TOO_MANY: Rule = Rule {
    id: "GS-006",
    severity: Severity::High,
    title: "Has too many download commands to check",
    explanation: "This file has so many commands that download and run something that they weren’t all checked.",
};

/// More commands than any real file has. A file built to have more would slow
/// the scan down.
pub const MAX_COMMANDS: usize = 200;

/// The most text before a command, on its line, that is checked for things that
/// change what the command does.
const MAX_TEXT_BEFORE: usize = 4 * 1024;

/// A command that downloads something that is run, in bytes of the original text.
pub struct Command {
    /// The command, from the download to the end of its line.
    pub span: Range<usize>,
    pub address: Option<String>,
    pub trustable: bool,
    pub runs_later: Option<RunsLater>,
}

/// Where a download that was kept in a file or a variable is run.
pub struct RunsLater {
    pub line_number: usize,
    /// A hash of every line that runs it.
    pub digest: String,
}

/// Every command that downloads something and runs it.
pub fn check(matches: &mut Matches) {
    let document = matches.document;
    let as_shell = joins_lines(&document.text).then(|| normalize_as_shell(&document.text));
    let shell_text = as_shell.as_ref().unwrap_or(&document.normalized);
    if !mentions_download(&document.normalized.text) && !mentions_download(&shell_text.text) {
        return;
    }

    let mut text = document.normalized.text.clone();
    let mut commands = Vec::new();
    for (range, address) in plain_commands(document) {
        blank(&mut text, &range);
        commands.push(Command {
            span: document.original_span(range),
            address: Some(address),
            trustable: true,
            runs_later: None,
        });
    }
    let split_over_lines = as_shell
        .iter()
        .flat_map(|view| run_at_once(document, &view.text, view));
    for command in run_at_once(document, &text, &document.normalized)
        .into_iter()
        .chain(split_over_lines)
    {
        let is_known = commands.iter().any(|known| {
            known.span.start < command.span.end
                && command.span.start < known.span.end
                && (!known.trustable || known.span.start == command.span.start)
        });
        if !is_known {
            commands.push(command);
        }
    }
    commands.extend(kept_downloads(document, shell_text));
    if commands.is_empty() {
        return;
    }
    if commands.len() >= MAX_COMMANDS {
        matches.push(Match::whole_file(&TOO_MANY));
    }
    for command in commands {
        matches.push(runs_download(document, command));
    }
}

fn joins_lines(text: &str) -> bool {
    text.contains("\\\n") || text.contains("\\\r\n")
}

/// Whether anything in `text` downloads. Most files don't, and this is much
/// quicker to find out than what is done with a download.
fn mentions_download(text: &str) -> bool {
    static PATTERN: OnceLock<Regex> = OnceLock::new();
    PATTERN
        .get_or_init(|| {
            with_ascii_boundaries(&format!(
                "(?mx)(?i:{DOWNLOAD_COMMAND}|webclient) | {FETCH_CALL}"
            ))
        })
        .is_match(text)
}

/// Commands in `text` that aren't known to be plain, so that trusting their
/// address can't clear them. `view` is where `text` comes from.
fn run_at_once(document: &Document, text: &str, view: &NormalizedText) -> Vec<Command> {
    let found: Vec<Range<usize>> = any_command()
        .find_iter(text)
        .take(MAX_COMMANDS)
        .map(|found| found.end() - found.as_str().trim_start().len()..found.end())
        .collect();
    let starts = found.iter().skip(1).map(|next| next.start);
    let ends = starts.chain([text.len()]);
    found
        .iter()
        .zip(ends)
        .map(|(range, next)| {
            let end = next.min(line_end(text, range.end));
            let span = view.original_span(range.start..end);
            Command {
                address: address_in(&document.text[span.clone()]),
                span,
                trustable: false,
                runs_later: None,
            }
        })
        .collect()
}

/// The match for a command. Its fingerprint also covers the command, because a
/// line can hold several, and the whole file if that decides what is downloaded.
fn runs_download(document: &Document, command: Command) -> Match {
    let text = &document.text[command.span.clone()];
    let sender = command
        .address
        .as_deref()
        .and_then(host)
        .unwrap_or_else(|| "the address".to_string());
    let explanation = match &command.runs_later {
        Some(run) => format!(
            "This saves whatever {sender} sends, now or later, and line {} runs it. Got Skills can’t check it.",
            run.line_number
        ),
        None => {
            format!("This runs whatever {sender} sends, now or later. Got Skills can’t check it.")
        }
    };
    let also_covers = [
        if command.trustable { "plain" } else { "" },
        text,
        if names_its_address(text) {
            ""
        } else {
            &document.digest
        },
        command.runs_later.as_ref().map_or("", |run| &run.digest),
    ]
    .join("\n");
    Match {
        explanation,
        also_covers,
        download: Some(Download {
            address: command.address,
            trustable: command.trustable,
        }),
        ..Match::new(&RUNS_DOWNLOAD, command.span)
    }
}

/// Whether `command` spells out the address it uses. If any of it comes from a
/// variable or an argument, another line decides where it goes.
pub fn names_its_address(command: &str) -> bool {
    static SUBSTITUTION: OnceLock<Regex> = OnceLock::new();
    static FILLED_IN: OnceLock<Regex> = OnceLock::new();
    let substitution = compiled(&SUBSTITUTION, r"\$\([^\n)]*?\b(?:curl|wget)\b");
    let filled_in = compiled(&FILLED_IN, r#"[${]|%s|["'`]\s*\+|\+\s*["'`]"#);
    address_in(command).is_some() && !filled_in.is_match(&substitution.replace_all(command, ""))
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

/// Commands that download, and the functions that are used like them.
pub const DOWNLOAD_COMMAND: &str = "(?:curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod|start-bitstransfer|urlretrieve|downloadfile)";

/// Programs that run the code they are given.
pub const INTERPRETER: &str = r"(?:(?:[\w.~$/-]*/)?(?:sh|bash|zsh|dash|ksh|csh|tcsh|fish|python[\d.]*|node(?:js)?|deno|bun|perl|ruby|php|lua|osascript|pwsh|powershell)\b)";

/// `curl` or `wget`, also with its folder or behind `sudo`.
const FETCHER: &str =
    r"(?:(?:(?:sudo|command|env|exec)\s+(?:-\S+\s+)*)*(?:[\w./~-]*/)?(?:curl|wget)\b)";

/// Commands and variables that can come before the one that is run.
pub const WRAPPERS: &str = r#"(?:
      (?:sudo|env|doas|exec|command|nohup|time|nice|setsid) (?:\s+-\S+(?:\s+[\w-]+)?)*? \s+
    | \w+= (?:"[^"\n]*"|'[^'\n]*'|[^\s"']*) \s+ )*"#;

/// Commands that pass on what they are given, or most of it.
pub const FILTERS: &str = r"(?:
    (?:sudo\s+)? (?:tee|cat|head|tail|tac|rev|sed|awk|grep|tr|cut|sort|uniq|dd|pv|jq|yq|gunzip|zcat|gzip|bunzip2|bzip2|unxz|xz|zstd|base64|xxd|openssl|iconv)\b
    [^|;\n]* \|&?\s* )*";

/// The arguments of a command up to a `|`. Text in quotes can hold a `|` too, and
/// the value of an option can go on for some lines, as in `-d '{`.
const ARGUMENTS: &str = r#"(?:
      \s-[\w-]+[\s=]*(?: "(?:[^"\n]*\n){1,30}[^"\n]*" | '(?:[^'\n]*\n){1,30}[^'\n]*' )
    | "[^"\n]*" | '[^'\n]*' | [^|\n] )*"#;

/// A call that fetches an address from inside a program.
pub const FETCH_CALL: &str = r#"(?:
      \burlopen\( | \b(?:requests|httpx|axios|HTTParty)\.(?:get|post|request)\(
    | (?:^|[^\w.]|\b(?:window|globalThis)\.)(?:fetch|axios|got)\( | \bhttps?\.get\(
    | \bURI\.open\( | \bNet::HTTP\.get\w*\(? | \bopen\(\s*["']https?: | \bget\s*\(?\s*["']https?:
    | \bfile_get_contents\(\s*["']https?: )"#;

/// A call that runs text as code, from inside a program. A method such as
/// `pattern.exec(…)` isn't one.
pub const RUN_CALL: &str = r"(?:
      (?:^|[^\w.]) (?: (?:exec|execSync|instance_eval|(?:new\s+)?Function) \s*\( | eval\b )
    | \b(?:os\.(?:system|popen)|vm\.run\w+|(?:window|globalThis|builtins)\.(?:exec|eval)|child_process\.exec\w*) \s*\( )";

/// Upstream's pattern for a download that is run, with more ways to run it.
/// Matches as little as it can, so that two commands on a line are two matches.
fn any_command() -> &'static Regex {
    static PATTERN: OnceLock<Regex> = OnceLock::new();
    PATTERN.get_or_init(|| {
        let web_request = r"(?:iwr|irm|invoke-webrequest|invoke-restmethod|curl|wget|\(new-object\s+(?:system\.)?net\.webclient\)\.downloadstring)";
        with_ascii_boundaries(&format!(
            r#"(?imx)
            \b(?:curl|wget)\b {ARGUMENTS} \|&?\s* {FILTERS} [\\({{\s]*
              (?: {WRAPPERS} {INTERPRETER}
                | xargs\b [^|\n]*? \b(?:sh|bash|zsh|dash|ksh)\s+-c\b
                | (?-i:source|\.) (?: \s+(?:-|/dev/stdin) | \s*(?:$|[;&)`"']) ) )
            | \b(?:curl|wget)\b [^\n]*? >\(\s* {WRAPPERS} {INTERPRETER}
            | \b(?:sh|bash|zsh|dash|ksh|eval)\b [^\n]*? (?:\$\(|`) \s* (?:[^\n()`]*?;\s*)? {FETCHER}
            | \b{INTERPRETER} (?:\s+-[\w-]+)* [\s"'<]+ \$\(\s* {FETCHER}
            | (?: \b(?:{INTERPRETER}|source) (?:\s+-[\w-]+)* | (?:^|[\s;&|(])\. ) \s+ <\(\s* {FETCHER}
            | \b(?:source|\.)\s+/dev/stdin \s*<<<\s* ["']? (?:\$\(|`) \s* {FETCHER}
            | \b(?:fish|eval)\b (?:\s+-[\w-]+)* [\s"']+ \(\s* {FETCHER}
            | (?:\b(?:iex|invoke-expression)\b|\[scriptblock\]::create) [^\n]*? \(\s* {web_request}
            | \b(?:iwr|irm|invoke-webrequest|invoke-restmethod)\b [^|\n]* \|\s* (?:iex|invoke-expression)\b
            | (?-i:{RUN_CALL} \s* [^\n;]*? (?: {FETCH_CALL} | \b(?:popen|check_output|getoutput)\( [^\n;]*? \b(?:curl|wget)\b ))
            | (?-i:["']-c["'] \s*,\s* [^\n;]*? {FETCH_CALL})
            | (?-i:["']{INTERPRETER}["'] \s*\]? \s*,\s* [^\n;]*? \binput\s*=\s* [^\n;]*? {FETCH_CALL})
            | (?-i:{FETCH_CALL} [^\n;]* (?:\n\s*\.[^\n;]*)*? \s* \.then\( [^\n;]*? \b(?:eval|Function)\b)
            "#
        ))
    })
}

/// Commands that do nothing but fetch one address and run it, with the address.
/// Trusting that address would clear the command.
fn plain_commands(document: &Document) -> Vec<(Range<usize>, String)> {
    let text = &document.normalized.text;
    if redefines_a_command(text) {
        return Vec::new();
    }
    plain_command()
        .captures_iter(text)
        .take(MAX_COMMANDS)
        .filter_map(|found| {
            let range = found.get(0)?.range();
            let address = found.iter().skip(1).flatten().next()?.as_str();
            let (start, end) = (line_start(text, range.start), line_end(text, range.end));
            let around = Around {
                before: as_written(document, start..range.start),
                after: as_written(document, range.end..end),
                is_continued: is_continued(&text[end..]),
            };
            (as_written(document, range.clone()) == text[range.clone()]
                && !joins_words(document, range.clone())
                && !is_in_quotes(&text[..start], &text[end..])
                && can_be_trusted(address)
                && stands_alone(document, &around))
            .then(|| (range, address.to_string()))
        })
        .collect()
}

/// What surrounds a command: the rest of its line, and whether the next line
/// goes on with the same expression.
struct Around {
    before: String,
    after: String,
    is_continued: bool,
}

/// Whether the line above ends with a quote and the line below starts with the same
/// one, so that a command in between is only text for another.
fn is_in_quotes(above: &str, below: &str) -> bool {
    let is_quote = |c: &char| matches!(c, '"' | '\'');
    let quote = above.trim_end().chars().next_back().filter(is_quote);
    quote.is_some() && below.trim_start().chars().next() == quote
}

/// Whether the line after `line_end` goes on with an expression, as in a method
/// that is called on the text above it.
fn is_continued(line_end: &str) -> bool {
    let next = line_end.trim_start_matches(['\r', '\n', ' ', '\t']);
    next.starts_with(['.', '+', '[', '(', '{', '?', '&', '|', '%', ','])
}

/// Whether the file gives `curl`, a shell or the like another meaning. Commands
/// that use it aren't what they seem.
fn redefines_a_command(text: &str) -> bool {
    static PATTERN: OnceLock<Regex> = OnceLock::new();
    PATTERN
        .get_or_init(|| {
            let names = "(?:curl|wget|sh|bash|zsh|dash|ksh|source|eval|iex|irm|iwr|invoke-expression|invoke-restmethod|invoke-webrequest)";
            with_ascii_boundaries(&format!(
                r"(?ix) \b{names}\s*\(\s*\)\s*[{{(] | \bfunction\s+(?:global:)?{names}\b
                | (?-i:\bRUN)\s*\(\s*\) | \balias\s [^\n]*? \b{names}= | \b(?:set|new)-alias\s [^\n]*? \b{names}\b | \bhash\s+-p\b"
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
fn stands_alone(document: &Document, around: &Around) -> bool {
    static QUOTE: OnceLock<Regex> = OnceLock::new();
    static CHANGES: OnceLock<Regex> = OnceLock::new();
    static END: OnceLock<Regex> = OnceLock::new();
    let Around { before, after, .. } = around;
    if starts_line(before) {
        return compiled(
            &END,
            r"\A(?:\s*$|\s*[;)|]|\s*&&|\s+&\s|\s+\#|[.,:](?:\s|$))",
        )
        .is_match(after);
    }
    let quote = compiled(&QUOTE, r#"\A(.*?)(\\?["'`])(?:\s|[$>#%]\s)*\z"#);
    let changes = compiled(&CHANGES, r"[;&]|\w=|\b(?:sudo|doas|eval)\b");
    if before.len() > MAX_TEXT_BEFORE || changes.is_match(before) {
        return false;
    }
    let Some(quote) = quote.captures(before) else {
        return false;
    };
    after_closing_quote(&quote[2], after).is_some_and(|rest| match &quote[2] {
        "`" => {
            document.is_instructions() && !around.is_continued && is_inline_code(&quote[1], rest)
        }
        _ => is_only_run(&quote[1], rest, around.is_continued),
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
/// a call or a value of its own. Anything passed along with it, or done to it,
/// could change what it does.
fn is_only_run(before: &str, rest: &str, is_continued: bool) -> bool {
    static SHELL: OnceLock<Regex> = OnceLock::new();
    static CALL: OnceLock<Regex> = OnceLock::new();
    static CALL_END: OnceLock<Regex> = OnceLock::new();
    static KEY: OnceLock<Regex> = OnceLock::new();
    static VALUE_END: OnceLock<Regex> = OnceLock::new();
    let shell = compiled(
        &SHELL,
        r"\b(?:(?:sh|bash|zsh|dash|ksh)\s+-c|(?i:powershell|pwsh)(?i:\s+-executionpolicy\s+\w+)?\s+-(?i:c|command))\s+\z",
    );
    if let Some(shell) = shell.find(before) {
        return starts_line(&before[..shell.start()]);
    }
    if compiled(&CALL, r"\A[\w\s.]*\w\(\s*\z").is_match(before) {
        return compiled(&CALL_END, r"\A\s*\)[\s)\]}]*[;,]?\s*\z").is_match(rest);
    }
    let is_listed = starts_line(before) && !before.trim().is_empty();
    let key = compiled(&KEY, r#"\A[\s{\-]*["']?[\w-]+["']?\s*:\s*\z"#);
    let value_end = compiled(&VALUE_END, r"\A[\s)\]}]*[;,]?\s*\z");
    (is_listed || key.is_match(before))
        && value_end.is_match(rest)
        && !(is_continued && rest.trim().is_empty())
}

/// Whether there is nothing before a command on its line but list marks, a
/// prompt, a label such as `run:` or Docker's `RUN`. A mark needs a space after
/// it: `$curl` is a variable.
fn starts_line(before: &str) -> bool {
    static START: OnceLock<Regex> = OnceLock::new();
    compiled(
        &START,
        r"\A(?:\s|[>|]|(?:[\-*+$#%]|\d+[.)])\s)*(?:[A-Za-z]\w*:\s+|RUN\s+)?\z",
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

/// The address a command downloads, as far as it can be told.
pub fn address_in(command: &str) -> Option<String> {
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
