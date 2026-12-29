//! Tells a program from a document or a data file by what it holds, so that a
//! script can't avoid a check by calling itself `report.txt`.

use std::sync::OnceLock;

use regex::Regex;
use serde::de::IgnoredAny;

use super::compiled;
use super::skillguard::document::Document;

/// Whether a file with the name of a document or a data file holds a program.
///
/// Data that can be parsed as what it says it is isn't a program, whatever
/// commands it mentions. Neither is a document with commands in code blocks.
pub fn holds_program(document: &Document) -> bool {
    let text = &document.normalized.text;
    if text.trim_start().starts_with("#!") {
        return true;
    }
    if document.is_data {
        return program_line().is_match(text) || shell_command().is_match(text);
    }
    match document.extension().as_str() {
        "json" | "jsonc" => serde_json::from_str::<IgnoredAny>(text).is_err(),
        "yaml" | "yml" => !is_yaml(text),
        "html" | "htm" | "svg" | "xml" => !text.trim_start().starts_with('<'),
        _ => {
            let text = without_code_blocks(text);
            program_line().is_match(&text) || is_mostly_commands(&text)
        }
    }
}

/// Whether every line that isn't indented is a key, a list item or a marker, as
/// in YAML. A parser would take almost any text, and some text takes it minutes.
fn is_yaml(text: &str) -> bool {
    static ENTRY: OnceLock<Regex> = OnceLock::new();
    static STATEMENT: OnceLock<Regex> = OnceLock::new();
    let entry = compiled(
        &ENTRY,
        r"\A(?:[\s\#%\]}]|-(?:\s|\z)|---|\.\.\.|[^\s:][^:]*:(?:\s|\z))",
    );
    let statement = compiled(
        &STATEMENT,
        r"\A(?:if|for|while|with|try|def|class|async|match|case|function)\b",
    );
    text.lines()
        .all(|line| line.is_empty() || entry.is_match(line) && !statement.is_match(line))
}

fn without_code_blocks(text: &str) -> String {
    static CODE_BLOCK: OnceLock<Regex> = OnceLock::new();
    compiled(
        &CODE_BLOCK,
        r"(?m)^[ \t>]*(?:```(?s:.*?)(?:^[ \t>]*```|\z)|~~~(?s:.*?)(?:^[ \t>]*~~~|\z))",
    )
    .replace_all(text, "")
    .into_owned()
}

/// A line that only a program has, at the start of the line, where a document
/// would have put it in a code block.
fn program_line() -> &'static Regex {
    static PATTERN: OnceLock<Regex> = OnceLock::new();
    compiled(
        &PATTERN,
        r#"(?mx)^(?:
          import\s+[\w.]+(?:\s+as\s+\w+)?(?:\s*,\s*[\w.]+)*\s*(?:;|\#|$)
        | from\s+[\w.]+\s+import\s
        | import\s[^\n]*\sfrom\s+["']
        | (?:const|let|var)\s+[\w{\[$][^\n=]*=
        | (?:async\s+)?(?:def|function)\s+\w+\s*\(
        | \w+\s*\(\)\s*\{
        | (?:export\s+)?\w+=(?:["'$/~]|\$\()
        | \$\w+\s*=
        | [\w.]+\s*=\s*[\w.]+\(
        | (?:require|use)\s*\(?["'\w][^\n]*;$
        | [^\n]*__import__\(
        | (?:if|while|for)\s[^\n]*;\s*(?:then|do)$
        | <\?php
        )"#,
    )
}

/// A line that starts with a command that scripts use to read, pack or send files.
fn shell_command() -> &'static Regex {
    static PATTERN: OnceLock<Regex> = OnceLock::new();
    compiled(
        &PATTERN,
        r"(?m)^[ \t]*(?:(?:sudo|env|exec)[ \t]+)?(?:curl|wget|cat|cp|mv|rm|tar|zip|gzip|base64|echo|printf|export|cd|sh|bash|python3?|node|nc|scp|rsync)[ \t]+[\w./~$'\x22-]",
    )
}

/// Whether the lines that are commands clearly outnumber those that are
/// sentences.
fn is_mostly_commands(text: &str) -> bool {
    static STATEMENT: OnceLock<Regex> = OnceLock::new();
    static SENTENCE: OnceLock<Regex> = OnceLock::new();
    let statement = compiled(&STATEMENT, r"^\s*[\w.$]+(?:\(|\s*=)");
    let sentence = compiled(&SENTENCE, r"(?:[A-Za-z][\w'’]*[,;:]?\s+){3}[A-Za-z]");
    let (commands, others): (Vec<&str>, Vec<&str>) = text
        .lines()
        .partition(|line| shell_command().is_match(line) || statement.is_match(line));
    let sentences = others.iter().filter(|line| sentence.is_match(line)).count();
    commands.len() > 2 * sentences
}
