//! Trusted Installers: addresses whose download-and-run commands are listed but
//! don't flag a skill. Trust is applied when results are read, never saved in
//! them, so changing the list needs no new scan.

use std::collections::BTreeSet;
use std::sync::OnceLock;

use regex::Regex;
use url::Url;

use super::compiled;

/// Official installers, by tool. An address belongs here only if the vendor's
/// own documentation gives it, and it is on the vendor's own domain or in its
/// own GitHub project, named in full. Never list a whole code-hosting site, or
/// an address on shared hosting where someone else can claim a lapsed name.
pub const BUILT_IN: &[(&str, &str)] = &[
    ("Claude Code", "https://claude.ai/install.sh"),
    ("Claude Code", "https://claude.ai/install.ps1"),
    (
        "Anthropic CLI",
        "https://platform.claude.com/install/ant.sh",
    ),
    ("Hugging Face CLI", "https://hf.co/cli/install.sh"),
    ("uv", "https://astral.sh/uv/install.sh"),
    ("uv", "https://astral.sh/uv/install.ps1"),
    ("Rust", "https://sh.rustup.rs"),
    ("Sentry CLI", "https://cli.sentry.dev/install"),
    ("Sentry CLI", "https://cli.sentry.dev/install.ps1"),
    ("code-server", "https://code-server.dev/install.sh"),
    (
        "Render CLI",
        "https://raw.githubusercontent.com/render-oss/cli/main/bin/install.sh",
    ),
    (
        "Render CLI",
        "https://raw.githubusercontent.com/render-oss/cli/refs/heads/main/bin/install.sh",
    ),
];

/// The tool whose official installer is at exactly this address.
pub fn built_in_tool(address: &str) -> Option<&'static str> {
    BUILT_IN
        .iter()
        .find(|(_, known)| *known == address)
        .map(|(tool, _)| *tool)
}

/// The addresses the user added. The built-in ones are always trusted as well.
#[derive(Debug, Clone, Default)]
pub struct TrustedInstallers {
    pub added: BTreeSet<String>,
}

impl TrustedInstallers {
    /// Why a plain command that runs this address isn't a danger, if it is
    /// trusted.
    pub fn explanation(&self, address: &str) -> Option<String> {
        match built_in_tool(address) {
            Some(tool) => Some(format!("Runs the official {tool} installer.")),
            None => self
                .added
                .contains(address)
                .then(|| "Runs an installer you trust.".to_string()),
        }
    }
}

/// The form in which an address the user typed is trusted, or the reason it
/// can't be.
pub fn trusted_form(typed: &str) -> Result<String, String> {
    const HTTPS: &str = "Enter a full address that starts with https://.";
    let typed = typed.trim();
    let url = Url::parse(typed).map_err(|_| HTTPS)?;
    if url.scheme() != "https" {
        return Err(HTTPS.into());
    }
    let after_scheme = typed.split_once("//").map_or("", |(_, rest)| rest);
    let site = after_scheme.split(['/', '?', '#']).next().unwrap_or("");
    let problem = if typed.contains('*') {
        "Enter one exact address, without a wildcard."
    } else if site.contains('@') {
        "Leave out the user name and the “@”."
    } else if site.contains(':') {
        "Leave out the port."
    } else if url.query().is_some() || url.fragment().is_some() {
        "Leave out everything from the “?” or “#” on."
    } else {
        ""
    };
    if !problem.is_empty() {
        return Err(problem.into());
    }
    let address = plain_ascii(typed);
    if !can_be_trusted(&address) {
        return Err("This address has characters that can’t be trusted.".into());
    }
    match built_in_tool(&address) {
        Some(tool) => Err(format!("The official {tool} installer is already trusted.")),
        None => Ok(address),
    }
}

/// Whether `address` is written the one way that can be trusted: plain `https`
/// with no user name, port, query or wildcard.
pub fn can_be_trusted(address: &str) -> bool {
    static PLAIN: OnceLock<Regex> = OnceLock::new();
    let plain = compiled(
        &PLAIN,
        r"\Ahttps://[a-z0-9.-]+(?:/[A-Za-z0-9._~%+@:/-]*)?\z",
    );
    plain.is_match(address) && plain_ascii(address) == address
}

/// `address` with its host in plain ASCII, so that a letter from another
/// alphabet can't pass for a familiar one.
pub fn plain_ascii(address: &str) -> String {
    let Ok(url) = Url::parse(address) else {
        return address.to_string();
    };
    let text = url.to_string();
    if url.path() == "/" && !address.ends_with('/') {
        return text.trim_end_matches('/').to_string();
    }
    text
}

/// The host in `address`.
pub fn host(address: &str) -> Option<String> {
    Url::parse(address).ok()?.host_str().map(str::to_string)
}
