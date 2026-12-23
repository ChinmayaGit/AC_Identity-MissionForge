mod project;
mod world;

use project::{Project, RecentProject};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

fn recent_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("recent.json"))
}

/// Best effort: a failing recent list must not turn a successful save/open into an error.
fn remember(app: &AppHandle, dir: &Path, p: &Project) {
    let r = recent_file(app).and_then(|f| {
        project::save_recent(&f, &project::push_recent(project::load_recent(&f), project::recent_entry(dir, p)))
    });
    if let Err(e) = r {
        eprintln!("could not update recent projects: {e}");
    }
}

#[tauri::command]
async fn create_project(app: AppHandle, path: String, name: String) -> Result<Project, String> {
    let dir = PathBuf::from(&path);
    let p = project::create_project(&dir, &name)?;
    remember(&app, &dir, &p);
    Ok(p)
}

#[tauri::command]
async fn open_project(app: AppHandle, path: String) -> Result<Project, String> {
    let dir = PathBuf::from(&path);
    match project::open_project(&dir) {
        Ok(p) => {
            remember(&app, &dir, &p);
            Ok(p)
        }
        Err(e) => {
            // Drop a recent entry that no longer opens, so the welcome list doesn't keep failing.
            if let Ok(f) = recent_file(&app) {
                let _ = project::save_recent(&f, &project::remove_recent(project::load_recent(&f), &path));
            }
            Err(e)
        }
    }
}

#[tauri::command]
async fn save_project(app: AppHandle, path: String, project: Project) -> Result<(), String> {
    let dir = PathBuf::from(&path);
    project::save_project(&dir, &project)?;
    remember(&app, &dir, &project);
    Ok(())
}

/// Writes an exported mission file at a path the user picked in the save dialog.
#[tauri::command]
async fn export_file(path: String, contents: String) -> Result<(), String> {
    project::write_export(Path::new(&path), &contents)
}

fn worlds_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("worlds"))
}

#[tauri::command]
async fn world_scenes(app: AppHandle) -> Result<Vec<String>, String> {
    Ok(world::list_worlds(&worlds_dir(&app)?))
}

/// Raw .glb bytes (binary IPC response, no JSON encoding of ~12 MB).
#[tauri::command]
async fn world_file(app: AppHandle, scene: String) -> Result<tauri::ipc::Response, String> {
    Ok(tauri::ipc::Response::new(world::read_world(&worlds_dir(&app)?, &scene)?))
}

#[tauri::command]
fn validate_mission(mission: serde_json::Value) -> Vec<String> {
    match mission_engine::parse_mission(&mission.to_string()) {
        Ok(_) => vec![],
        Err(e) => e.split("; ").map(String::from).collect(),
    }
}

#[tauri::command]
async fn recent_projects(app: AppHandle) -> Result<Vec<RecentProject>, String> {
    Ok(project::load_recent(&recent_file(&app)?))
}

#[cfg(target_os = "macos")]
fn mac_menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem as P, Submenu};
    let quit = MenuItem::with_id(app, "quit", "Quit MissionForge", true, Some("CmdOrCtrl+Q"))?;
    let app_menu = Submenu::with_items(app, "MissionForge", true, &[
        &P::about(app, None, None)?, &P::separator(app)?, &P::hide(app, None)?, &P::hide_others(app, None)?,
        &P::separator(app)?, &quit,
    ])?;
    let edit = Submenu::with_items(app, "Edit", true, &[
        &P::undo(app, None)?, &P::redo(app, None)?, &P::separator(app)?,
        &P::cut(app, None)?, &P::copy(app, None)?, &P::paste(app, None)?, &P::select_all(app, None)?,
    ])?;
    let window = Submenu::with_items(app, "Window", true, &[&P::minimize(app, None)?, &P::close_window(app, None)?])?;
    Menu::with_items(app, &[&app_menu, &edit, &window])
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            #[cfg(target_os = "macos")]
            app.set_menu(mac_menu(app.handle())?)?;
            #[cfg(not(target_os = "macos"))]
            let _ = app; // the menu is macOS-only; keeps clippy -D warnings green on Linux/Windows
            Ok(())
        })
        .on_menu_event(|app, e| {
            // Cmd+Q goes through the window close request, so the unsaved-changes guard runs.
            if e.id() == "quit"
                && let Some(w) = app.get_webview_window("main")
            {
                let _ = w.close();
            }
        })
        .invoke_handler(tauri::generate_handler![create_project, open_project, save_project, recent_projects, validate_mission, export_file, world_scenes, world_file])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
