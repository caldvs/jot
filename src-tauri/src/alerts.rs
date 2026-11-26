//! Sends reminder notifications at their time, from a thread of its own, so they
//! still arrive while the window is hidden. The interface works out what to send
//! and when (see src/reminders.ts) and hands over the whole list each time
//! anything changes; this only keeps time and shows them.

use serde::Deserialize;
use std::collections::HashSet;
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Runtime};
use tauri_plugin_notification::NotificationExt;

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Alert {
    pub key: String,
    /// Milliseconds since 1970.
    pub at: u64,
    pub title: String,
    pub body: String,
    pub sound: bool,
}

#[derive(Default)]
struct Queue {
    alerts: Vec<Alert>,
    /// Keys already shown since the app started, so a new list never repeats one.
    fired: HashSet<String>,
}

#[derive(Clone, Default)]
pub struct Alerts(Arc<(Mutex<Queue>, Condvar)>);

/// A notification this late is dropped rather than shown (the Mac was asleep, say).
const STALE_MS: u64 = 5 * 60 * 1000;

/// Which alerts are due at `now`, and how long until the next one (None: nothing waiting).
fn take_due(queue: &mut Queue, now: u64) -> (Vec<Alert>, Option<u64>) {
    let mut due = Vec::new();
    let mut next: Option<u64> = None;
    let mut keep = Vec::new();
    for a in queue.alerts.drain(..) {
        if queue.fired.contains(&a.key) {
            continue;
        }
        if a.at <= now {
            if now - a.at <= STALE_MS {
                due.push(a.clone());
            }
            queue.fired.insert(a.key);
        } else {
            next = Some(next.map_or(a.at - now, |n| n.min(a.at - now)));
            keep.push(a);
        }
    }
    queue.alerts = keep;
    (due, next)
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

impl Alerts {
    pub fn start<R: Runtime>(&self, app: AppHandle<R>) {
        let shared = self.0.clone();
        std::thread::spawn(move || {
            let (lock, wake) = &*shared;
            let mut queue = lock.lock().unwrap();
            loop {
                let (due, next) = take_due(&mut queue, now_ms());
                for a in due {
                    log_line!("reminder: showing \"{}\"", a.title);
                    let mut n = app.notification().builder().title(&a.title).body(&a.body);
                    if a.sound {
                        n = n.sound("default");
                    }
                    if let Err(e) = n.show() {
                        log_line!("notification failed: {e}");
                    }
                    let _ = app.emit("alert-shown", a.key.clone());
                }
                // Wake for the next one, a new list, or at least each minute (the clock may jump after sleep).
                let wait = Duration::from_millis(next.unwrap_or(60_000).min(60_000));
                queue = wake.wait_timeout(queue, wait).unwrap().0;
            }
        });
    }

    fn replace(&self, alerts: Vec<Alert>) {
        let (lock, wake) = &*self.0;
        if cfg!(debug_assertions) {
            log_line!("reminder: {} scheduled{}", alerts.len(), alerts.first().map(|a| format!(", next \"{}\"", a.title)).unwrap_or_default());
        }
        lock.lock().unwrap().alerts = alerts;
        wake.notify_all();
    }
}

/// The whole list of upcoming notifications; replaces the last one.
#[tauri::command]
pub fn schedule_alerts(state: tauri::State<'_, Alerts>, alerts: Vec<Alert>) {
    state.replace(alerts);
}

/// Show one notification now ("Send a test notification").
#[tauri::command]
pub fn test_alert<R: Runtime>(app: AppHandle<R>, title: String, body: String) -> Result<(), String> {
    app.notification().builder().title(title).body(body).sound("default").show().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn alert(key: &str, at: u64) -> Alert {
        Alert { key: key.into(), at, title: key.into(), body: String::new(), sound: false }
    }

    #[test]
    fn fires_due_ones_once_and_waits_for_the_next() {
        let mut q = Queue { alerts: vec![alert("a", 1_000), alert("b", 5_000), alert("c", 9_000)], ..Default::default() };
        let (due, next) = take_due(&mut q, 6_000);
        assert_eq!(due.iter().map(|a| a.key.as_str()).collect::<Vec<_>>(), ["a", "b"]);
        assert_eq!(next, Some(3_000));
        // The interface sends the same list again: a and b are not repeated.
        q.alerts = vec![alert("a", 1_000), alert("b", 5_000), alert("c", 9_000)];
        let (due, _) = take_due(&mut q, 9_500);
        assert_eq!(due.iter().map(|a| a.key.as_str()).collect::<Vec<_>>(), ["c"]);
    }

    #[test]
    fn drops_ones_long_past() {
        let mut q = Queue { alerts: vec![alert("old", 0)], ..Default::default() };
        let (due, next) = take_due(&mut q, STALE_MS + 1);
        assert!(due.is_empty());
        assert_eq!(next, None);
    }
}
