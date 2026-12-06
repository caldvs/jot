//! Jot updates itself from its GitHub releases. Each release carries `latest.json` (the newest version, its notes, and
//! a signed `Jot.app.tar.gz`), and Jot reads it from github.com/caldvs/jot/releases/latest. `scripts/release.sh`
//! makes and signs it with the key in ~/.tauri/jot.key; the public half is in tauri.conf.json (plugins.updater), so
//! Jot only installs what that key signed. Losing the private key means installed copies can't take updates.
//!
//! Jot looks a few seconds after it starts, then once a day while it runs, and from Jot → Check for Updates….
//! When there's a new version it asks first, then downloads, installs and restarts. The dev build never looks.

use std::time::Duration;
use tauri::AppHandle;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_updater::UpdaterExt;

/// Starts the quiet checks: one shortly after launch, then one a day.
pub fn start(app: AppHandle) {
    if cfg!(debug_assertions) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        tokio_sleep(Duration::from_secs(5)).await;
        loop {
            check(&app, false).await;
            tokio_sleep(Duration::from_secs(24 * 60 * 60)).await;
        }
    });
}

/// From the menu: the same check, but it also says when Jot is up to date or the check failed.
pub fn check_now(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move { check(&app, true).await });
}

async fn check(app: &AppHandle, asked: bool) {
    let name = app.package_info().name.clone();
    if cfg!(debug_assertions) {
        if asked {
            say(app, &name, "The dev build doesn't update itself.".into(), MessageDialogKind::Info);
        }
        return;
    }
    let found = match app.updater() {
        Ok(u) => u.check().await,
        Err(e) => Err(e),
    };
    let update = match found {
        Ok(Some(update)) => update,
        Ok(None) => {
            if asked {
                let v = app.package_info().version.to_string();
                say(app, "You're up to date", format!("{name} {v} is the newest version."), MessageDialogKind::Info);
            }
            return;
        }
        Err(e) => {
            log_line!("Update check failed: {e}");
            if asked {
                say(app, "Couldn't check for updates", format!("{e}"), MessageDialogKind::Warning);
            }
            return;
        }
    };

    let notes = update.body.clone().unwrap_or_default();
    let message = format!(
        "{name} {} is available. You have {}.{}",
        update.version,
        update.current_version,
        if notes.trim().is_empty() { String::new() } else { format!("\n\n{}", notes.trim()) }
    );
    let ask = app
        .dialog()
        .message(message)
        .title(format!("Update {name}?"))
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom("Update and Restart".into(), "Later".into()));
    // The dialog waits for an answer, so it waits off the async workers.
    let yes = tauri::async_runtime::spawn_blocking(move || ask.blocking_show()).await.unwrap_or(false);
    if !yes {
        return;
    }
    match update.download_and_install(|_, _| {}, || {}).await {
        Ok(()) => app.restart(),
        Err(e) => {
            log_line!("Update failed: {e}");
            say(app, "The update didn't install", format!("{e}"), MessageDialogKind::Warning);
        }
    }
}

fn say(app: &AppHandle, title: &str, message: String, kind: MessageDialogKind) {
    app.dialog().message(message).title(title).kind(kind).show(|_| {});
}

async fn tokio_sleep(d: Duration) {
    // Tauri's runtime is tokio, but Jot doesn't depend on tokio itself: a blocking sleep on a worker thread will do.
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(d)).await;
}
