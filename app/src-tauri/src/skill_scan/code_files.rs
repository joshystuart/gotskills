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
        return has_command(text);
    }
    match document.extension().as_str() {
        "json" | "jsonc" => !is_json(text),
        "yaml" | "yml" => !is_yaml(text),
        "toml" | "lock" => !is_toml(text),
        "html" | "htm" | "svg" | "xml" => !text.trim_start().starts_with('<'),
        _ => {
            let text = without_code_blocks(text);
            program_line().is_match(&text) || is_mostly_commands(&text)
        }
    }
}

/// Whether any line is a command, or code that only a program has.
pub fn has_command(text: &str) -> bool {
    program_line().is_match(text) || shell_command().is_match(text)
}

/// Whether `text` is JSON, also as one value after another, or with the comments and trailing commas that
/// settings files often have. A comment over several lines doesn't count, and
/// neither does one with no space after its `//`, because a shell would run what
/// is in the first and could take the second for a program's path.
fn is_json(text: &str) -> bool {
    static STRING_OR_COMMENT: OnceLock<Regex> = OnceLock::new();
    static TRAILING_COMMA: OnceLock<Regex> = OnceLock::new();
    let is_valid = |text: &str| {
        let mut values = serde_json::Deserializer::from_str(text).into_iter::<IgnoredAny>();
        values.all(|value| value.is_ok())
    };
    let string_or_comment = compiled(
        &STRING_OR_COMMENT,
        r#"("(?:[^"\\\n]|\\.)*")|//(?:[ \t][^\n]*)?(?:\n|\z)|/\*[^\n]*?\*/"#,
    );
    let string_or_comma = compiled(&TRAILING_COMMA, r#"("(?:[^"\\\n]|\\.)*")|,(\s*[}\]])"#);
    is_valid(text) || {
        let text = string_or_comment.replace_all(text, "$1");
        is_valid(&string_or_comma.replace_all(&text, "$1$2"))
    }
}

/// Whether every line is a setting, a section or part of a longer value, as in
/// TOML.
fn is_toml(text: &str) -> bool {
    static ENTRY: OnceLock<Regex> = OnceLock::new();
    let entry = compiled(
        &ENTRY,
        r#"\A\s*(?:\z|[\#\[\]{}"']|\d|(?:true|false)\b|[\w.-]+\s*=\s*(?:["'\[{\d+-]|(?:true|false)\b))"#,
    );
    text.lines().all(|line| entry.is_match(line))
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
        r"\A(?:(?:if|for|while|with|def|class|async|function)\s|try:)",
    );
    text.lines()
        .all(|line| line.is_empty() || entry.is_match(line) && !statement.is_match(line))
}

/// The text without its code blocks. One that is never closed is kept, so that it
/// can't hide the rest of a file.
fn without_code_blocks(text: &str) -> String {
    static CODE_BLOCK: OnceLock<Regex> = OnceLock::new();
    compiled(
        &CODE_BLOCK,
        r"(?m)^[ \t>]*(?:```(?s:.*?)^[ \t>]*```|~~~(?s:.*?)^[ \t>]*~~~)",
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
        | (?:export\s+)?\w+=["']?\$\(
        | with\s+[\w.]+\(
        | \$\w+\s*=
        | use\s+[\w:]+[^\n]*;$
        | require\s*\(?["'][\w/.:@-]+["']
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
        r"(?m)^[ \t]*(?:(?:sudo|env|exec)[ \t]+)?(?:curl|wget|cat|cp|mv|rm|tar|zip|gzip|base64|openssl|xxd|echo|printf|export|cd|sh|bash|python3?|node|nc|scp|rsync)[ \t]+[\w./~$'\x22-]",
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
