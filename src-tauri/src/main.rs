// Prevents additional console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Deserialize;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

const DEFAULT_VERSION_ENDPOINT: &str =
    "https://universal-music.ai.studio/api/app/version";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemoteVersionPayload {
    version: String,
    download_url: Option<String>,
    release_notes: Option<String>,
}

fn parse_semver(raw: &str) -> (u64, u64, u64) {
    let cleaned = raw.trim().trim_start_matches('v').trim_start_matches('V');
    let mut parts = cleaned.split(['.', '-', '+']);
    let major = parts.next().and_then(|p| p.parse::<u64>().ok()).unwrap_or(0);
    let minor = parts.next().and_then(|p| p.parse::<u64>().ok()).unwrap_or(0);
    let patch = parts.next().and_then(|p| p.parse::<u64>().ok()).unwrap_or(0);
    (major, minor, patch)
}

fn is_newer_version(remote: &str, current: &str) -> bool {
    parse_semver(remote) > parse_semver(current)
}

#[tauri::command]
async fn fetch_itunes_json(
    term: String,
    country: String,
    entity: String,
    limit: u32,
) -> Result<String, String> {
    let allowed_entity = match entity.as_str() {
        "song" | "album" | "musicArtist" => entity.as_str(),
        _ => "song",
    };
    let safe_country = if country.len() == 2 && country.chars().all(|c| c.is_ascii_alphabetic()) {
        country.to_ascii_uppercase()
    } else {
        "DE".to_string()
    };
    let safe_limit = limit.clamp(1, 50);
    let limit_str = safe_limit.to_string();

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .user_agent("UniversalMusic/1.0")
        .build()
        .map_err(|e| e.to_string())?;

    let resp = client
        .get("https://itunes.apple.com/search")
        .query(&[
            ("term", term.as_str()),
            ("country", safe_country.as_str()),
            ("media", "music"),
            ("entity", allowed_entity),
            ("limit", limit_str.as_str()),
        ])
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }

    resp.text().await.map_err(|e| e.to_string())
}

fn is_allowed_update_url(raw: &str) -> bool {
    let trimmed = raw.trim();
    if !trimmed.starts_with("https://") {
        return false;
    }
    let without_scheme = &trimmed["https://".len()..];
    let host_part = without_scheme
        .split(['/', '?', '#'])
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    let host = host_part.split(':').next().unwrap_or("");
    matches!(
        host,
        "github.com"
            | "objects.githubusercontent.com"
            | "release-assets.githubusercontent.com"
            | "raw.githubusercontent.com"
            | "universal-music.ai.studio"
    )
}

#[tauri::command]
fn open_external_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("Only https URLs are allowed".to_string());
    }
    app.opener()
        .open_url(&url, None::<&str>)
        .map_err(|e| e.to_string())
}

#[cfg(target_os = "windows")]
fn try_launch_companion_updater(app: &tauri::AppHandle, url: &str) -> bool {
    let Ok(current_exe) = std::env::current_exe() else {
        return false;
    };
    let Some(dir) = current_exe.parent() else {
        return false;
    };
    let candidates = [
        dir.join("Universal-Music-Updater.exe"),
        dir.join("resources").join("Universal-Music-Updater.exe"),
    ];
    for candidate in candidates {
        if candidate.exists() {
            let spawned = std::process::Command::new(&candidate)
                .args([
                    "--url",
                    url,
                    "--relaunch",
                    &current_exe.to_string_lossy(),
                ])
                .spawn();
            if spawned.is_ok() {
                let app_to_exit = app.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(450));
                    app_to_exit.exit(0);
                });
                return true;
            }
        }
    }
    false
}

#[tauri::command]
async fn download_and_run_update(app: tauri::AppHandle, url: String) -> Result<String, String> {
    let cleaned = url.trim().to_string();
    if !is_allowed_update_url(&cleaned) {
        return Err("Download-Quelle nicht erlaubt.".to_string());
    }

    #[cfg(target_os = "windows")]
    if try_launch_companion_updater(&app, &cleaned) {
        return Ok("updater-exe".to_string());
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .user_agent("UniversalMusic-Updater/1.0")
        .build()
        .map_err(|e| format!("Updater-Client fehlgeschlagen: {e}"))?;

    let resp = client
        .get(&cleaned)
        .send()
        .await
        .map_err(|e| format!("Download fehlgeschlagen: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Download antwortet mit HTTP {}", resp.status()));
    }

    let final_url = resp.url().as_str().to_string();
    if !is_allowed_update_url(&final_url) {
        return Err("Weiterleitung auf nicht erlaubte Domain blockiert.".to_string());
    }

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Fehler beim Lesen des Setups: {e}"))?;

    // Reject HTML error pages or oversized files; require Windows PE 'MZ' header
    if bytes.len() < 500_000 || bytes.len() > 300_000_000 {
        return Err(format!("Ungültige Dateigröße ({} Bytes).", bytes.len()));
    }
    if !bytes.starts_with(b"MZ") {
        return Err("Heruntergeladene Datei ist keine gültige Windows-Setup.exe.".to_string());
    }

    let installer_path = std::env::temp_dir().join("Universal-Music-Setup.exe");
    std::fs::write(&installer_path, &bytes)
        .map_err(|e| format!("Setup konnte nicht gespeichert werden: {e}"))?;

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new(&installer_path)
            .spawn()
            .map_err(|e| format!("Setup konnte nicht gestartet werden: {e}"))?;

        let app_to_exit = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(600));
            app_to_exit.exit(0);
        });
        return Ok(installer_path.to_string_lossy().to_string());
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        Err("Direkte Setup-Ausführung wird nur unter Windows unterstützt.".to_string())
    }
}

async fn check_for_desktop_update(app: tauri::AppHandle) {
    let current_version = app.package_info().version.to_string();
    let endpoint = option_env!("APP_UPDATE_URL").unwrap_or(DEFAULT_VERSION_ENDPOINT);

    let client = match reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .user_agent(format!("UniversalMusic/{current_version}"))
        .build()
    {
        Ok(c) => c,
        Err(_) => return,
    };

    let resp = match client.get(endpoint).send().await {
        Ok(r) if r.status().is_success() => r,
        _ => return,
    };

    let payload = match resp.json::<RemoteVersionPayload>().await {
        Ok(p) => p,
        Err(_) => return,
    };

    if !is_newer_version(&payload.version, &current_version) {
        return;
    }

    let Some(download_url) = payload.download_url.filter(|u| is_allowed_update_url(u)) else {
        return;
    };

    let notes = payload
        .release_notes
        .filter(|n| !n.trim().is_empty())
        .map(|n| format!("\n\nHinweise: {n}"))
        .unwrap_or_default();

    let message = format!(
        "Eine neue Version von Universal Music (v{}) ist verfügbar (installiert: v{}).{notes}\n\nMöchtest du das Update jetzt automatisch herunterladen und installieren?",
        payload.version, current_version
    );

    let app_for_update = app.clone();
    app.dialog()
        .message(message)
        .title("Universal Music – Update verfügbar")
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Update installieren".to_string(),
            "Später".to_string(),
        ))
        .show(move |accepted| {
            if accepted {
                let handle = app_for_update.clone();
                let url = download_url.clone();
                tauri::async_runtime::spawn(async move {
                    if download_and_run_update(handle.clone(), url.clone()).await.is_err() {
                        let _ = handle.opener().open_url(&url, None::<&str>);
                    }
                });
            }
        });
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            fetch_itunes_json,
            open_external_url,
            download_and_run_update
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                check_for_desktop_update(handle).await;
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Universal Music desktop application");
}
