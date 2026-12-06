//! Jot keeps its data as markdown files in a folder (see src/format.ts for the layout).
//! This side only reads and writes that folder, and reads the old Todos app's folder for importing.

/// Writes a line to stderr, ignoring failure. eprintln! panics when stderr is gone (Jot started from a terminal or
/// task that has since closed), and a panic there took the whole app down while scheduling reminders.
macro_rules! log_line {
    ($($t:tt)*) => {{
        use std::io::Write as _;
        let _ = writeln!(std::io::stderr(), $($t)*);
    }};
}

mod alerts;
mod files;
mod updates;

use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, MenuItemKind, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::window::{Effect, EffectState, EffectsBuilder};
use tauri::{AppHandle, Emitter, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// Where Jot keeps settings.json (the folder you chose): its own support folder, so Jot and Jot Dev each have one.
static SETTINGS: OnceLock<PathBuf> = OnceLock::new();
/// The folder you chose in the app, if you have.
static CHOSEN: Mutex<Option<PathBuf>> = Mutex::new(None);

/// Without a choice: in a dev build, jot/dev-folder (shared with the browser at localhost:5181); otherwise ~/Documents/Jot.
fn default_folder() -> Result<PathBuf, String> {
    if cfg!(debug_assertions) {
        return Ok(Path::new(env!("CARGO_MANIFEST_DIR")).join("../dev-folder"));
    }
    Ok(PathBuf::from(std::env::var("HOME").map_err(|e| e.to_string())?).join("Documents").join("Jot"))
}

/// The folder: $JOT_FOLDER if set, else the one you chose, else the default.
fn folder() -> Result<PathBuf, String> {
    let chosen = CHOSEN.lock().map_err(|e| e.to_string())?.clone();
    let dir = match std::env::var("JOT_FOLDER") {
        Ok(p) if !p.is_empty() => PathBuf::from(p),
        _ => match chosen {
            Some(p) => p,
            None => default_folder()?,
        },
    };
    fs::create_dir_all(&dir).map_err(|e| format!("Couldn't create {}: {e}", dir.display()))?;
    // Its real path, so it reads ~/Developer/jot/dev-folder rather than …/src-tauri/../dev-folder.
    Ok(fs::canonicalize(&dir).unwrap_or(dir))
}

/// Reads the chosen folder from settings.json, if it's still there (a disconnected drive falls back to the default).
fn load_settings(path: PathBuf) {
    let chosen = fs::read_to_string(&path)
        .ok()
        .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
        .and_then(|v| v.get("folder")?.as_str().map(PathBuf::from))
        .filter(|p| p.is_dir());
    if let Ok(mut c) = CHOSEN.lock() {
        *c = chosen;
    }
    let _ = SETTINGS.set(path);
}

/// Does a folder already have Jot's files in it?
fn has_jot_files(p: &Path) -> bool {
    p.join("todos.md").is_file() || p.join("notes").is_dir() || p.join("pages").is_dir() || p.join("recurring").is_dir() || p.join(".jot").is_dir()
}

/// Copies one folder's files into another, leaving anything already there alone. Skips hidden files but .jot.
fn copy_tree(from: &Path, to: &Path) -> Result<(), String> {
    fs::create_dir_all(to).map_err(|e| e.to_string())?;
    for entry in fs::read_dir(from).map_err(|e| e.to_string())?.flatten() {
        let name = entry.file_name();
        let hidden = name.to_string_lossy().starts_with('.');
        if hidden && name != ".jot" {
            continue;
        }
        let (src, dest) = (entry.path(), to.join(&name));
        // A space's name and set-up belong to its own folder: copied notes don't bring them along.
        if name == "space.json" && from.file_name().is_some_and(|n| n == ".jot") {
            continue;
        }
        if src.is_dir() {
            copy_tree(&src, &dest)?;
        } else if !dest.exists() {
            fs::copy(&src, &dest).map_err(|e| format!("Couldn't copy {}: {e}", src.display()))?;
        }
    }
    Ok(())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Picked {
    path: String,
    /// It already has Jot's notes in it (it'll open them), or not (you can bring yours along).
    has_notes: bool,
    /// It's been a space before: it has its own settings (.jot/space.json), so it opens as it is rather than asking
    /// what it's for. Its name is always the folder's, so a renamed or copied one can't come up under an old name.
    has_space: bool,
    /// It's the folder Jot's using now.
    same: bool,
}

/// The Mac's folder picker. None if you cancel.
#[tauri::command]
async fn pick_folder(app: AppHandle) -> Result<Option<Picked>, String> {
    use tauri_plugin_dialog::DialogExt;
    let current = folder()?;
    let start = current.parent().map(Path::to_path_buf).unwrap_or_else(|| current.clone());
    let Some(picked) = app.dialog().file().set_title("Choose where Jot keeps your notes").set_directory(start).blocking_pick_folder() else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    let canon = |p: &Path| fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    let (path_c, current_c) = (canon(&path), canon(&current));
    if path_c != current_c && path_c.starts_with(&current_c) {
        return Err("That folder is inside Jot's folder. Choose one outside it.".into());
    }
    Ok(Some(Picked { has_notes: has_jot_files(&path), has_space: path.join(".jot").join("space.json").is_file(), same: path_c == current_c, path: path.to_string_lossy().into_owned() }))
}

/// settings.json as it is (an empty object if there isn't one yet).
fn read_settings() -> serde_json::Value {
    SETTINGS
        .get()
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
        .filter(|v| v.is_object())
        .unwrap_or_else(|| serde_json::json!({}))
}

fn write_settings(v: &serde_json::Value) -> Result<(), String> {
    let settings = SETTINGS.get().ok_or("Settings aren't available")?;
    if let Some(dir) = settings.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    fs::write(settings, v.to_string()).map_err(|e| e.to_string())
}

/// The folders you've used as spaces, in the order you first used them. Folders that have gone are left out.
fn known_spaces(settings: &serde_json::Value, current: &Path) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = Vec::new();
    let listed = settings.get("spaces").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    for p in listed.iter().filter_map(|v| v.as_str()).map(PathBuf::from).chain(std::iter::once(current.to_path_buf())) {
        let p = fs::canonicalize(&p).unwrap_or(p);
        if p.is_dir() && !out.contains(&p) {
            out.push(p);
        }
    }
    out
}

/// Switches Jot to another folder, remembered from now on (and listed as a space). With `bring`, your notes are
/// copied there first; the old folder is left as it is.
#[tauri::command]
fn use_folder(path: String, bring: bool) -> Result<(), String> {
    let to = PathBuf::from(&path);
    if !to.is_dir() {
        return Err(format!("{path} isn't a folder"));
    }
    let from = folder()?;
    if bring {
        copy_tree(&from, &to)?;
    }
    let mut settings = read_settings();
    let mut spaces = known_spaces(&settings, &from);
    let to_c = fs::canonicalize(&to).unwrap_or_else(|_| to.clone());
    if !spaces.contains(&to_c) {
        spaces.push(to_c);
    }
    settings["folder"] = serde_json::json!(path);
    settings["spaces"] = serde_json::json!(spaces.iter().map(|p| p.to_string_lossy()).collect::<Vec<_>>());
    write_settings(&settings)?;
    *CHOSEN.lock().map_err(|e| e.to_string())? = Some(to);
    Ok(())
}

/// Every space: its folder and what its .jot/space.json says (its name, colour…), if it has one.
#[tauri::command]
fn list_spaces() -> Result<Vec<(String, Option<String>)>, String> {
    let current = folder()?;
    Ok(known_spaces(&read_settings(), &current)
        .into_iter()
        .map(|p| {
            let look = fs::read_to_string(p.join(".jot").join("space.json")).ok();
            (p.to_string_lossy().into_owned(), look)
        })
        .collect())
}

/// Takes a space off the list. Its folder and files are left as they are; the one open now can't be removed.
#[tauri::command]
fn forget_space(path: String) -> Result<(), String> {
    let current = folder()?;
    let gone = fs::canonicalize(&path).unwrap_or_else(|_| PathBuf::from(&path));
    if gone == current {
        return Err("That's the space you're in. Switch to another first.".into());
    }
    let mut settings = read_settings();
    let spaces: Vec<_> = known_spaces(&settings, &current).into_iter().filter(|p| *p != gone).collect();
    settings["spaces"] = serde_json::json!(spaces.iter().map(|p| p.to_string_lossy()).collect::<Vec<_>>());
    write_settings(&settings)
}

/// A path inside the folder that Jot may touch: relative, no `..`, a .md file or .jot/*.json.
fn safe(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let p = Path::new(rel);
    let plain = p.components().all(|c| matches!(c, Component::Normal(_)));
    let allowed = rel.ends_with(".md") || (rel.starts_with(".jot/") && rel.ends_with(".json"));
    if !plain || !allowed {
        return Err(format!("Not a Jot file: {rel}"));
    }
    Ok(root.join(p))
}

/// Every .md file under `root` (skipping hidden folders), plus .jot/*.json, as (relative path, text).
fn read_tree(root: &Path, dir: &Path, out: &mut Vec<(String, String)>, with_jot: bool) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let rel = path.strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/");
        if path.is_dir() {
            if !name.starts_with('.') {
                read_tree(root, &path, out, with_jot);
            } else if with_jot && rel == ".jot" {
                for f in fs::read_dir(&path).into_iter().flatten().flatten() {
                    let p = f.path();
                    if p.extension().is_some_and(|e| e == "json") {
                        if let Ok(text) = fs::read_to_string(&p) {
                            out.push((p.strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/"), text));
                        }
                    }
                }
            }
        } else if name.ends_with(".md") && !name.starts_with('.') {
            if let Ok(text) = fs::read_to_string(&path) {
                out.push((rel, text));
            }
        }
    }
}

#[tauri::command]
fn folder_path() -> Result<String, String> {
    Ok(folder()?.to_string_lossy().to_string())
}

#[tauri::command]
fn read_folder() -> Result<Vec<(String, String)>, String> {
    let root = folder()?;
    let mut out = Vec::new();
    read_tree(&root, &root, &mut out, true);
    Ok(out)
}

/// Writes (text) or removes (None) files. Each write goes to a temp file first, then replaces the file,
/// so a crash never leaves half a note. Folders left empty by a removal are tidied away.
#[tauri::command]
fn write_folder(changes: Vec<(String, Option<String>)>) -> Result<(), String> {
    let root = folder()?;
    for (rel, text) in changes {
        let path = safe(&root, &rel)?;
        match text {
            Some(text) => {
                if let Some(parent) = path.parent() {
                    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
                }
                let tmp = path.with_file_name(format!(".{}.jot-tmp", path.file_name().unwrap().to_string_lossy()));
                fs::write(&tmp, text).map_err(|e| format!("Couldn't save {rel}: {e}"))?;
                fs::rename(&tmp, &path).map_err(|e| format!("Couldn't save {rel}: {e}"))?;
            }
            None => {
                if path.exists() {
                    fs::remove_file(&path).map_err(|e| format!("Couldn't remove {rel}: {e}"))?;
                }
                let mut dir = path.parent().map(Path::to_path_buf);
                while let Some(d) = dir {
                    if d == root || fs::remove_dir(&d).is_err() {
                        break; // not empty (or the folder itself): stop
                    }
                    dir = d.parent().map(Path::to_path_buf);
                }
            }
        }
    }
    Ok(())
}

/// An image file inside the folder: relative, no `..`, under attachments/ with an image extension.
fn image_path(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let p = Path::new(rel);
    let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
    let plain = p.components().all(|c| matches!(c, Component::Normal(_)));
    if !plain || !rel.starts_with("attachments/") || !IMAGE_TYPES.iter().any(|(e, _)| *e == ext) {
        return Err(format!("Not an image in attachments/: {rel}"));
    }
    Ok(root.join(p))
}

const IMAGE_TYPES: [(&str, &str); 7] = [
    ("png", "image/png"),
    ("jpg", "image/jpeg"),
    ("jpeg", "image/jpeg"),
    ("gif", "image/gif"),
    ("webp", "image/webp"),
    ("heic", "image/heic"),
    ("svg", "image/svg+xml"),
];

fn base64(bytes: &[u8]) -> String {
    const A: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for c in bytes.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        out.push(A[(n >> 18 & 63) as usize] as char);
        out.push(A[(n >> 12 & 63) as usize] as char);
        out.push(if c.len() > 1 { A[(n >> 6 & 63) as usize] as char } else { '=' });
        out.push(if c.len() > 2 { A[(n & 63) as usize] as char } else { '=' });
    }
    out
}

fn unbase64(s: &str) -> Result<Vec<u8>, String> {
    let val = |c: u8| -> Result<u32, String> {
        Ok(match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return Err("Bad image data".into()),
        } as u32)
    };
    let s: Vec<u8> = s.bytes().filter(|c| !c.is_ascii_whitespace()).collect();
    let mut out = Vec::with_capacity(s.len() / 4 * 3);
    for q in s.chunks(4) {
        let pad = q.iter().filter(|&&c| c == b'=').count();
        let mut n = 0u32;
        for (i, &c) in q.iter().enumerate() {
            n |= if c == b'=' { 0 } else { val(c)? } << (18 - 6 * i);
        }
        out.push((n >> 16) as u8);
        if pad < 2 { out.push((n >> 8) as u8); }
        if pad < 1 { out.push(n as u8); }
    }
    Ok(out)
}

/// An image from attachments/, as a data: URL the page can show.
#[tauri::command]
fn read_image(path: String) -> Result<String, String> {
    let file = image_path(&folder()?, &path)?;
    let ext = file.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
    let mime = IMAGE_TYPES.iter().find(|(e, _)| *e == ext).map(|(_, m)| *m).unwrap_or("image/png");
    let bytes = fs::read(&file).map_err(|e| format!("Couldn't read {path}: {e}"))?;
    Ok(format!("data:{mime};base64,{}", base64(&bytes)))
}

/// Saves a pasted or dropped image into attachments/.
#[tauri::command]
fn save_image(path: String, data: String) -> Result<(), String> {
    let file = image_path(&folder()?, &path)?;
    fs::create_dir_all(file.parent().unwrap()).map_err(|e| e.to_string())?;
    fs::write(&file, unbase64(&data)?).map_err(|e| format!("Couldn't save {path}: {e}"))
}

/// A whiteboard's picture, written to a temporary file so it can be dragged out of Jot (into Teams, Finder…) as a
/// real PNG. `name` is the board's title; the file is replaced each time. Returns its path.
#[tauri::command]
fn drag_file(name: String, data: String) -> Result<String, String> {
    let safe: String = name.chars().map(|c| if c == '/' || c == ':' || c.is_control() { '-' } else { c }).collect();
    let safe = safe.trim().trim_start_matches('.');
    let dir = std::env::temp_dir().join("jot-drag");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join(format!("{}.png", if safe.is_empty() { "Whiteboard" } else { safe }));
    fs::write(&file, unbase64(&data)?).map_err(|e| e.to_string())?;
    Ok(file.to_string_lossy().into_owned())
}

/// Copies files from the old Todos folder into attachments/ (when importing). Existing files are kept.
#[tauri::command]
fn copy_into_folder(from_root: String, files: Vec<(String, String)>) -> Result<(), String> {
    let root = folder()?;
    let from_root = PathBuf::from(from_root);
    for (from, to) in files {
        let src = from_root.join(Path::new(&from));
        if !Path::new(&from).components().all(|c| matches!(c, Component::Normal(_))) {
            continue;
        }
        let dest = image_path(&root, &to)?;
        if dest.exists() || !src.is_file() {
            continue;
        }
        fs::create_dir_all(dest.parent().unwrap()).map_err(|e| e.to_string())?;
        fs::copy(&src, &dest).map_err(|e| format!("Couldn't copy {from}: {e}"))?;
    }
    Ok(())
}

/// Folders not worth looking through for a picture by name.
const SKIP_DIRS: [&str; 4] = ["node_modules", "Library", "target", "dist"];

/// Every file under `dir` whose name is in `want`, as name → paths (sorted, at most 8 folders deep, and at most
/// `left` entries in all, so a huge home folder can't keep Jot busy).
fn find_by_name(dir: &Path, skip: &Path, want: &std::collections::HashSet<String>, depth: u32, left: &mut u32, out: &mut std::collections::HashMap<String, Vec<PathBuf>>) {
    if depth > 8 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else { return };
    let mut entries: Vec<_> = entries.flatten().collect();
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        if *left == 0 {
            return;
        }
        *left -= 1;
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || SKIP_DIRS.contains(&name.as_str()) {
            continue;
        }
        let path = entry.path();
        if path.is_dir() {
            if path != skip {
                find_by_name(&path, skip, want, depth + 1, left, out);
            }
        } else if want.contains(&name) {
            out.entry(name).or_default().push(path);
        }
    }
}

/// Copies pictures from outside attachments/ into it, for notes brought in from Notion or Obsidian
/// (bringInPictures.ts). Each `from` is a path from the Jot folder (it may climb out of it with ..) or `name:` and a
/// file name, looked for in the Jot folder and then the folder around it, as Obsidian finds `![[Photo.png]]`.
/// The originals are left where they are. Returns where each picture landed in attachments/, or None.
#[tauri::command(async)]
fn bring_in_images(items: Vec<(String, String)>) -> Result<Vec<Option<String>>, String> {
    let root = folder()?;
    let picture = |p: &str| {
        let ext = Path::new(p).extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
        IMAGE_TYPES.iter().any(|(e, _)| *e == ext)
    };
    let want: std::collections::HashSet<String> = items
        .iter()
        .filter_map(|(f, _)| f.strip_prefix("name:"))
        .map(|n| n.rsplit('/').next().unwrap_or(n).to_string())
        .collect();
    let mut by_name = std::collections::HashMap::new();
    if !want.is_empty() {
        let mut left = 200_000;
        find_by_name(&root, &PathBuf::new(), &want, 0, &mut left, &mut by_name);
        if let Some(parent) = root.parent() {
            find_by_name(parent, &root, &want, 1, &mut left, &mut by_name);
        }
    }
    let mut out = Vec::with_capacity(items.len());
    for (from, to) in items {
        if !picture(&from) || image_path(&root, &to).is_err() {
            out.push(None);
            continue;
        }
        let src = match from.strip_prefix("name:") {
            Some(name) => {
                let file = name.rsplit('/').next().unwrap_or(name);
                by_name.get(file).and_then(|ps: &Vec<PathBuf>| ps.iter().find(|p| p.to_string_lossy().ends_with(&format!("/{name}"))).cloned())
            }
            None if Path::new(&from).is_absolute() => None,
            None => Some(root.join(&from)),
        };
        let Some(src) = src.filter(|p| p.is_file()) else {
            out.push(None);
            continue;
        };
        let bytes = fs::read(&src).map_err(|e| format!("Couldn't read {}: {e}", src.display()))?;
        // Already there (brought in before), or a different picture by that name: then the next free name.
        let (stem, ext) = to.rsplit_once('.').unwrap_or((&to, ""));
        let mut landed = None;
        for n in 1..100 {
            let rel = if n == 1 { to.clone() } else { format!("{stem}-{n}.{ext}") };
            let dest = image_path(&root, &rel)?;
            if dest.exists() {
                if fs::read(&dest).map(|b| b == bytes).unwrap_or(false) {
                    landed = Some(rel);
                    break;
                }
                continue;
            }
            fs::create_dir_all(dest.parent().unwrap()).map_err(|e| e.to_string())?;
            // Written whole or not at all, so a pass that looks at it meanwhile never sees half a picture.
            let part = dest.with_extension(format!("{ext}.part"));
            fs::write(&part, &bytes).and_then(|_| fs::rename(&part, &dest)).map_err(|e| format!("Couldn't save {rel}: {e}"))?;
            landed = Some(rel);
            break;
        }
        out.push(landed);
    }
    Ok(out)
}

#[tauri::command]
fn reveal_folder() -> Result<(), String> {
    std::process::Command::new("open").arg(folder()?).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

/// Opens a web address in the default browser. Only http(s), so a note can't open a file or an app.
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    if !web_url(&url) {
        return Err("Only web addresses can be opened".into());
    }
    std::process::Command::new("open").arg(&url).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

fn web_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    (lower.starts_with("https://") || lower.starts_with("http://")) && !url.chars().any(|c| c.is_whitespace() || c.is_control())
}

/// The folder the old Todos app last had open, and its markdown files. Only read, never changed.
#[tauri::command]
fn old_todos_folder() -> Option<(String, Vec<(String, String)>)> {
    let home = std::env::var("HOME").ok()?;
    let settings = Path::new(&home).join("Library/Application Support/app.todos.desktop/settings.json");
    let json: serde_json::Value = serde_json::from_str(&fs::read_to_string(settings).ok()?).ok()?;
    let root = PathBuf::from(json.get("vaultPath")?.as_str()?);
    if !root.is_dir() {
        return None;
    }
    let mut out = Vec::new();
    read_tree(&root, &root, &mut out, false);
    Some((root.to_string_lossy().to_string(), out))
}

// ---- Quick capture: ⌃⌥J from any app opens a small box to jot a to-do or a note into Jot ----

fn capture_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyJ)
}

/// Was Jot already the app in front when the box opened? If not, closing it goes back to the app you were in.
static WAS_ACTIVE: AtomicBool = AtomicBool::new(false);
/// When the box last opened (ms), so the focus shuffle of opening it doesn't read as clicking away.
static OPENED_AT: AtomicU64 = AtomicU64::new(0);

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn open_capture(app: &AppHandle) {
    let Some(w) = app.get_webview_window("capture") else { return };
    if w.is_visible().unwrap_or(false) {
        close_capture(app, false);
        return;
    }
    let active = app.webview_windows().values().any(|w| w.is_focused().unwrap_or(false));
    WAS_ACTIVE.store(active, Ordering::SeqCst);
    OPENED_AT.store(now_ms(), Ordering::SeqCst);
    let _ = w.center();
    let _ = w.show();
    let _ = w.set_focus();
    let _ = w.emit("jot:capture-open", ());
}

/// Hides the box. Opened from another app (and not clicked away from): give that app its focus back.
fn close_capture(app: &AppHandle, clicked_away: bool) {
    if let Some(w) = app.get_webview_window("capture") {
        let _ = w.hide();
    }
    #[cfg(target_os = "macos")]
    if !clicked_away && !WAS_ACTIVE.load(Ordering::SeqCst) {
        let _ = app.hide();
    }
}

#[tauri::command]
fn show_capture(app: AppHandle) {
    open_capture(&app);
}

#[tauri::command]
fn hide_capture(app: AppHandle) {
    close_capture(&app, false);
}

/// Hands what was typed to the main window, which adds it (kind: "todo" or "note"), then closes the box.
#[tauri::command]
fn capture(app: AppHandle, kind: String, text: String) -> Result<(), String> {
    app.emit_to("main", "jot:capture", (kind, text)).map_err(|e| e.to_string())?;
    close_capture(&app, false);
    Ok(())
}

fn capture_window(app: &AppHandle) -> tauri::Result<()> {
    WebviewWindowBuilder::new(app, "capture", WebviewUrl::App("index.html".into()))
        .title("Quick capture")
        .inner_size(600.0, 148.0)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(true)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .visible(false)
        .theme(Some(tauri::Theme::Light))
        .effects(EffectsBuilder::new().effect(Effect::Popover).state(EffectState::Active).radius(16.0).build())
        .center()
        .build()?;
    Ok(())
}

// ---- Scratch pad: ⌃⌥N from any app opens a big floating pad for typing during a meeting ----
// What's typed lives only in the pad (never written to disk) until it's saved into a meeting or discarded.

fn scratch_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyN)
}

/// Was Jot the app in front when the pad opened? If not, hiding it goes back to the app you were in.
static SCRATCH_WAS_ACTIVE: AtomicBool = AtomicBool::new(false);

/// The display the pad opens on (until you move it): the one Jot's window is on (an external display, say), else
/// the one the pointer is on.
fn scratch_monitor(app: &AppHandle) -> Option<tauri::Monitor> {
    let main = app.get_webview_window("main");
    if let Some(m) = main.as_ref().filter(|w| w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false)) {
        if let Ok(Some(mon)) = m.current_monitor() {
            return Some(mon);
        }
    }
    let at = app.cursor_position().ok()?;
    app.monitor_from_point(at.x, at.y).ok().flatten()
}

/// Centres the pad on that display (in points, so it lands right across displays of different scales).
fn place_scratch(app: &AppHandle, w: &tauri::WebviewWindow) {
    let Some(mon) = scratch_monitor(app) else { return };
    let (Ok(size), Ok(own)) = (w.outer_size(), w.scale_factor()) else { return };
    let ms = mon.scale_factor();
    let (mx, my) = (mon.position().x as f64 / ms, mon.position().y as f64 / ms);
    let (mw, mh) = (mon.size().width as f64 / ms, mon.size().height as f64 / ms);
    let (mut ww, mut wh) = (size.width as f64 / own, size.height as f64 / own);
    // Never bigger than the display (a laptop's own screen, say): a little smaller, so it all shows.
    if ww > mw * 0.92 || wh > mh * 0.88 {
        ww = ww.min(mw * 0.92);
        wh = wh.min(mh * 0.88);
        let _ = w.set_size(tauri::LogicalSize::new(ww, wh));
    }
    let x = mx + ((mw - ww) / 2.0).max(0.0);
    let y = my + ((mh - wh) / 2.0).max(0.0);
    let _ = w.set_position(tauri::LogicalPosition::new(x, y));
}

/// Where Jot last put the pad. If it's somewhere else when it next opens, you moved it: it stays where you put it.
static SCRATCH_PLACED: Mutex<Option<(i32, i32)>> = Mutex::new(None);

/// Should the pad go to Jot's display this time? Yes until you've moved it yourself, or if the display you moved
/// it to isn't connected any more.
fn scratch_follows_jot(app: &AppHandle, w: &tauri::WebviewWindow) -> bool {
    let Ok(at) = w.outer_position() else { return true };
    let placed = *SCRATCH_PLACED.lock().unwrap();
    let moved = placed.is_some_and(|(x, y)| (x - at.x).abs() > 2 || (y - at.y).abs() > 2);
    if !moved {
        return true;
    }
    let size = w.outer_size().unwrap_or_default();
    let (cx, cy) = (at.x as f64 + size.width as f64 / 2.0, at.y as f64 + size.height as f64 / 2.0);
    !matches!(app.monitor_from_point(cx, cy), Ok(Some(_)))
}

/// The shortcut: shows the pad; pressed again while you're typing in it, hides it (the text stays).
fn toggle_scratch(app: &AppHandle) {
    let Some(w) = app.get_webview_window("scratch") else { return };
    if w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false) {
        close_scratch(app);
        return;
    }
    if !w.is_visible().unwrap_or(false) {
        let active = app.webview_windows().values().any(|w| w.is_focused().unwrap_or(false));
        SCRATCH_WAS_ACTIVE.store(active, Ordering::SeqCst);
        if scratch_follows_jot(app, &w) {
            place_scratch(app, &w);
            *SCRATCH_PLACED.lock().unwrap() = w.outer_position().ok().map(|p| (p.x, p.y));
        }
    }
    let _ = w.show();
    let _ = w.set_focus();
    let _ = w.emit("jot:scratch-open", ());
}

fn close_scratch(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("scratch") {
        let _ = w.hide();
    }
    #[cfg(target_os = "macos")]
    if !SCRATCH_WAS_ACTIVE.load(Ordering::SeqCst) {
        // Opened from another app (your meeting, say): hand the focus back to it.
        let _ = app.hide();
    }
}

#[tauri::command]
fn show_scratch(app: AppHandle) {
    toggle_scratch(&app);
}

#[tauri::command]
fn hide_scratch(app: AppHandle) {
    close_scratch(&app);
}

/// Saved: the pad goes, and Jot's window comes forward showing where the text went.
#[tauri::command]
fn scratch_saved(app: AppHandle) {
    if let Some(w) = app.get_webview_window("scratch") {
        let _ = w.hide();
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Brings the main window back (from the Dock icon or the menu bar item), even if Jot was closed.
fn show_main(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    {
        let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);
        let _ = app.show();
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

fn scratch_window(app: &AppHandle) -> tauri::Result<()> {
    WebviewWindowBuilder::new(app, "scratch", WebviewUrl::App("index.html".into()))
        .title("Scratch pad")
        .inner_size(1140.0, 730.0)
        .min_inner_size(560.0, 300.0)
        .resizable(true)
        .decorations(false)
        .transparent(true)
        .shadow(true)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .visible(false)
        .theme(Some(tauri::Theme::Light))
        .effects(EffectsBuilder::new().effect(Effect::Popover).state(EffectState::Active).radius(18.0).build())
        .center()
        .build()?;
    Ok(())
}

/// Closing Jot (⌘Q, or the window's close button) puts its window away and takes it out of the Dock and ⌘Tab, but
/// leaves it running: its menu bar item, quick capture and reminders keep working. Quit Jot (⌥⌘Q, or the menu bar
/// item's right-click menu) really quits.
fn close_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
    #[cfg(target_os = "macos")]
    let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);
}

/// The usual Mac menus, with ⌘Q closing Jot rather than quitting it, and ⌥⌘Q to quit.
fn app_menu(app: &AppHandle) -> tauri::Result<()> {
    let name = app.package_info().name.clone();
    let menu = Menu::default(app)?;
    if let Some(MenuItemKind::Submenu(sub)) = menu.items()?.first() {
        for item in sub.items()? {
            if let MenuItemKind::Predefined(p) = &item {
                if p.text()?.starts_with("Quit") {
                    sub.remove(p)?;
                }
            }
        }
        // After About Jot, as on every Mac app.
        sub.insert(&MenuItem::with_id(app, "updates", "Check for Updates…", true, None::<&str>)?, 1)?;
        sub.append(&MenuItem::with_id(app, "close", format!("Close {name}"), true, Some("CmdOrCtrl+Q"))?)?;
        sub.append(&MenuItem::with_id(app, "quit", format!("Quit {name}"), true, Some("Alt+CmdOrCtrl+Q"))?)?;
    }
    app.set_menu(menu)?;
    Ok(())
}

fn on_menu(app: &AppHandle, id: &str) {
    match id {
        "close" => close_main(app),
        "open" => show_main(app),
        "quit" => app.exit(0),
        "updates" => updates::check_now(app),
        _ => {}
    }
}

// ---- The menu bar item: Jot's note card up by the clock. Clicking it brings Jot's window up, closed or not;
// right-clicking it offers Quit ----

fn menu_bar_item(app: &AppHandle) -> tauri::Result<()> {
    let name = app.package_info().name.clone();
    let open = MenuItem::with_id(app, "open", format!("Open {name}"), true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", format!("Quit {name}"), true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &PredefinedMenuItem::separator(app)?, &quit])?;
    TrayIconBuilder::with_id("jot")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .icon(Image::from_bytes(include_bytes!("../icons/tray.png"))?)
        // A template image: macOS draws it in the menu bar's own colour, light or dark.
        .icon_as_template(true)
        // "Jot", or "Jot Dev" for the dev build, so the two can be told apart when both are running.
        .tooltip(&app.package_info().name)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let alerts = alerts::Alerts::default();
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_drag::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(alerts.clone())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() == ShortcutState::Pressed && shortcut == &capture_shortcut() {
                        open_capture(app);
                    } else if event.state() == ShortcutState::Pressed && shortcut == &scratch_shortcut() {
                        toggle_scratch(app);
                    }
                })
                .build(),
        )
        .setup(move |app| {
            if let Ok(dir) = app.path().app_config_dir() {
                load_settings(dir.join("settings.json"));
            }
            capture_window(app.handle())?;
            scratch_window(app.handle())?;
            app_menu(app.handle())?;
            menu_bar_item(app.handle())?;
            // Reminders are shown from here, so they arrive while the window is hidden.
            alerts.start(app.handle().clone());
            updates::start(app.handle().clone());
            // Another copy of Jot (the dev build, say) may hold the shortcut already: then this one goes without.
            if let Err(e) = app.global_shortcut().register(capture_shortcut()) {
                log_line!("Quick capture shortcut not available: {e}");
            }
            if let Err(e) = app.global_shortcut().register(scratch_shortcut()) {
                log_line!("Scratch pad shortcut not available: {e}");
            }
            Ok(())
        })
        .on_menu_event(|app, event| on_menu(app, event.id().as_ref()))
        .on_window_event(|window, event| match event {
            // Clicking away from the box closes it.
            WindowEvent::Focused(false) if window.label() == "capture" => {
                if now_ms().saturating_sub(OPENED_AT.load(Ordering::SeqCst)) > 400 {
                    close_capture(window.app_handle(), true);
                }
            }
            // Closing the main window closes Jot but keeps it running in the menu bar (see close_main).
            WindowEvent::CloseRequested { api, .. } if window.label() == "main" => {
                api.prevent_close();
                close_main(window.app_handle());
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            folder_path,
            read_folder,
            write_folder,
            reveal_folder,
            pick_folder,
            use_folder,
            list_spaces,
            forget_space,
            old_todos_folder,
            read_image,
            save_image,
            copy_into_folder,
            bring_in_images,
            drag_file,
            open_url,
            files::open_file,
            files::reveal_file,
            files::file_info,
            files::file_preview,
            files::save_attachment,
            files::pick_files,
            files::home_folder,
            show_capture,
            hide_capture,
            capture,
            show_scratch,
            hide_scratch,
            scratch_saved,
            alerts::schedule_alerts,
            alerts::test_alert
        ])
        .build(tauri::generate_context!())
        .expect("error while running Jot")
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            if let RunEvent::Reopen { .. } = event {
                show_main(app);
            }
            let _ = (app, event);
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_web_addresses_open() {
        assert!(web_url("https://github.com/a/b"));
        assert!(web_url("HTTP://x.com"));
        assert!(!web_url("file:///etc/passwd"));
        assert!(!web_url("/Applications/Calculator.app"));
        assert!(!web_url("https://x.com/a b"));
        assert!(!web_url("-a https://x.com"));
    }

    #[test]
    fn base64_round_trips() {
        for len in 0..40 {
            let bytes: Vec<u8> = (0..len).map(|i| (i * 37 + 11) as u8).collect();
            assert_eq!(unbase64(&base64(&bytes)).unwrap(), bytes);
        }
        assert_eq!(base64(b"Man"), "TWFu");
        assert_eq!(base64(b"Ma"), "TWE=");
    }

    #[test]
    fn images_stay_in_attachments() {
        let root = Path::new("/tmp/jot");
        assert!(image_path(root, "attachments/a.png").is_ok());
        assert!(image_path(root, "attachments/../notes/a.png").is_err());
        assert!(image_path(root, "notes/a.png").is_err());
        assert!(image_path(root, "attachments/a.md").is_err());
    }

    #[test]
    fn copying_a_folder_keeps_what_is_there() {
        let root = std::env::temp_dir().join(format!("jot-copy-{}", now_ms()));
        let (from, to) = (root.join("from"), root.join("to"));
        fs::create_dir_all(from.join("notes")).unwrap();
        fs::create_dir_all(from.join(".jot")).unwrap();
        fs::write(from.join("todos.md"), "# To-Dos\n").unwrap();
        fs::write(from.join("notes/a.md"), "a").unwrap();
        fs::write(from.join(".jot/app.json"), "{}").unwrap();
        fs::write(from.join(".DS_Store"), "x").unwrap();
        fs::create_dir_all(to.join("notes")).unwrap();
        fs::write(to.join("notes/a.md"), "mine").unwrap();
        assert!(has_jot_files(&from));
        assert!(!has_jot_files(&root));
        copy_tree(&from, &to).unwrap();
        assert_eq!(fs::read_to_string(to.join("notes/a.md")).unwrap(), "mine");
        assert!(to.join("todos.md").is_file() && to.join(".jot/app.json").is_file());
        assert!(!to.join(".DS_Store").exists());
        fs::remove_dir_all(root).unwrap();
    }

}
