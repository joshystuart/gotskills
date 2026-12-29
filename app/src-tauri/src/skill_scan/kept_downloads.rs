//! Downloads that are kept in a file or a variable first, and run by another
//! command in the same file. None of them can be trusted, because what is run
//! could be changed in between. Based on rule SG-017 of duc99nd/skillguard@0.1.6
//! (MIT License). See `skillguard/UPSTREAM.md`.
//!
//! Files are compared by name alone, so that `curl -o /tmp/x.sh` and `./x.sh`
//! are the same one. Variables are written `$name` in every language.

use std::collections::{BTreeSet, HashMap, HashSet};
use std::ops::Range;
use std::sync::OnceLock;

use regex::Regex;
use sha2::{Digest, Sha256};

use super::downloads::{
    address_in, line_end, Command, RunsLater, DOWNLOAD_COMMAND, FETCH_CALL, FILTERS, INTERPRETER,
    MAX_COMMANDS, RUN_CALL, WRAPPERS,
};
use super::skillguard::document::Document;
use super::skillguard::normalize::NormalizedText;
use super::{compiled, with_ascii_boundaries};
use crate::mirror::local::{hash_field, hex_digest};

/// One word of a command, without quotes. `$(…)` and `${…}` are part of it.
const WORD: &str = r#"(?:\$\([^()\n]*\)|\$\{[^}\n]*\}|[^\s"'`,;&|()<>\[\]{}])+"#;

/// What can stand between two words, also in a list such as `["bash", "x.sh"]`.
const GAP: &str = r#"(?:[\x20\t"'`,(\[=]|[,(\[]\s)"#;

/// The same between a program and what it runs, where an `=` would make it the
/// name of something else.
const RUN_GAP: &str = r#"(?:[\x20\t"'`,(\[]|[,(\[]\s+)"#;

/// Shells, which run what they are piped whatever their options are, unless one
/// is `-c`.
const SHELL: &str = r"(?:(?:[\w./~$-]*/)?(?:sh|bash|zsh|dash|ksh|csh|tcsh|fish)\b)";

/// A download and the names it is kept under.
struct Kept {
    range: Range<usize>,
    names: Vec<String>,
    /// The first place that could run it. A variable of the same name before the
    /// download is another one.
    runs_from: usize,
}

/// Names that stand for the same thing, such as a file and its copy.
#[derive(Default)]
struct Names {
    ids: HashMap<String, usize>,
    /// For each name, another one that means the same, or itself.
    same_as: Vec<usize>,
}

impl Names {
    fn id(&mut self, name: String) -> usize {
        let next = self.same_as.len();
        let id = *self.ids.entry(name).or_insert(next);
        if id == next {
            self.same_as.push(next);
        }
        self.first(id)
    }

    /// The name that a whole group of names goes by.
    fn first(&mut self, mut id: usize) -> usize {
        while self.same_as[id] != id {
            self.same_as[id] = self.same_as[self.same_as[id]];
            id = self.same_as[id];
        }
        id
    }

    fn join(&mut self, one: String, other: String) {
        let (one, other) = (self.id(one), self.id(other));
        self.same_as[one] = other;
    }
}

/// Where the lines of a text start, to look them up quickly.
struct Lines<'a> {
    text: &'a str,
    starts: Vec<usize>,
}

impl<'a> Lines<'a> {
    fn new(text: &'a str) -> Self {
        let line_breaks = text.match_indices('\n').map(|(at, _)| at + 1);
        Lines {
            text,
            starts: [0].into_iter().chain(line_breaks).collect(),
        }
    }

    fn at(&self, offset: usize) -> usize {
        self.starts.partition_point(|start| *start <= offset) - 1
    }

    fn line(&self, index: usize) -> &'a str {
        let next = self.starts.get(index + 1);
        self.text[self.starts[index]..next.copied().unwrap_or(self.text.len())].trim()
    }
}

/// Downloads that are kept and then run, wherever in the file that is, up to
/// [`MAX_COMMANDS`]. `text` is the document as a shell reads it. In a data file, a
/// download needs an address, because short names turn up there by chance.
pub fn kept_downloads(document: &Document, text: &NormalizedText) -> Vec<Command> {
    let mut names = Names::default();
    let mut kept = saved_in_files(&text.text);
    kept.extend(kept_in_variables(&text.text, &mut names));
    kept.extend(written_at_once(&text.text));
    kept.retain(|kept| !kept.names.is_empty());
    if kept.is_empty() {
        return Vec::new();
    }
    join_copies(&text.text, &mut names);

    let lines = Lines::new(&text.text);
    let mut runs: HashMap<usize, BTreeSet<usize>> = HashMap::new();
    for (name, at) in runs_in(&text.text) {
        runs.entry(names.id(name)).or_default().insert(lines.at(at));
    }
    let mut digests: HashMap<BTreeSet<usize>, String> = HashMap::new();
    let as_command = |kept: Kept| {
        let from = lines.at(kept.runs_from);
        let kept_as: BTreeSet<usize> = kept.names.into_iter().map(|name| names.id(name)).collect();
        let run_by = || kept_as.iter().filter_map(|name| runs.get(name));
        let first = *run_by().filter_map(|run| run.range(from..).next()).min()?;
        let span = text.original_span(kept.range);
        let address = address_in(&document.text[span.clone()]);
        if document.is_data && address.is_none() {
            return None;
        }
        let digest = digests.get(&kept_as).cloned().unwrap_or_else(|| {
            let mut digest = Sha256::new();
            for line in run_by().flatten() {
                hash_field(&mut digest, lines.line(*line).as_bytes());
            }
            hex_digest(digest)
        });
        digests.insert(kept_as, digest.clone());
        Some(Command {
            address,
            span,
            trustable: false,
            runs_later: Some(RunsLater {
                line_number: document.line_number(text.original_offset(lines.starts[first])),
                digest,
            }),
        })
    };
    kept.into_iter()
        .filter_map(as_command)
        .take(MAX_COMMANDS)
        .collect()
}

fn words(text: &str) -> impl Iterator<Item = &str> {
    static PATTERN: OnceLock<Regex> = OnceLock::new();
    compiled(&PATTERN, WORD)
        .find_iter(text)
        .map(|word| word.as_str())
}

/// The file or variable that a word names, without its folder. `$(cat x.sh)`
/// stands for `x.sh`, and any other `$(…)` for nothing. Neither does `$1`, because
/// it is something else in every function.
fn name_of(word: &str) -> Option<String> {
    static OUTPUT_OF: OnceLock<Regex> = OnceLock::new();
    let word = word
        .strip_prefix("$(cat ")
        .or_else(|| word.strip_prefix("$(<"))
        .map_or(word, |file| file.trim_end_matches(')').trim());
    let word = compiled(&OUTPUT_OF, r"\$\([^()\n]*\)").replace_all(word, "");
    let file = word
        .split(['?', '#'])
        .next()?
        .trim_end_matches(['.', ':', '!']);
    let name = file.rsplit(['/', '\\']).next()?;
    let name = name.replace(['{', '}'], "").to_lowercase();
    let is_argument = name
        .strip_prefix('$')
        .is_some_and(|rest| rest.starts_with(|c: char| c.is_ascii_digit()));
    let is_name = !name.starts_with('-')
        && !is_argument
        && !file.starts_with("/dev/")
        && name.contains(char::is_alphanumeric);
    is_name.then_some(name)
}

fn saved_in_files(text: &str) -> Vec<Kept> {
    static DOWNLOAD: OnceLock<Regex> = OnceLock::new();
    let download =
        DOWNLOAD.get_or_init(|| with_ascii_boundaries(&format!(r"(?i)\b{DOWNLOAD_COMMAND}\b")));
    let mut kept = Vec::new();
    let mut from = 0;
    while let Some(found) = download.find_at(text, from) {
        from = found.end();
        if text[from..].starts_with(['/', '-']) {
            continue;
        }
        from = command_end(text, found.start(), from);
        let arguments = &text[found.end()..from];
        kept.push(Kept {
            range: found.start()..from,
            runs_from: 0,
            names: file_names(&found.as_str().to_lowercase(), arguments),
        });
    }
    kept
}

/// Where the command at `start` ends, whose arguments start at `from`. A `;` in quotes, as in
/// a user agent, is part of it, and so are the lines of a longer text in quotes.
/// A quote right after a word is the end of a text that the command is in. A call,
/// or a list such as `["curl", …]`, goes on to its closing bracket.
fn command_end(text: &str, start: usize, from: usize) -> usize {
    const MAX_QUOTED: usize = 4 * 1024;
    let bytes = text.as_bytes();
    let mut at = from;
    let is_quote = |c: char| c == '"' || c == '\'';
    let is_listed = text[..start].ends_with(is_quote) && text[from..].starts_with(is_quote);
    if is_listed || text[from..].starts_with('(') {
        let limit = bytes.len().min(from + MAX_QUOTED);
        let end = bytes[from..limit]
            .iter()
            .position(|byte| matches!(byte, b')' | b']'));
        return end.map_or_else(|| line_end(text, from), |end| from + end);
    }
    while let Some(byte) = bytes.get(at) {
        match byte {
            b'\n' if text[from..at].trim_end_matches('\r').ends_with(" `") => {}
            b'\n' | b';' => return at,
            b'&' | b'|' if bytes.get(at + 1) == Some(byte) => return at,
            b'"' | b'\'' if matches!(bytes[at - 1], b' ' | b'\t' | b'=' | b'(' | b',' | b'[') => {
                let quoted = &bytes[at + 1..bytes.len().min(at + 1 + MAX_QUOTED)];
                at += quoted
                    .iter()
                    .position(|end| end == byte)
                    .map_or(0, |end| end + 1);
            }
            _ => {}
        }
        at += 1;
    }
    text.len()
}

/// The files that a download command writes to. A placeholder in an address, as
/// in `/v4/<ACCOUNT>/run`, isn't a redirect.
fn file_names(command: &str, arguments: &str) -> Vec<String> {
    static OUTPUT: OnceLock<Regex> = OnceLock::new();
    static NAMED_BY_ADDRESS: OnceLock<Regex> = OnceLock::new();
    static NAMED_FILE: OnceLock<Regex> = OnceLock::new();
    let output = OUTPUT.get_or_init(|| {
        with_ascii_boundaries(&format!(
            r#"(?mx)
            [^\s<>] <[\w-]+>
            | (?: {GAP} (?: -(?i:outfile|destination)\b | --output-document | --output | -[a-zA-Z\#]*[oO] ) {GAP}*
                | > \|? [\x20\t"']*
                | \btee\b (?:\s+-[\w-]+)* {GAP}+ )
              ({WORD})"#
        ))
    });
    let is_function =
        matches!(command, "urlretrieve" | "downloadfile") && arguments.starts_with('(');
    let is_named_by_address = match command {
        "curl" => {
            compiled(&NAMED_BY_ADDRESS, r"\s-[a-zA-Z#]*O\b|--remote-name").is_match(arguments)
        }
        "wget" => !compiled(&NAMED_FILE, r"\s-[a-zA-Z]*O|--output-document").is_match(arguments),
        _ => false,
    };
    let other_names = words(arguments)
        .filter(|word| is_function || is_named_by_address && word.contains(['/', '$']));
    output
        .captures_iter(arguments)
        .filter_map(|found| found.get(1))
        .map(|file| file.as_str())
        .chain(other_names)
        .filter_map(name_of)
        .collect()
}

fn variable(name: &str) -> String {
    format!("${}", name.to_lowercase())
}

/// Downloads kept in a variable. Adds each variable that is set from one of those
/// and each file it is written to, as in `f.write(answer.content)`, to `names`.
fn kept_in_variables(text: &str, names: &mut Names) -> Vec<Kept> {
    static KEPT: OnceLock<Regex> = OnceLock::new();
    static ASSIGNED: OnceLock<Regex> = OnceLock::new();
    let pattern = KEPT.get_or_init(|| {
        with_ascii_boundaries(&format!(
            r#"(?mx)
              (\w+) = ["']? (?:\$\(|`) [^\n)]*? \b(?:curl|wget)\b [^\n;]*
            | \$(\w+) \s*=\s* \(* (?i:iwr|irm|invoke-webrequest|invoke-restmethod|new-object\s+(?:system\.)?net\.webclient)\b [^\n;]*
            | (\w+|\{{[^}}\n]*\}}) \s*=\s* [\w.\s(]* {FETCH_CALL} [^\n;]*
            | (\w+) \s*=\s* [^\n;]*? \b(?:popen|check_output|getoutput|execSync)\( [^\n;]*? \b(?:curl|wget)\b [^\n;]*
            | {FETCH_CALL} [^\n]*? \) \s+as\s+ (\w+)"#
        ))
    });
    let kept: Vec<Kept> = pattern
        .captures_iter(text)
        .filter_map(|found| {
            let range = found.get(0)?.range();
            let set = found.iter().skip(1).flatten().next()?;
            Some(Kept {
                runs_from: range.start,
                range,
                names: words(set.as_str()).map(variable).collect(),
            })
        })
        .collect();

    let mut from_download: HashSet<String> =
        kept.iter().flat_map(|kept| kept.names.clone()).collect();
    if !from_download.is_empty() {
        let assigned = compiled(
            &ASSIGNED,
            r"(\w+)\s*(?:=|\bin\b)\s*(?:await\s+)?[(\s]*(\w+)",
        );
        for found in assigned.captures_iter(text) {
            let (name, source) = (variable(&found[1]), variable(&found[2]));
            if from_download.contains(&source) && from_download.insert(name.clone()) {
                names.join(name, source);
            }
        }
        for (file, what) in written_files(text) {
            let from = words(what).map(|word| variable(word.split('.').next().unwrap_or(word)));
            if let Some(source) = from.into_iter().find(|name| from_download.contains(name)) {
                names.join(file, source);
            }
        }
    }
    kept
}

/// Downloads that a program writes to a file in the same line.
fn written_at_once(text: &str) -> Vec<Kept> {
    static FETCH: OnceLock<Regex> = OnceLock::new();
    let fetch = FETCH.get_or_init(|| with_ascii_boundaries(&format!("(?mx){FETCH_CALL}")));
    let at = |what: &str| what.as_ptr() as usize - text.as_ptr() as usize;
    written_files(text)
        .into_iter()
        .filter(|(_, what)| fetch.is_match(what))
        .map(|(file, what)| Kept {
            range: at(what)..at(what) + what.len(),
            runs_from: 0,
            names: vec![file],
        })
        .collect()
}

/// Every file that a program writes, with the text of what it writes to it.
fn written_files(text: &str) -> Vec<(String, &str)> {
    static AT_ONCE: OnceLock<Regex> = OnceLock::new();
    static OPENED: OnceLock<Regex> = OnceLock::new();
    static WRITTEN: OnceLock<Regex> = OnceLock::new();
    let at_once = AT_ONCE.get_or_init(|| {
        with_ascii_boundaries(&format!(
            r#"(?mx)
            (?: \bopen\(\s* ["'] ({WORD}) ["'] [^\n)]* \)\.write
              | \bPath\(\s* ["'] ({WORD}) ["'] \s*\)\.write_\w+ )
              \( ([^\n]*)
            | \b(?:writeFile|writeFileSync|file_put_contents|File\.write|IO\.write)\(\s* ["'`] ({WORD}) ["'`] \s*,\s*([^\n]*)"#
        ))
    });
    let opened = OPENED.get_or_init(|| {
        with_ascii_boundaries(&format!(
            r#"(?mx) \bopen\(\s* (["']?) ({WORD}) ["']? [^\n)]* \) \s+as\s+ (\w+)
            | (\w+) \s*=\s* open\(\s* (["']?) ({WORD})"#
        ))
    });
    let written = compiled(
        &WRITTEN,
        r"\b(\w+)\.write\(([^\n]*)|\bcopyfileobj\(\s*([^\n,]*),\s*(\w+)",
    );

    let mut files = Vec::new();
    for found in at_once.captures_iter(text) {
        let mut groups = found.iter().skip(1).flatten().map(|group| group.as_str());
        if let (Some(file), Some(what)) = (groups.next().and_then(name_of), groups.next()) {
            files.push((file, what));
        }
    }
    let mut by_handle: HashMap<&str, String> = HashMap::new();
    for found in opened.captures_iter(text) {
        let group = |index| found.get(index).map_or("", |group| group.as_str());
        let (quote, word, handle) = match found.get(3) {
            Some(handle) => (group(1), group(2), handle.as_str()),
            None => (group(5), group(6), group(4)),
        };
        let file = match quote {
            "" => Some(variable(word)),
            _ => name_of(word),
        };
        by_handle.extend(file.map(|file| (handle, file)));
    }
    for found in written.captures_iter(text) {
        let group = |index| found.get(index).map(|group| group.as_str());
        let handle = group(1).or(group(4)).unwrap_or_default();
        if let (Some(file), Some(what)) = (by_handle.get(handle), group(2).or(group(3))) {
            files.push((file.clone(), what));
        }
    }
    files
}

/// Join a file with its copies, and with the variables that hold its name.
fn join_copies(text: &str, names: &mut Names) {
    static COPIED: OnceLock<Regex> = OnceLock::new();
    static SET: OnceLock<Regex> = OnceLock::new();
    let copied = compiled(
        &COPIED,
        r"(?mi)\b(?:mv|cp|ln|install|move-item|copy-item)[ \t]([^\n;&|]*)",
    );
    for found in copied.captures_iter(text) {
        let files: Vec<String> = words(found.get(1).map_or("", |files| files.as_str()))
            .filter(|word| !word.starts_with('-') && word.parse::<u32>().is_err())
            .filter_map(name_of)
            .collect();
        if let [from, to] = &files[..] {
            names.join(from.clone(), to.clone());
        }
    }
    let set = SET.get_or_init(|| {
        with_ascii_boundaries(&format!(
            r#"(?mx)(?:^|[\s;&|(]) (\w+)(?:=["']?|\s*=\s*["']) ({WORD})"#
        ))
    });
    for found in set.captures_iter(text) {
        let is_file = found[2].contains(['.', '/', '$']);
        if let Some(file) = name_of(&found[2]).filter(|_| is_file) {
            names.join(variable(&found[1]), file);
        }
    }
}

/// The name of everything that `text` runs, with where it does.
fn runs_in(text: &str) -> Vec<(String, usize)> {
    static BY_PROGRAM: OnceLock<Regex> = OnceLock::new();
    static BY_REQUEST: OnceLock<Regex> = OnceLock::new();
    static BY_CALL: OnceLock<Regex> = OnceLock::new();
    static BY_CODE: OnceLock<Regex> = OnceLock::new();
    static PIPED: OnceLock<Regex> = OnceLock::new();
    let by_program = BY_PROGRAM.get_or_init(|| {
        with_ascii_boundaries(&format!(
            r#"(?imx)
            (?:
              (?: ^ | [;&|(`"'{{] | \b(?:then|do|else)\s ) [\x20\t]* \. [\x20\t]+
              | (?: ^ | [\s;&|(`"'\[=$>@] )
                (?:
                  (?: {INTERPRETER} | eval | sudo | doas | nohup | setsid | execfile | java | -file | start-process | iex | invoke-expression
                    | (?:subprocess|sp|asyncio|shelljs|shell)\.(?:run|call) | (?:\w+\.)* (?:check_call|check_output|popen|system|spawn|spawnsync|execsync|execfilesync)
                    | (?:child_process\.|cp\.)?exec )
                  (?:{RUN_GAP}+ (?:-[oOWX]\s+\w+ | -[\w-]+(?:=\S+)?))*
                  (?:\s*(?:/dev/stdin\s*)?<{{1,3}}\s*{RUN_GAP}* | {RUN_GAP}+)
                )+
              | (?: ^[\x20\t>$%\#]* | [;&|(`"'{{]\s* | \b(?:then|do|else)\s+ )
                (?:source|time|command|env|nice) (?:\s+-\S+)* \s+ (?:/dev/stdin\s*<<<\s*)?
              | \b(?:\w+\.)+(?:run|call)\(\s* \[? \s* ["'`]
            )
            {RUN_GAP}* ({WORD})"#
        ))
    });
    let by_request = BY_REQUEST.get_or_init(|| {
        with_ascii_boundaries(&format!(
            r#"(?imx)\b(?:run|execute|call)\s+ (?:the\s+(?:\w+\s+)?)? {GAP}* ({WORD})"#
        ))
    });
    let by_call = BY_CALL.get_or_init(|| {
        with_ascii_boundaries(
            r"(?x) \b(?: (?:subprocess|sp|asyncio|shelljs|shell)\.(?:run|call|exec) | check_call | check_output | popen | system | spawn | spawnSync | execSync ) \(\s* (\w+) \s*[,)]",
        )
    });
    let by_code = BY_CODE.get_or_init(|| {
        with_ascii_boundaries(&format!(
            r"(?mx){RUN_CALL} (?:compile\s*\(|await\s|[\s(])* \$?(\w+)"
        ))
    });
    let piped = PIPED.get_or_init(|| {
        with_ascii_boundaries(&format!(
            r#"(?imx)
            \b(?:cat|type|echo|printf|gc|get-content)\b ([^|;\n]*) \|\s*
            {FILTERS} [\\({{\s]* {WRAPPERS}
            (?: {SHELL} (?:\s+-[abd-z]+)* | {INTERPRETER} )
            \s* (?: $ | \d?> | [;&|)`"'\#] | -s\b | -(?:\s|$) | /dev/stdin )"#
        ))
    });

    let mut runs = Vec::new();
    let mut add = |word: &str, at: usize| runs.extend(name_of(word).map(|name| (name, at)));
    for found in by_program
        .captures_iter(text)
        .filter_map(|found| found.get(1))
    {
        add(found.as_str(), found.start());
        if text[..found.start()].trim_end().ends_with([',', '(']) {
            add(&variable(found.as_str()), found.start());
        }
    }
    for found in by_call.captures_iter(text).filter_map(|found| found.get(1)) {
        add(&variable(found.as_str()), found.start());
    }
    for found in by_request
        .captures_iter(text)
        .filter_map(|found| found.get(1))
    {
        if found
            .as_str()
            .trim_end_matches('.')
            .contains(['.', '/', '$'])
        {
            add(found.as_str(), found.start());
        }
    }
    for found in by_code.captures_iter(text).filter_map(|found| found.get(1)) {
        add(&variable(found.as_str()), found.start());
    }
    for found in piped.captures_iter(text).filter_map(|found| found.get(1)) {
        words(found.as_str()).for_each(|word| add(word, found.start()));
    }
    for (word, at) in run_directly(text) {
        add(word, at);
    }
    runs
}

/// Files that are run as commands of their own, such as `./x.sh`. A name with no
/// folder counts only if the file was made executable, because it could be any
/// other word.
fn run_directly(text: &str) -> Vec<(&str, usize)> {
    static COMMAND: OnceLock<Regex> = OnceLock::new();
    static MADE_EXECUTABLE: OnceLock<Regex> = OnceLock::new();
    let command = COMMAND.get_or_init(|| {
        with_ascii_boundaries(&format!(
            r#"(?mx)(?: ^[\x20\t>$%]* | [;&|]\s* ) (?:(?:then|do|else)\s+)? ["']? ({WORD})"#
        ))
    });
    let executable: HashSet<String> =
        compiled(&MADE_EXECUTABLE, r"\b(?:chmod\s+\S+|install\b)([^\n;&|]*)")
            .captures_iter(text)
            .flat_map(|found| {
                let files = found.get(1).expect("group 1 always matches").as_str();
                words(files).filter_map(name_of).collect::<Vec<_>>()
            })
            .collect();
    command
        .captures_iter(text)
        .filter_map(|found| found.get(1))
        .map(|word| (word.as_str(), word.start()))
        .filter(|(word, _)| {
            word.contains(['/', '\\'])
                || word.starts_with('$')
                || name_of(word).is_some_and(|name| executable.contains(&name))
        })
        .collect()
}
