//! Open a project's folder in the system's file manager (design §3.4 "Your files", §3.10).
//!
//! The UI's **Open folder** calls `invoke("open_folder", { path })` with the folder the daemon
//! names on the project card. The command opens only an absolute path to an existing folder:
//! a file, a relative path or a missing one is refused, so the webview can ask the file manager
//! to show a folder and never to run or open a file.
//!
//! New project's **Choose folder** calls `invoke("choose_folder")` (ADR 0132): the system's own
//! folder window over the main window. The page gets the path of the folder the person picked
//! there and nothing else; closed without a choice, nothing.

use std::path::{Path, PathBuf};

use tauri::{AppHandle, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, FilePath};
use tauri_plugin_opener::OpenerExt;

/// The folder `open_folder` may open, or why not, in words the UI shows.
pub fn folder_to_open(path: &str) -> Result<PathBuf, String> {
    let p = Path::new(path);
    if path.trim().is_empty() || !p.is_absolute() {
        return Err("that is not a full path to a folder".to_string());
    }
    match std::fs::metadata(p) {
        Ok(meta) if meta.is_dir() => Ok(p.to_path_buf()),
        Ok(_) => Err("that is a file, not a folder".to_string()),
        Err(_) => Err("that folder does not exist (yet)".to_string()),
    }
}

/// Start of the shell log line written each time a folder is handed to the file manager;
/// the CI window check (`scripts/desktop-window-check.mjs`) asserts on it.
pub const HANDED_TO_FILE_MANAGER: &str = "handed to the file manager";

/// The shell log line for a folder handed to the file manager.
pub fn handed_to_file_manager_line(folder: &Path) -> String {
    format!("{HANDED_TO_FILE_MANAGER}: {}", folder.display())
}

/// `invoke("open_folder", { path })`: the folder in the system's file manager.
#[tauri::command]
pub fn open_folder(app: AppHandle, path: String) -> Result<(), String> {
    let folder = folder_to_open(&path).inspect_err(|why| {
        log::warn!("open folder refused: {why}");
    })?;
    app.opener()
        .open_path(folder.to_string_lossy(), None::<&str>)
        .map_err(|e| {
            log::warn!("could not open folder {}: {e}", folder.display());
            "the file manager did not open it".to_string()
        })?;
    log::info!("{}", handed_to_file_manager_line(&folder));
    Ok(())
}

/// The path the page gets for what the folder window answered: a folder that exists, or nothing
/// when the window was closed.
fn chosen_folder(picked: Option<FilePath>) -> Result<Option<String>, String> {
    let Some(picked) = picked else {
        return Ok(None);
    };
    let path = picked
        .into_path()
        .map_err(|_| "that is not a folder on this computer".to_string())?;
    let text = path
        .to_str()
        .ok_or_else(|| "that folder's name cannot be read as text".to_string())?;
    folder_to_open(text).map(|_| Some(text.to_string()))
}

/// `invoke("choose_folder")`: the folder the person picks in the system's folder window. Async,
/// so the wait for the person is not on the thread that draws the windows.
#[tauri::command]
pub async fn choose_folder(
    app: AppHandle,
    window: WebviewWindow,
) -> Result<Option<String>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_parent(&window)
        .set_title("Choose the project's folder")
        .pick_folder(move |picked| {
            let _ = tx.send(picked);
        });
    let picked = rx
        .await
        .map_err(|_| "the folder window did not open".to_string())?;
    chosen_folder(picked).inspect_err(|why| log::warn!("choose folder refused: {why}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("fr-folder-test-{name}-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).expect("create the test folder");
        dir
    }

    #[test]
    fn opens_an_existing_folder_with_spaces_and_non_ascii_letters() {
        let dir = temp("ok").join("Projekt Zürich");
        std::fs::create_dir_all(&dir).expect("create");
        assert_eq!(folder_to_open(dir.to_str().expect("utf8")), Ok(dir.clone()));
        let _ = std::fs::remove_dir_all(dir.parent().expect("parent"));
    }

    /// The CI window check asserts on this line: the folder exactly as it was opened.
    #[test]
    fn a_hand_off_to_the_file_manager_names_the_folder() {
        let dir = temp("logged").join("Projekt Zürich");
        assert_eq!(
            handed_to_file_manager_line(&dir),
            format!("handed to the file manager: {}", dir.display())
        );
        let _ = std::fs::remove_dir_all(dir.parent().expect("parent"));
    }

    #[test]
    fn a_chosen_folder_is_its_full_path_and_a_closed_window_is_nothing() {
        let dir = temp("chosen").join("Meine Website");
        std::fs::create_dir_all(&dir).expect("create");
        let full = dir.to_str().expect("utf8").to_string();
        assert_eq!(chosen_folder(None), Ok(None));
        assert_eq!(
            chosen_folder(Some(FilePath::Path(dir.clone()))),
            Ok(Some(full))
        );
        let file = dir.join("index.html");
        std::fs::write(&file, "<h1>x</h1>").expect("write");
        assert!(chosen_folder(Some(FilePath::Path(file))).is_err());
        let _ = std::fs::remove_dir_all(dir.parent().expect("parent"));
    }

    #[test]
    fn refuses_a_file_a_relative_path_an_empty_one_and_a_missing_folder() {
        let dir = temp("refuse");
        let file = dir.join("index.html");
        std::fs::write(&file, "<h1>x</h1>").expect("write");
        assert_eq!(
            folder_to_open(file.to_str().expect("utf8")),
            Err("that is a file, not a folder".to_string())
        );
        assert!(folder_to_open("workspace").is_err());
        assert!(folder_to_open("").is_err());
        assert_eq!(
            folder_to_open(dir.join("gone").to_str().expect("utf8")),
            Err("that folder does not exist (yet)".to_string())
        );
        let _ = std::fs::remove_dir_all(&dir);
    }
}
