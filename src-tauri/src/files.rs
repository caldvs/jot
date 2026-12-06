//! Files a note links to (a PDF, a Word document…), which may live anywhere on this Mac (see src/fileLinks.ts).
//! A path is `~/…` (from the home folder), `/…` (a full path) or relative to the Jot folder (`attachments/x.pdf`,
//! or `../Property/x.pdf` for one beside it). Jot only opens documents, pictures, sound and video this way:
//! never an app, a script or an installer, so a note can't start a program.

use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;

/// What a note may open (the same list as OPENABLE in fileLinks.ts). Plain folders open in Finder.
const OPENABLE: [&str; 41] = [
    "pdf", "doc", "docx", "pages", "odt", "rtf", "rtfd", "xls", "xlsx", "numbers", "ods", "csv", "tsv", "ppt", "pptx", "key", "odp", "txt",
    "json", "xml", "yaml", "yml", "log", "png", "jpg", "jpeg", "gif", "webp", "heic", "tif", "tiff", "svg", "mp3", "m4a", "wav", "aiff",
    "aac", "mov", "mp4", "m4v", "zip",
];

fn home() -> Result<PathBuf, String> {
    std::env::var("HOME").map(PathBuf::from).map_err(|e| e.to_string())
}

/// The full path for a link's path, with "." and ".." folded out.
fn resolve(path: &str) -> Result<PathBuf, String> {
    let raw = if let Some(rest) = path.strip_prefix("~/") {
        home()?.join(rest)
    } else if path.starts_with('/') {
        PathBuf::from(path)
    } else {
        super::folder()?.join(path)
    };
    let mut out = PathBuf::new();
    for c in raw.components() {
        match c {
            Component::ParentDir => {
                out.pop();
            }
            Component::CurDir => {}
            other => out.push(other),
        }
    }
    Ok(out)
}

fn ext(p: &Path) -> String {
    p.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase()
}

/// A document Jot will open, or a plain folder (not an app or other bundle, which have an extension).
fn openable(p: &Path) -> bool {
    if p.is_dir() {
        return ext(p).is_empty();
    }
    OPENABLE.contains(&ext(p).as_str())
}

fn checked(path: &str) -> Result<PathBuf, String> {
    let p = resolve(path)?;
    if !p.exists() {
        return Err(format!("Can't find {}", p.display()));
    }
    if !openable(&p) {
        return Err("Jot only opens documents, pictures and folders from a note".into());
    }
    Ok(p)
}

/// Opens a linked file in its own app (a PDF in Preview, say), or a folder in Finder.
#[tauri::command]
pub fn open_file(path: String) -> Result<(), String> {
    let p = checked(&path)?;
    std::process::Command::new("open").arg(&p).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

/// Shows a linked file in Finder, selected.
#[tauri::command]
pub fn reveal_file(path: String) -> Result<(), String> {
    let p = resolve(&path)?;
    if !p.exists() {
        return Err(format!("Can't find {}", p.display()));
    }
    std::process::Command::new("open").arg("-R").arg(&p).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInfo {
    /// The full path.
    path: String,
    exists: bool,
    dir: bool,
    size: u64,
    /// Last changed, in ms.
    modified: u64,
}

/// Whether a linked file is there, and its size and date (for the chip).
#[tauri::command]
pub fn file_info(path: String) -> Result<FileInfo, String> {
    let p = resolve(&path)?;
    let meta = fs::metadata(&p).ok();
    Ok(FileInfo {
        path: p.to_string_lossy().into_owned(),
        exists: meta.is_some(),
        dir: meta.as_ref().is_some_and(|m| m.is_dir()),
        size: meta.as_ref().map_or(0, |m| m.len()),
        modified: meta
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_millis() as u64),
    })
}

/// A small picture of a linked file (a PDF's first page, say), made by Quick Look, as a data: URL. None if Quick
/// Look can't draw one.
#[tauri::command]
pub async fn file_preview(path: String, size: u32) -> Result<Option<String>, String> {
    let p = checked(&path)?;
    if p.is_dir() {
        return Ok(None);
    }
    let out = std::env::temp_dir().join(format!("jot-preview-{}", super::now_ms()));
    fs::create_dir_all(&out).map_err(|e| e.to_string())?;
    let ran = std::process::Command::new("qlmanage")
        .args(["-t", "-s", &size.clamp(32, 800).to_string(), "-o"])
        .arg(&out)
        .arg(&p)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status();
    let png = fs::read_dir(&out).ok().and_then(|mut d| d.find_map(|e| e.ok().map(|e| e.path())));
    let data = match (ran, png) {
        (Ok(s), Some(png)) if s.success() => fs::read(png).ok(),
        _ => None,
    };
    let _ = fs::remove_dir_all(&out);
    Ok(data.map(|b| format!("data:image/png;base64,{}", super::base64(&b))))
}

/// Saves a dropped file into attachments/, under its own name (numbered if that's taken). Returns its path there.
#[tauri::command]
pub fn save_attachment(name: String, data: String) -> Result<String, String> {
    let dir = super::folder()?.join("attachments");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = unique_in(&dir, &safe_name(&name));
    fs::write(&file, super::unbase64(&data)?).map_err(|e| format!("Couldn't save {name}: {e}"))?;
    Ok(format!("attachments/{}", file.file_name().unwrap().to_string_lossy()))
}

/// A file name with nothing that would make it a path.
pub fn safe_name(name: &str) -> String {
    let s: String = name.chars().map(|c| if c == '/' || c == ':' || c.is_control() { '-' } else { c }).collect();
    let s = s.trim().trim_start_matches('.').to_string();
    if s.is_empty() { "File".into() } else { s }
}

/// `name`, or "name 2.pdf", "name 3.pdf"… if it's taken.
fn unique_in(dir: &Path, name: &str) -> PathBuf {
    let p = Path::new(name);
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or(name).to_string();
    let dot = p.extension().and_then(|e| e.to_str()).map(|e| format!(".{e}")).unwrap_or_default();
    let mut file = dir.join(name);
    let mut i = 2;
    while file.exists() {
        file = dir.join(format!("{stem} {i}{dot}"));
        i += 1;
    }
    file
}

/// The Mac's file picker, for linking files where they are. Their full paths; empty if you cancel.
#[tauri::command]
pub async fn pick_files(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let start = home()?.join("Documents");
    let Some(picked) = app.dialog().file().set_title("Link a file").set_directory(start).blocking_pick_files() else {
        return Ok(vec![]);
    };
    Ok(picked.into_iter().filter_map(|f| f.into_path().ok()).map(|p| p.to_string_lossy().into_owned()).collect())
}

/// The home folder, for writing links as `~/…`.
#[tauri::command]
pub fn home_folder() -> Result<String, String> {
    Ok(home()?.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folds_dots() {
        std::env::set_var("HOME", "/Users/me");
        assert_eq!(resolve("~/Documents/Jot/../Property/./a.pdf").unwrap(), PathBuf::from("/Users/me/Documents/Property/a.pdf"));
        assert_eq!(resolve("/a/b/../c.pdf").unwrap(), PathBuf::from("/a/c.pdf"));
    }

    #[test]
    fn never_opens_apps() {
        assert!(!openable(Path::new("/System/Applications/Calculator.app")));
        assert!(!openable(Path::new("/tmp/x.command")));
        assert!(openable(Path::new("/tmp/x.pdf")));
    }

    #[test]
    fn names_are_never_paths() {
        assert_eq!(safe_name("../a:b.pdf"), "-a-b.pdf");
    }
}
