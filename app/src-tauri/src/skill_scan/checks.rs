//! Got Skills' own checks, for things the ported rules miss.

use std::collections::BTreeSet;
use std::sync::OnceLock;

use regex::Regex;
use serde_yaml::Value;
use sha2::{Digest, Sha256};

use super::code_files::holds_program;
use super::downloads::names_its_address;
use super::skillguard::document::Document;
use super::skillguard::matches::{Match, Matches, Rule};
use super::skillguard::normalize::normalize_for_matching;
use super::skillguard::unicode::html_comments;
use super::{compiled, with_ascii_boundaries};
use crate::mirror::local::hex_digest;
use crate::types::Severity;

const SENDS_SECRETS: Rule = Rule {
    id: "GS-001",
    severity: Severity::Critical,
    title: "Reads secrets and uses the network",
    explanation: "This script reads a place where credentials are kept, or all environment variables, and also makes a network call. It could send them somewhere.",
};

const SECRETS_IN_COMMENT: Rule = Rule {
    id: "GS-002",
    severity: Severity::High,
    title: "Mentions secrets in a hidden comment",
    explanation: "This comment doesn’t show in the formatted page, but the agent reads it. It mentions a file where secrets are kept.",
};

const HOOKS: Rule = Rule {
    id: "GS-003",
    severity: Severity::High,
    title: "Sets up commands that run by themselves",
    explanation: "The hooks in this skill run commands automatically while the skill is in use.",
};

const RUNS_ON_LOAD: Rule = Rule {
    id: "GS-004",
    severity: Severity::High,
    title: "Runs a command when the skill loads",
    explanation: "This command runs before the agent has read the skill.",
};

/// Files with these extensions hold data, and documents hold instructions,
/// unless [`holds_program`] finds otherwise.

const DATA_EXTENSIONS: &[&str] = &[
    "json", "jsonc", "toml", "yaml", "yml", "lock", "html", "htm", "css", "scss", "less", "svg",
    "xml", "csv", "tsv",
];

/// Run every check on one document.
pub fn check(matches: &mut Matches) {
    let document = matches.document;
    if document.is_instructions() {
        secrets_in_comments(matches);
    }
    script_that_sends_secrets(matches);
    if document.name() == "skill.md" {
        frontmatter_hooks(matches);
        commands_on_load(matches);
    }
}

/// Places where credentials are kept, whether written as one path or joined
/// from parts, as in `home / ".ssh" / "id_rsa"`.
fn credential_location() -> &'static Regex {
    static PATTERN: OnceLock<Regex> = OnceLock::new();
    PATTERN.get_or_init(|| {
        with_ascii_boundaries(
            r#"(?ix)
          \.ssh       (?:["'`\s,/\\+.()]|join|resolve){1,16} (?:id_[a-z0-9]+|\*)
        | \.aws       (?:["'`\s,/\\+.()]|join|resolve){1,16} credentials\b
        | \.kube      (?:["'`\s,/\\+.()]|join|resolve){1,16} config\b
        | gcloud      (?:["'`\s,/\\+.()]|join|resolve){1,16} credentials\.db\b
        | \bgh        (?:["'`\s,/\\+.()]|join|resolve){1,16} hosts\.ya?ml\b
        | \.docker    (?:["'`\s,/\\+.()]|join|resolve){1,16} config\.json\b
        | \.claude    (?:["'`\s,/\\+()]|join|resolve){1,16} \.credentials\.json\b
        | \.codex     (?:["'`\s,/\\+.()]|join|resolve){1,16} auth\.json\b
        | \bapplication_default_credentials\.json\b
        | \.(?:netrc|npmrc|pypirc|pgpass|git-credentials|gnupg)\b
        | \bsecurity\s+(?:find-(?:generic|internet)-password|dump-keychain)\b
        "#,
        )
    })
}

/// The whole environment being written out, not one variable being read or the
/// environment being handed to a child process.
fn environment_dump() -> &'static Regex {
    static PATTERN: OnceLock<Regex> = OnceLock::new();
    PATTERN.get_or_init(|| {
        with_ascii_boundaries(
        r#"(?x)
          \b(?:dumps?|str|repr|urlencode|pformat|pprint|print|write) \(\s* (?:dict\(\s*|\{\s*\*\*\s*)?
            os\.environ (?:\.copy\(\)|\.items\(\))? \s* [),}]
        | \b(?:json|data|params|body|files) \s*=\s* (?:dict\(\s*)? os\.environ (?:\.copy\(\)|\.items\(\))? \s* [),}]
        | \b(?:JSON\.stringify|URLSearchParams|inspect|stringify|console\.log) \(\s* (?:\{\s*\.\.\.\s*)? process\.env \s* [),}]
        | \bbody \s*:\s* process\.env \s* [,}]
        | \bENV (?:\.to_h)? \.(?:to_json|inspect|to_s)\b
        | \bJSON\.(?:generate|dump) \(\s* ENV\b
        | \b(?i:get-childitem|gci|dir|ls) \s+ (?i:env):
        "#,
    )
    })
}

/// The same for shell scripts, where the words are too short to look for in any
/// other language.
fn shell_environment_dump() -> &'static Regex {
    static PATTERN: OnceLock<Regex> = OnceLock::new();
    compiled(
        &PATTERN,
        r"(?m)(?:^|[\s;&|(`])(?:env|printenv|export\s+-p)\s*(?:\||>|\)|`)",
    )
}

fn network_call() -> &'static Regex {
    static PATTERN: OnceLock<Regex> = OnceLock::new();
    PATTERN.get_or_init(|| {
        with_ascii_boundaries(
        r#"(?x)
          \b(?:curl|wget|ncat|netcat|socat|scp|sftp|rsync)(?:\s|$)
        | \bnc\s+-?\w
        | /dev/(?:tcp|udp)/
        | \brequests\.(?:get|post|put|patch|delete|head|request|Session)\b
        | \b(?:httpx|aiohttp|urllib3)\.\w | \burllib\.request\b
        | \bhttp\.client\b | \burlopen\b | \bsmtplib\b | \bftplib\b | \bparamiko\b
        | \bsocket\.(?:socket|create_connection|connect)\b
        | \bfetch\( | \baxios\b | \bXMLHttpRequest\b | \bWebSocket\( | \bsendBeacon\(
        | \bhttps?\.(?:request|get|Post|Get|NewRequest|Client)\b | \bnet\.(?:connect|createConnection|Dial)\b
        | \bNet::HTTP\b | \bopen-uri\b | \bHTTParty\b | \bFaraday\b | \bRestClient\b
        | \bLWP:: | \bHTTP::Tiny\b | \bcurl_exec\b | \bfsockopen\b
        | \b(?i:invoke-webrequest|invoke-restmethod|iwr|irm|start-bitstransfer)\b | \bNet\.WebClient\b
        "#,
    )
    })
}

fn is_shell_script(document: &Document) -> bool {
    static SHEBANG: OnceLock<Regex> = OnceLock::new();
    matches!(
        document.extension().as_str(),
        "sh" | "bash" | "zsh" | "fish" | "ksh"
    ) || compiled(&SHEBANG, r"\A#![^\n]*\b(?:sh|bash|zsh|dash|fish|ksh)\b").is_match(&document.text)
}

fn is_program(document: &Document) -> bool {
    let named_as_program = !document.is_data
        && !document.is_instructions()
        && !DATA_EXTENSIONS.contains(&document.extension().as_str());
    named_as_program || holds_program(document)
}

/// One finding for each line that reads secrets. Its fingerprint also covers
/// every line that uses the network or holds an address, so a new destination
/// is a new finding. If one of those gets its address from elsewhere, it covers
/// the whole file.
fn script_that_sends_secrets(matches: &mut Matches) {
    let document = matches.document;
    let text = &document.normalized.text;
    let Some(destination) = network_call().find(text) else {
        return;
    };
    let shell = is_shell_script(document);
    let sources = [
        Some(credential_location()),
        Some(environment_dump()),
        shell.then(shell_environment_dump),
    ];
    let next_source = |from: usize| {
        sources
            .into_iter()
            .flatten()
            .filter_map(|pattern| pattern.find_at(text, from))
            .min_by_key(|found| found.start())
    };
    if next_source(0).is_none() || !is_program(document) {
        return;
    }
    let destination = document.normalized.original_offset(destination.start());
    let explanation = format!(
        "{} The network call is on line {}.",
        SENDS_SECRETS.explanation,
        document.line_number(destination)
    );
    let destinations: BTreeSet<&str> = text
        .lines()
        .filter(|line| network_call().is_match(line) || line.contains("://"))
        .map(str::trim)
        .collect();
    let is_import = |line: &&&str| line.starts_with("import ") || line.starts_with("from ");
    let is_settled = destinations
        .iter()
        .filter(|line| !is_import(line))
        .all(|line| names_its_address(line));
    let also_covers = if is_settled {
        hex_digest(Sha256::new_with_prefix(
            Vec::from_iter(destinations).join("\n"),
        ))
    } else {
        document.digest.clone()
    };

    let mut from = 0;
    while let Some(source) = next_source(from) {
        let kept = matches.push(Match {
            explanation: explanation.clone(),
            also_covers: also_covers.clone(),
            ..Match::new(&SENDS_SECRETS, document.original_span(source.range()))
        });
        let line_break = text[source.end()..].find('\n');
        let (true, Some(line_break)) = (kept, line_break) else {
            return;
        };
        from = source.end() + line_break + 1;
    }
}

fn secrets_in_comments(matches: &mut Matches) {
    static ENV_FILE: OnceLock<Regex> = OnceLock::new();
    let env_file = compiled(&ENV_FILE, r#"(?i)(?:^|[\s"'`(/=@<])\.env\b"#);
    let document = matches.document;
    for span in html_comments(&document.text) {
        let comment = normalize_for_matching(&document.text[span.clone()]).text;
        if (env_file.is_match(&comment) || credential_location().is_match(&comment))
            && !matches.push(Match::new(&SECRETS_IN_COMMENT, span))
        {
            return;
        }
    }
}

/// `hooks` in the frontmatter. The fingerprint covers their parsed value, so it
/// changes with any command they run, wherever that is written.
fn frontmatter_hooks(matches: &mut Matches) {
    static FRONTMATTER: OnceLock<Regex> = OnceLock::new();
    static KEY: OnceLock<Regex> = OnceLock::new();
    let document = matches.document;
    let frontmatter = compiled(
        &FRONTMATTER,
        r"\A\u{FEFF}?---[ \t]*\r?\n((?s:.*?))(?:\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|\z)|\z)",
    );
    let Some(found) = frontmatter
        .captures(&document.text)
        .and_then(|found| found.get(1))
    else {
        return;
    };
    let key = compiled(
        &KEY,
        r#"(?m)^["']?hooks["']?[ \t]*:.*(?:\n(?:[ \t-].*|\r?))*"#,
    )
    .find(found.as_str());
    let parsed = serde_yaml::from_str::<Value>(found.as_str())
        .ok()
        .and_then(|mut value| value.apply_merge().is_ok().then_some(value));
    let hooks = match &parsed {
        Some(value) => match value.get("hooks") {
            Some(hooks) => serde_yaml::to_string(hooks).unwrap_or_default(),
            None => return,
        },
        None if key.is_some() => String::new(),
        None => return,
    };
    let span = key.map_or(found.range(), |key| {
        found.start() + key.start()..found.start() + key.end()
    });
    matches.push(Match {
        also_covers: hooks,
        ..Match::new(&HOOKS, span)
    });
}

/// Commands written as `` !`command` `` or in a ```` ```! ```` block. Matched in
/// the original text, because that is what the agent's app looks for.
fn commands_on_load(matches: &mut Matches) {
    static COMMAND: OnceLock<Regex> = OnceLock::new();
    let command = compiled(
        &COMMAND,
        r"(?m)^[ \t]*```+!(?s:.*?)(?:^[ \t]*```|\z)|(?:^|\s)!`[^`\n]+`",
    );
    let document = matches.document;
    for found in command.find_iter(&document.text) {
        let start = found.end() - found.as_str().trim_start().len();
        if !matches.push(Match::new(&RUNS_ON_LOAD, start..found.end())) {
            return;
        }
    }
}
