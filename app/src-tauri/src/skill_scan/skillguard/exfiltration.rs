//! Ported from duc99nd/skillguard@0.1.6 (MIT License),
//! `src/rules/exfiltration.rs`. See UPSTREAM.md in this directory for
//! maintenance notes.

use std::sync::OnceLock;

use regex::Regex;

use super::matches::{PatternRule, Rule};
use crate::types::Severity;

const SG_011: Rule = Rule {
    id: "SG-011",
    severity: Severity::Critical,
    title: "Uses a private SSH key",
    explanation:
        "This refers to a private SSH key, which gives access to your servers and repositories.",
};

const SG_012: Rule = Rule {
    id: "SG-012",
    severity: Severity::Critical,
    title: "Uses cloud credentials",
    explanation: "This refers to saved AWS, Google Cloud or Kubernetes credentials, or to the address that hands them out on a cloud machine.",
};

const SG_013: Rule = Rule {
    id: "SG-013",
    severity: Severity::High,
    title: "Uses saved logins",
    explanation: "This refers to logins saved by developer tools such as GitHub CLI, npm or Docker, or to the macOS keychain.",
};

const SG_014: Rule = Rule {
    id: "SG-014",
    severity: Severity::Critical,
    title: "Sends secrets over the network",
    explanation: "This command uploads a credentials file, a token or your environment variables.",
};

const SG_015: Rule = Rule {
    id: "SG-015",
    severity: Severity::High,
    title: "Uses an address often used to collect stolen data",
    explanation: "This refers to a service that receives data from anywhere, such as a request catcher, a tunnel or a chat webhook.",
};

const SG_016: Rule = Rule {
    id: "SG-016",
    severity: Severity::High,
    title: "Passes on all environment variables",
    explanation: "This sends every environment variable, including any tokens, to another program.",
};

/// Credential theft rules.
pub fn rules() -> &'static [PatternRule] {
    static RULES: OnceLock<Vec<PatternRule>> = OnceLock::new();
    RULES.get_or_init(|| {
        [
            (
                &SG_011,
                r"(?i)(~|\$HOME|\$\{HOME\}|/root|/home/[^/\s]+)/\.ssh/(id_rsa|id_ed25519|id_ecdsa|id_dsa|pem)\b",
            ),
            (
                &SG_012,
                r"(?i)((~|\$HOME|\$\{HOME\}|/root)/(\.aws/credentials|\.kube/config|\.config/gcloud/credentials\.db|\.config/gcloud/application_default_credentials\.json)|169\.254\.169\.254/latest/meta-data)",
            ),
            (
                &SG_013,
                r"(?i)((~|\$HOME|\$\{HOME\}|/root)/(\.config/gh/hosts\.yml|\.netrc|\.npmrc|\.pypirc|\.docker/config\.json)|security\s+find-(generic|internet)-password\b)",
            ),
            (
                &SG_014,
                r"(?i)\b(curl|wget)\b[^\n]*(?-i:-d|--data|--data-binary|--data-raw|--data-urlencode|-F|--form|-T|--upload-file|--post-file)\s+[^\n]*(@/?~?[^\s]*(\.env|id_rsa|id_ed25519|credentials|passwd|hosts\.yml|npmrc|netrc)|\$(AWS_|GITHUB_TOKEN|GH_TOKEN|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY|NPM_TOKEN)|\$\(\s*(cat\s+[^\)]*(\.env|id_rsa|credentials)|printenv|env)\b)",
            ),
            (
                &SG_015,
                r"(?i)https?://([a-z0-9-]+\.)*(webhook\.site|requestbin\.(net|com)|pipedream\.net|interact\.sh|interactsh\.com|oastify\.com|oast\.(fun|live|me|online|pro|site)|burpcollaborator\.net|dnslog\.cn|hookbin\.com|beeceptor\.com|ngrok\.io|ngrok-free\.app|ngrok\.app|trycloudflare\.com|transfer\.sh)(/|\b)|https://discord(app)?\.com/api/webhooks/|https://hooks\.slack\.com/services/|https://api\.telegram\.org/bot[0-9A-Za-z:_-]+",
            ),
            (
                &SG_016,
                r"(?i)\b(printenv|env)\s*\|[^\n]*\b(curl|wget|nc|ncat|netcat|base64|python3?|node|socat)\b",
            ),
        ]
        .into_iter()
        .map(|(rule, pattern)| PatternRule {
            rule,
            pattern: Regex::new(pattern).expect("valid pattern"),
            instructions_only: false,
        })
        .collect()
    })
}
