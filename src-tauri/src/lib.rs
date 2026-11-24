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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            folder_path,
            read_folder,
            write_folder,
            reveal_folder,
            old_todos_folder,
            read_image,
            save_image,
            copy_into_folder,
            open_url
        ])
        .run(tauri::generate_context!())
        .expect("error while running Jot");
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
}
