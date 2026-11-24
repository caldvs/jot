//! Jot keeps its data as markdown files in a folder (see src/format.ts for the layout).
//! This side only reads and writes that folder, and reads the old Todos app's folder for importing.

use std::fs;
use std::path::{Component, Path, PathBuf};

/// The folder: $JOT_FOLDER if set; in a dev build, jot/dev-folder (shared with the browser at localhost:5181);
/// otherwise ~/Documents/Jot.
fn folder() -> Result<PathBuf, String> {
    let dir = match std::env::var("JOT_FOLDER") {
        Ok(p) if !p.is_empty() => PathBuf::from(p),
        _ if cfg!(debug_assertions) => Path::new(env!("CARGO_MANIFEST_DIR")).join("../dev-folder"),
        _ => PathBuf::from(std::env::var("HOME").map_err(|e| e.to_string())?).join("Documents").join("Jot"),
    };
    fs::create_dir_all(&dir).map_err(|e| format!("Couldn't create {}: {e}", dir.display()))?;
    Ok(dir)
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

#[tauri::command]
fn reveal_folder() -> Result<(), String> {
    std::process::Command::new("open").arg(folder()?).spawn().map_err(|e| e.to_string())?;
    Ok(())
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![folder_path, read_folder, write_folder, reveal_folder, old_todos_folder])
        .run(tauri::generate_context!())
        .expect("error while running Jot");
}
