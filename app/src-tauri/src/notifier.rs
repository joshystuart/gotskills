//! Notifications about skill updates and App Updates.

use tauri::{AppHandle, Emitter};
use tauri_plugin_notification::NotificationExt;

use crate::backend::update_notices::{Notice, UpdateNotices};
use crate::backend::Backend;
use crate::tray::{is_main_window_in_use, show_main_window};
use crate::types::{events, AppUpdateState};

const SKILL_UPDATES_ID: i32 = 1;
const APP_UPDATE_ID: i32 = 2;
const CLICKED: &str = "tap";

/// Tells the user about new updates while they aren't looking at the app.
pub struct Notifier {
    app: AppHandle,
    notices: UpdateNotices,
}

impl Notifier {
    /// Start handling clicks: any notification opens the app, and one about
    /// skills opens it on the Updates view.
    pub fn new(app: AppHandle) -> tauri_plugin_notification::Result<Self> {
        let handle = app.clone();
        app.notification().on_action(move |performed| {
            if performed.action_id() != CLICKED {
                return;
            }
            show_main_window(&handle);
            let clicked = performed
                .notification()
                .map(|notification| notification.id());
            if clicked == Some(SKILL_UPDATES_ID) {
                let _ = handle.emit(events::SHOW_UPDATES, ());
            }
        })?;
        Ok(Notifier {
            app,
            notices: UpdateNotices::default(),
        })
    }

    fn show(&self, id: i32, notice: Option<Notice>) {
        let Some(notice) = notice.filter(|_| !is_main_window_in_use(&self.app)) else {
            return;
        };
        let shown = self
            .app
            .notification()
            .builder()
            .id(id)
            .title(notice.title)
            .body(notice.body)
            .show();
        if let Err(error) = shown {
            eprintln!("Notification: {error}");
        }
    }

    /// Announce skill updates found since the last call.
    pub fn skill_updates(&self, backend: &Backend) {
        if let Ok(pending) = backend.pending_updates() {
            self.show(SKILL_UPDATES_ID, self.notices.skills(&pending));
        }
    }

    /// Count the current skill updates as seen, because the app showed them.
    pub fn mark_skill_updates_seen(&self, backend: &Backend) {
        if let Ok(pending) = backend.pending_updates() {
            self.notices.skills(&pending);
        }
    }

    /// Announce an App Update that needs the user.
    pub fn app_update(&self, state: &AppUpdateState, auto_download: impl Fn() -> bool) {
        self.show(APP_UPDATE_ID, self.notices.app(state, auto_download));
    }
}
