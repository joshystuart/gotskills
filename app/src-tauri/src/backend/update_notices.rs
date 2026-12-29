//! Which updates are worth a notification, and what it says.

use std::collections::HashSet;
use std::sync::Mutex;

use crate::types::AppUpdateState;

const LISTED_NAMES: usize = 3;

/// A skill with an installed copy that is behind its registry.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PendingUpdate {
    pub skill_id: String,
    pub name: String,
    /// The version it would be updated to.
    pub content_hash: String,
}

/// The text of one notification.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Notice {
    pub title: String,
    pub body: String,
}

/// Remembers which updates the user was already told about, so that each
/// version is announced once per run of the app.
#[derive(Default)]
pub struct UpdateNotices {
    seen: Mutex<HashSet<String>>,
}

fn list_names(names: &[&str]) -> String {
    let (listed, rest) = names.split_at(names.len().min(LISTED_NAMES));
    match (listed, rest.len()) {
        ([only], 0) => (*only).to_string(),
        ([first @ .., last], 0) => format!("{} and {last}", first.join(", ")),
        (_, more) => format!("{} and {more} more", listed.join(", ")),
    }
}

impl UpdateNotices {
    fn is_new(&self, key: String) -> bool {
        self.seen
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .insert(key)
    }

    /// The notice for the skill updates that weren't seen before, which count
    /// as seen from here on.
    pub fn skills(&self, pending: &[PendingUpdate]) -> Option<Notice> {
        let names: Vec<&str> = pending
            .iter()
            .filter(|update| {
                self.is_new(format!("skill:{}:{}", update.skill_id, update.content_hash))
            })
            .map(|update| update.name.as_str())
            .collect();
        let title = match names.len() {
            0 => return None,
            1 => "Skill update available".to_string(),
            count => format!("{count} skill updates available"),
        };
        Some(Notice {
            title,
            body: list_names(&names),
        })
    }

    /// The notice for an App Update the user has to act on, unless it was seen
    /// before. One that is about to download itself is announced once ready.
    pub fn app(&self, state: &AppUpdateState, auto_download: impl Fn() -> bool) -> Option<Notice> {
        let (step, version, body) = match state {
            AppUpdateState::Available { version, .. } if !auto_download() => {
                ("available", version, "Open the app to download it.")
            }
            AppUpdateState::Ready { version, .. } => {
                ("ready", version, "Open the app and restart to update.")
            }
            _ => return None,
        };
        self.is_new(format!("app:{version}:{step}"))
            .then(|| Notice {
                title: format!("Got Skills {version} is {step}"),
                body: body.to_string(),
            })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn update(name: &str, content_hash: &str) -> PendingUpdate {
        PendingUpdate {
            skill_id: format!("registry/{name}"),
            name: name.into(),
            content_hash: content_hash.into(),
        }
    }

    fn available(version: &str) -> AppUpdateState {
        AppUpdateState::Available {
            current_version: "1.0.0".into(),
            version: version.into(),
        }
    }

    fn ready(version: &str, waiting: bool) -> AppUpdateState {
        AppUpdateState::Ready {
            current_version: "1.0.0".into(),
            version: version.into(),
            waiting,
        }
    }

    #[test]
    fn says_nothing_without_updates() {
        assert_eq!(UpdateNotices::default().skills(&[]), None);
    }

    #[test]
    fn announces_each_version_of_a_skill_once() {
        let notices = UpdateNotices::default();
        assert_eq!(
            notices.skills(&[update("alpha", "h1")]),
            Some(Notice {
                title: "Skill update available".into(),
                body: "alpha".into(),
            })
        );
        assert_eq!(notices.skills(&[update("alpha", "h1")]), None);
        assert!(notices.skills(&[update("alpha", "h2")]).is_some());
    }

    #[test]
    fn leaves_out_updates_that_were_seen_before() {
        let notices = UpdateNotices::default();
        notices.skills(&[update("alpha", "h1")]);
        let notice = notices
            .skills(&[update("alpha", "h1"), update("beta", "h1")])
            .unwrap();
        assert_eq!(notice.title, "Skill update available");
        assert_eq!(notice.body, "beta");
    }

    #[test]
    fn lists_a_few_names_and_counts_the_rest() {
        let body = |names: &[&str]| {
            let pending: Vec<_> = names.iter().map(|name| update(name, "h1")).collect();
            let notice = UpdateNotices::default().skills(&pending).unwrap();
            assert_eq!(
                notice.title,
                format!("{} skill updates available", names.len())
            );
            notice.body
        };
        assert_eq!(body(&["a", "b"]), "a and b");
        assert_eq!(body(&["a", "b", "c"]), "a, b and c");
        assert_eq!(body(&["a", "b", "c", "d", "e"]), "a, b, c and 2 more");
    }

    #[test]
    fn announces_a_downloaded_app_update_once() {
        let notices = UpdateNotices::default();
        assert_eq!(notices.app(&available("1.1.0"), || true), None);
        assert_eq!(
            notices.app(&ready("1.1.0", true), || true).unwrap().title,
            "Got Skills 1.1.0 is ready"
        );
        assert_eq!(notices.app(&ready("1.1.0", false), || true), None);
        assert!(notices.app(&ready("1.2.0", false), || true).is_some());
    }

    #[test]
    fn announces_an_available_app_update_when_it_waits_for_the_user() {
        let notices = UpdateNotices::default();
        assert_eq!(
            notices.app(&available("1.1.0"), || false).unwrap().title,
            "Got Skills 1.1.0 is available"
        );
        assert_eq!(notices.app(&available("1.1.0"), || false), None);
    }

    #[test]
    fn says_nothing_about_other_app_update_states() {
        let idle = AppUpdateState::Idle {
            current_version: "1.0.0".into(),
            last_check: None,
        };
        assert_eq!(UpdateNotices::default().app(&idle, || false), None);
    }
}
