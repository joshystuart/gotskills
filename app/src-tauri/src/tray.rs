//! The menu bar icon, and the main window that opens from it and closes to it.

use std::ffi::OsString;

use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::{App, AppHandle, Manager};

use crate::commands::MAIN_WINDOW;

const OPEN_ITEM: &str = "tray:open";
const QUIT_ITEM: &str = "tray:quit";

/// The argument the app is started with at login, to stay in the menu bar.
pub const BACKGROUND_ARG: &str = "--background";

/// Whether this run started at login, so without opening the window.
pub fn started_in_background() -> bool {
    std::env::args_os().any(|arg| arg == BACKGROUND_ARG)
}

/// Whether another copy of the app is running, such as one that macOS reopened
/// because it was open at the last logout.
#[cfg(target_os = "macos")]
pub fn is_already_running(bundle_id: &str) -> bool {
    use objc2_app_kit::NSRunningApplication;
    use objc2_foundation::NSString;

    let this_process = std::process::id() as i32;
    NSRunningApplication::runningApplicationsWithBundleIdentifier(&NSString::from_str(bundle_id))
        .iter()
        .any(|app| app.processIdentifier() != this_process)
}

/// Add the menu bar icon.
pub fn build(app: &App) -> tauri::Result<()> {
    let open = MenuItemBuilder::with_id(OPEN_ITEM, "Open Got Skills").build(app)?;
    let quit = MenuItemBuilder::with_id(QUIT_ITEM, "Quit Got Skills").build(app)?;
    let menu = MenuBuilder::new(app)
        .item(&open)
        .separator()
        .item(&quit)
        .build()?;
    TrayIconBuilder::new()
        .icon_templated(tauri::include_image!("icons/tray.png"))
        .tooltip("Got Skills")
        .menu(&menu)
        .on_menu_event(|app, event| match event.id().as_ref() {
            OPEN_ITEM => show_main_window(app),
            QUIT_ITEM => app.exit(0),
            _ => {}
        })
        .build(app)?;
    Ok(())
}

/// Bring the main window to the front, with its Dock icon.
pub fn show_main_window(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    let _ = app.set_dock_visibility(true);
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Hide the main window and its Dock icon, leaving only the menu bar icon.
pub fn hide_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.hide();
    }
    #[cfg(target_os = "macos")]
    let _ = app.set_dock_visibility(false);
}

fn args_for_window(args: Vec<OsString>) -> Vec<OsString> {
    args.into_iter()
        .filter(|arg| arg != BACKGROUND_ARG)
        .collect()
}

/// Relaunch the app with its window open, even if this run started at login.
pub fn restart_with_window(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let mut env = handle.env();
        env.args_os = args_for_window(env.args_os);
        handle.cleanup_before_exit();
        tauri::process::restart(&env);
    });
}

/// Whether the user is looking at the main window.
pub fn is_main_window_in_use(app: &AppHandle) -> bool {
    app.get_webview_window(MAIN_WINDOW).is_some_and(|window| {
        window.is_visible().unwrap_or(false) && window.is_focused().unwrap_or(false)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_restart_keeps_every_argument_but_the_background_one() {
        let args = ["got-skills", BACKGROUND_ARG, "--other"].map(OsString::from);
        assert_eq!(args_for_window(args.into()), ["got-skills", "--other"]);
    }
}
