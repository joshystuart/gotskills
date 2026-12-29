//! Commands that download something and run it. Based on rule SG-017 of
//! duc99nd/skillguard@0.1.6 (MIT License), changed so that each command is its
//! own match and keeps its address. See `skillguard/UPSTREAM.md`.
//!
//! Commands that `plain_commands` knows are recognised first and taken out of the
//! text. Whatever still looks like a download being run can't be trusted, so one
//! command can't hide another. Neither can anything found by reading lines as a
//! shell joins them, or a download that is kept first and run later.

use std::ops::Range;
use std::sync::OnceLock;

use regex::Regex;

use super::installers::{host, plain_ascii};
use super::kept_downloads::kept_downloads;
use super::plain_commands::{plain_commands, redefines_a_command, PlainCommand};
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
    let (certain, uncertain): (Vec<PlainCommand>, Vec<PlainCommand>) = plain_commands(document)
        .into_iter()
        .partition(|command| command.is_certain);
    for command in &certain {
        blank(&mut text, &command.range);
    }
    let as_command = |command: PlainCommand| Command {
        span: document.original_span(command.range),
        address: Some(plain_ascii(&command.address)),
        trustable: command.is_certain,
        runs_later: None,
    };
    let mut commands: Vec<Command> = certain.into_iter().map(as_command).collect();
    let split_over_lines = as_shell
        .iter()
        .flat_map(|view| run_at_once(document, &view.text, view));
    for command in run_at_once(document, &text, &document.normalized)
        .into_iter()
        .chain(split_over_lines)
        .chain(uncertain.into_iter().map(as_command))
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
                r"(?mx)(?i:{DOWNLOAD_COMMAND}|webclient) | {FETCH_CALL} | \.fetch\("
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
        if names_its_address(text) && !redefines_a_command(&document.normalized.text) {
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

/// Whether `command` spells out the address it uses. If any of that comes from a
/// variable or an argument, another line decides where it goes.
pub fn names_its_address(command: &str) -> bool {
    static CALL: OnceLock<Regex> = OnceLock::new();
    static ONLY_ARGUMENT: OnceLock<Regex> = OnceLock::new();
    static ELSEWHERE: OnceLock<Regex> = OnceLock::new();
    static FILLED_IN: OnceLock<Regex> = OnceLock::new();
    let call = CALL.get_or_init(|| with_ascii_boundaries(&format!("(?mx){FETCH_CALL}")));
    if let Some(call) = call.find(command) {
        let only_argument = r#"\A\s*["'`]?https?://[^\s"'`${}%\\]+["'`]\s*(?:\)|,\s*\w+\s*\))"#;
        let arguments = command[call.start()..]
            .split_once('(')
            .map_or("", |(_, rest)| rest);
        return compiled(&ONLY_ARGUMENT, only_argument).is_match(arguments);
    }
    let elsewhere = compiled(
        &ELSEWHERE,
        r#"(?x)
          \A \s* \$\w+ \s*=
        | \$\([^\n)]*?\b(?:curl|wget)\b
        | (?:-[a-zA-Z]*o|--output|(?i:-outfile)|>)[\s=]*["']?[^\s"']*
        | (?:^|[^/\w}]) \$\{?(?:HOME|USER|PWD|TMPDIR|TMP|TEMP)\b\}?"#,
    );
    let filled_in = compiled(
        &FILLED_IN,
        r#"[${]|%(?:[^0-9A-Fa-f\s]|[0-9A-Fa-f][^0-9A-Fa-f])|%\w+%|["'`]\s*\+|\+\s*["'`]"#,
    );
    address_in(command).is_some() && !filled_in.is_match(&elsewhere.replace_all(command, " "))
}

pub fn line_end(text: &str, from: usize) -> usize {
    text[from..].find('\n').map_or(text.len(), |at| from + at)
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
      timeout (?:\s+-\S+)* \s+ \d\S* \s+ | busybox \s+
    | (?:sudo|env|doas|exec|command|nohup|time|nice|ionice|setsid|stdbuf|unbuffer) (?:\s+-\S+(?:\s+[\w-]+)?)*? \s+
    | \w+= (?:"[^"\n]*"|'[^'\n]*'|[^\s"']*) \s+ )*"#;

/// Commands that pass on what they are given, or most of it.
pub const FILTERS: &str = r#"(?:
    (?:sudo\s+)? (?:tee|cat|head|tail|tac|rev|sed|awk|grep|tr|cut|sort|uniq|dd|pv|jq|yq|gunzip|zcat|gzip|bunzip2|bzip2|unxz|xz|zstd|base64|xxd|openssl|iconv)\b
    (?: "[^"\n]*" | '[^'\n]*' | [^|;\n] )* \|&?\s* )*"#;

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
      (?:^|[^\w.]) (?: (?:exec|eval|execSync|instance_eval|(?:new\s+)?Function) \s*\( )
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
            | (?-i:\beval\s+ {FETCH_CALL})
            | (?-i:{RUN_CALL} \s* [^\n;]*? (?: {FETCH_CALL} | \.fetch\( | \b(?:popen|check_output|getoutput)\( [^\n;]*? \b(?:curl|wget)\b ))
            | (?-i:["']-c["'] \s*,\s* [^\n;]*? {FETCH_CALL})
            | (?-i:["']{INTERPRETER}["'] \s*\]? \s*,\s* [^\n;]*? \binput\s*=\s* [^\n;]*? {FETCH_CALL})
            | (?-i:{FETCH_CALL} [^\n;]* (?:\n\s*\.[^\n;]*)*? \s* \.then\( [^\n;]*? \b(?:eval|Function)\b)
            "#
        ))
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
