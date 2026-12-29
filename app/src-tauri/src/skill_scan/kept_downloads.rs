//! Downloads that are kept in a file or a variable first, and run by another
//! command in the same file. None of them can be trusted, because what is run
//! could be changed in between.
//!
//! Files are compared by name alone, so that `curl -o /tmp/x.sh` and `./x.sh`
//! are the same one. Variables are written `$name` in every language.

use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::sync::OnceLock;

use regex::Regex;

use super::downloads::{
    address_in, line_end, line_start, Command, RunsLater, DOWNLOAD_COMMAND, FETCH_CALL, FILTERS,
    INTERPRETER, MAX_COMMANDS, RUN_CALL, WRAPPERS,
};
use super::skillguard::document::Document;
use super::skillguard::normalize::NormalizedText;
use super::{compiled, with_ascii_boundaries};

/// One word of a command, without quotes. `$(…)` and `${…}` are part of it.
const WORD: &str = r#"(?:\$\([^()\n]*\)|\$\{[^}\n]*\}|[^\s"'`,;&|()<>\[\]{}])+"#;

/// What can stand between two words, also in a list such as `["bash", "x.sh"]`.
const GAP: &str = r#"[\x20\t"'`,(\[=]"#;

/// A download and the names it is kept under.
struct Kept {
    range: Range<usize>,
    names: Vec<String>,
    /// The first place that could run it. A variable of the same name before the
    /// download is another one.
    runs_from: usize,
}

/// Downloads that are kept and then run, wherever in the file that is, up to
/// [`MAX_COMMANDS`]. `text` is the document as a shell reads it. In a data file, a
/// download needs an address, because short names turn up there by chance.
pub fn kept_downloads(document: &Document, text: &NormalizedText) -> Vec<Command> {
    let (in_variables, copies) = kept_in_variables(&text.text);
    let mut kept = saved_in_files(&text.text);
    kept.extend(in_variables);
    kept.retain(|kept| !kept.names.is_empty());
    if kept.is_empty() {
        return Vec::new();
    }
    let mut runs = runs(&text.text);
    for (copy, original) in copies {
        let run_at = runs.get(&copy).cloned().unwrap_or_default();
        runs.entry(original).or_default().extend(run_at);
    }
    let as_command = |kept: Kept| {
        let run_at = kept.names.iter().filter_map(|name| runs.get(name));
        let run_at = run_at.flatten().filter(|at| **at >= kept.runs_from);
        let lines = lines_around(&text.text, run_at.copied().collect());
        let first = lines.first()?.start;
        let span = text.original_span(kept.range);
        let address = address_in(&document.text[span.clone()]);
        if document.is_data && address.is_none() {
            return None;
        }
        let lines: Vec<&str> = lines
            .into_iter()
            .map(|line| text.text[line].trim())
            .collect();
        Some(Command {
            address,
            span,
            trustable: false,
            runs_later: Some(RunsLater {
                line_number: document.line_number(text.original_offset(first)),
                lines: lines.join("\n"),
            }),
        })
    };
    kept.into_iter()
        .filter_map(as_command)
        .take(MAX_COMMANDS)
        .collect()
}

/// Each line that holds one of these offsets, once.
fn lines_around(text: &str, mut offsets: Vec<usize>) -> Vec<Range<usize>> {
    offsets.sort_unstable();
    let mut lines: Vec<Range<usize>> = Vec::new();
    for at in offsets {
        if lines.last().is_none_or(|line| line.end < at) {
            lines.push(line_start(text, at)..line_end(text, at));
        }
    }
    lines
}

fn words(text: &str) -> impl Iterator<Item = &str> {
    static PATTERN: OnceLock<Regex> = OnceLock::new();
    compiled(&PATTERN, WORD)
        .find_iter(text)
        .map(|word| word.as_str())
}

/// The file or variable that a word names, without its folder. `$(cat x.sh)`
/// stands for `x.sh`. `$1` has no name, because it is something else in every
/// function.
fn name_of(word: &str) -> Option<String> {
    let word = word
        .strip_prefix("$(cat ")
        .or_else(|| word.strip_prefix("$(<"))
        .map_or(word, |file| file.trim_end_matches(')').trim());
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
        && !name.contains('(')
        && !file.starts_with("/dev/")
        && name.contains(char::is_alphanumeric);
    is_name.then_some(name)
}

fn saved_in_files(text: &str) -> Vec<Kept> {
    static DOWNLOAD: OnceLock<Regex> = OnceLock::new();
    DOWNLOAD
        .get_or_init(|| {
            with_ascii_boundaries(&format!(
                r"(?imx)\b({DOWNLOAD_COMMAND})\b ([^\n;]*?) (?:&&|\|\||[;\n]|\z)"
            ))
        })
        .captures_iter(text)
        .map(|found| {
            let arguments = found.get(2).expect("group 2 always matches");
            Kept {
                range: found.get(1).expect("group 1 always matches").start()..arguments.end(),
                runs_from: 0,
                names: file_names(&found[1].to_lowercase(), arguments.as_str()),
            }
        })
        .collect()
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
    let other_names =
        words(arguments).filter(|word| is_function || is_named_by_address && word.contains('/'));
    output
        .captures_iter(arguments)
        .filter_map(|found| found.get(1))
        .map(|file| file.as_str())
        .chain(other_names)
        .filter_map(name_of)
        .collect()
}

/// Downloads kept in a variable, with each variable that is set from one of
/// those and the name of the first.
fn kept_in_variables(text: &str) -> (Vec<Kept>, HashMap<String, String>) {
    static KEPT: OnceLock<Regex> = OnceLock::new();
    static ASSIGNED: OnceLock<Regex> = OnceLock::new();
    let pattern = KEPT.get_or_init(|| {
        with_ascii_boundaries(&format!(
            r#"(?mx)
              (\w+) = ["']? (?:\$\(|`) \s* (?:curl|wget)\b [^\n]*
            | \$(\w+) \s*=\s* \(* (?i:iwr|irm|invoke-webrequest|invoke-restmethod|new-object\s+(?:system\.)?net\.webclient)\b [^\n]*
            | (\w+) \s*=\s* [\w.\s(]* {FETCH_CALL} [^\n;]*
            | {FETCH_CALL} [^\n]* \) \s+as\s+ (\w+)"#
        ))
    });
    let variable = |name: &str| format!("${}", name.to_lowercase());
    let kept: Vec<Kept> = pattern
        .captures_iter(text)
        .filter_map(|found| {
            let range = found.get(0)?.range();
            let name = found.iter().skip(1).flatten().next()?;
            Some(Kept {
                runs_from: range.start,
                range,
                names: vec![variable(name.as_str())],
            })
        })
        .collect();

    let originals: HashSet<&String> = kept.iter().flat_map(|kept| &kept.names).collect();
    let mut copies: HashMap<String, String> = HashMap::new();
    if !originals.is_empty() {
        let assigned = compiled(&ASSIGNED, r"(\w+)\s*=\s*(?:await\s+)?[(\s]*(\w+)");
        for found in assigned.captures_iter(text) {
            let (name, source) = (variable(&found[1]), variable(&found[2]));
            let original = copies.get(&source).cloned();
            let original = original.or_else(|| originals.contains(&source).then_some(source));
            if let Some(original) = original.filter(|_| !originals.contains(&name)) {
                copies.entry(name).or_insert(original);
            }
        }
    }
    (kept, copies)
}

/// Everything `text` runs, by name, with where it does.
fn runs(text: &str) -> HashMap<String, Vec<usize>> {
    static BY_PROGRAM: OnceLock<Regex> = OnceLock::new();
    static BY_CODE: OnceLock<Regex> = OnceLock::new();
    static PIPED: OnceLock<Regex> = OnceLock::new();
    let by_program = BY_PROGRAM.get_or_init(|| {
        with_ascii_boundaries(&format!(
            r#"(?imx)
            (?:
              (?: ^ | [;&|(`"'{{] | \b(?:then|do|else)\s ) [\x20\t]* \. [\x20\t]+
              | (?: ^ | [\s;&|(`"'\[=$>] )
                (?:
                  (?: {INTERPRETER} | source | eval | sudo | doas | env | command | nohup | time | nice | setsid
                    | run | execute | execfile | -file | start-process | powershell | pwsh | iex | invoke-expression
                    | (?:\w+\.)* (?:run|call|check_call|check_output|popen|system|spawn|spawnsync|exec|execsync|execfilesync) )
                  (?:{GAP}+ (?:-[oOWX]\s+\w+ | -[\w-]+(?:=\S+)?))*
                  (?:{GAP}+ | \s*<{{1,3}}\s*{GAP}*)
                )+
            )
            (?:the\s+(?:\w+\s+)?)? {GAP}* ({WORD})"#
        ))
    });
    let by_code = BY_CODE.get_or_init(|| {
        with_ascii_boundaries(&format!(
            r"(?mx){RUN_CALL} (?:compile\s*\(|await\s|[\s(])* \$?(\w+)"
        ))
    });
    let piped = PIPED.get_or_init(|| {
        with_ascii_boundaries(&format!(
            r"(?imx)
            \b(?:cat|type|echo|printf|gc|get-content)\b ([^|;\n]*) \|\s*
            {FILTERS} [\\({{\s]* {WRAPPERS} {INTERPRETER}"
        ))
    });

    let mut runs: HashMap<String, Vec<usize>> = HashMap::new();
    let mut add = |word: &str, at: usize| {
        if let Some(name) = name_of(word) {
            runs.entry(name).or_default().push(at);
        }
    };
    for found in by_program.captures_iter(text) {
        let word = found.get(1).expect("group 1 always matches");
        add(word.as_str(), word.start());
    }
    for found in by_code.captures_iter(text) {
        let name = found.get(1).expect("group 1 always matches");
        add(&format!("${}", name.as_str()), name.start());
    }
    for found in piped.captures_iter(text) {
        let input = found.get(1).expect("group 1 always matches");
        words(input.as_str()).for_each(|word| add(word, input.start()));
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
    let executable: HashSet<String> = compiled(&MADE_EXECUTABLE, r"\bchmod\s+\S+([^\n;&|]*)")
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
