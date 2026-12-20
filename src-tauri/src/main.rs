// Prevents additional console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

const DEFAULT_VERSION_ENDPOINT: &str =
    "https://universal-music.ai.studio/api/app/version";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DesktopAssetPayload {
    updated_at: Option<String>,
    release_key: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemoteVersionPayload {
    version: String,
    download_url: Option<String>,
    release_notes: Option<String>,
    desktop_release_key: Option<String>,
    desktop_asset: Option<DesktopAssetPayload>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LocalUpdateState {
    #[serde(default = "default_true")]
    auto_update_enabled: bool,
    #[serde(default)]
    last_installed_version: Option<String>,
    #[serde(default)]
    last_installed_release_key: Option<String>,
    #[serde(default)]
    last_attempted_release_key: Option<String>,
    #[serde(default)]
    last_attempt_unix: u64,
}

fn default_true() -> bool {
    true
}

impl Default for LocalUpdateState {
    fn default() -> Self {
        Self {
            auto_update_enabled: true,
            last_installed_version: None,
            last_installed_release_key: None,
            last_attempted_release_key: None,
            last_attempt_unix: 0,
        }
    }
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn update_state_path() -> PathBuf {
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        let dir = PathBuf::from(local_app_data).join("UniversalMusic");
        let _ = std::fs::create_dir_all(&dir);
        return dir.join("update-state.json");
    }
    if let Ok(home) = std::env::var("HOME") {
        let dir = PathBuf::from(home).join(".config").join("UniversalMusic");
        let _ = std::fs::create_dir_all(&dir);
        return dir.join("update-state.json");
    }
    std::env::temp_dir().join("universal-music-update-state.json")
}

fn load_update_state() -> LocalUpdateState {
    let path = update_state_path();
    std::fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str::<LocalUpdateState>(&raw).ok())
        .unwrap_or_default()
}

fn save_update_state(state: &LocalUpdateState) {
    let path = update_state_path();
    if let Ok(json) = serde_json::to_string_pretty(state) {
        let _ = std::fs::write(path, json);
    }
}

// Converts ISO-8601 UTC string ("YYYY-MM-DDTHH:MM:SSZ") to Unix seconds without extra crates.
fn parse_iso8601_utc(raw: &str) -> Option<u64> {
    let s = raw.trim();
    if s.len() < 19 {
        return None;
    }
    let b = s.as_bytes();
    if b[4] != b'-' || b[7] != b'-' || (b[10] != b'T' && b[10] != b' ') || b[13] != b':' || b[16] != b':' {
        return None;
    }
    let year: i64 = s[0..4].parse().ok()?;
    let month: u32 = s[5..7].parse().ok()?;
    let day: u32 = s[8..10].parse().ok()?;
    let hour: u64 = s[11..13].parse().ok()?;
    let min: u64 = s[14..16].parse().ok()?;
    let sec: u64 = s[17..19].parse().ok()?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) || hour > 23 || min > 59 || sec > 59 {
        return None;
    }
    // Howard Hinnant's civil-to-days algorithm
    let y = year - if month <= 2 { 1 } else { 0 };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let m = month as i64;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + day as i64 - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    if days < 0 {
        return None;
    }
    Some((days as u64) * 86_400 + hour * 3600 + min * 60 + sec)
}

fn current_exe_mtime_secs() -> Option<u64> {
    let exe = std::env::current_exe().ok()?;
    let modified = std::fs::metadata(exe).ok()?.modified().ok()?;
    modified.duration_since(UNIX_EPOCH).ok().map(|d| d.as_secs())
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
fn get_auto_update_enabled() -> bool {
    load_update_state().auto_update_enabled
}

#[tauri::command]
fn set_auto_update_enabled(enabled: bool) -> Result<(), String> {
    let mut state = load_update_state();
    state.auto_update_enabled = enabled;
    save_update_state(&state);
    Ok(())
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
fn find_companion_updater() -> Option<PathBuf> {
    let current_exe = std::env::current_exe().ok()?;
    let dir = current_exe.parent()?;
    let candidates = [
        dir.join("Universal-Music-Updater.exe"),
        dir.join("resources").join("Universal-Music-Updater.exe"),
    ];
    candidates.into_iter().find(|c| c.exists())
}

#[cfg(target_os = "windows")]
fn try_launch_companion_updater(
    app: &tauri::AppHandle,
    url: &str,
    apply_file: Option<&PathBuf>,
    silent: bool,
) -> bool {
    let Ok(current_exe) = std::env::current_exe() else {
        return false;
    };
    let Some(candidate) = find_companion_updater() else {
        return false;
    };
    let mut cmd = std::process::Command::new(&candidate);
    if let Some(file_path) = apply_file {
        cmd.args([
            "--apply-file",
            &file_path.to_string_lossy(),
            "--relaunch",
            &current_exe.to_string_lossy(),
        ]);
    } else {
        cmd.args([
            "--url",
            url,
            "--relaunch",
            &current_exe.to_string_lossy(),
        ]);
    }
    if silent {
        cmd.arg("--silent");
    }
    if cmd.spawn().is_ok() {
        let app_to_exit = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(450));
            app_to_exit.exit(0);
        });
        return true;
    }
    false
}

async fn download_verified_installer(cleaned: &str) -> Result<PathBuf, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(180))
        .user_agent("UniversalMusic-Updater/1.0")
        .build()
        .map_err(|e| format!("Updater-Client fehlgeschlagen: {e}"))?;

    let resp = client
        .get(cleaned)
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

    Ok(installer_path)
}

#[tauri::command]
async fn download_and_run_update(
    app: tauri::AppHandle,
    url: String,
    release_key: Option<String>,
    silent: Option<bool>,
) -> Result<String, String> {
    let cleaned = url.trim().to_string();
    if !is_allowed_update_url(&cleaned) {
        return Err("Download-Quelle nicht erlaubt.".to_string());
    }

    let is_silent = silent.unwrap_or(false);

    if let Some(ref key) = release_key {
        let mut state = load_update_state();
        state.last_attempted_release_key = Some(key.clone());
        state.last_attempt_unix = now_unix_secs();
        save_update_state(&state);
    }

    // For manual interactive updates, hand straight to the companion updater if bundled
    #[cfg(target_os = "windows")]
    if !is_silent && try_launch_companion_updater(&app, &cleaned, None, false) {
        if let Some(key) = release_key {
            let mut state = load_update_state();
            state.last_installed_release_key = Some(key);
            save_update_state(&state);
        }
        return Ok("updater-exe".to_string());
    }

    let installer_path = download_verified_installer(&cleaned).await?;

    if let Some(key) = release_key {
        let mut state = load_update_state();
        state.last_installed_release_key = Some(key);
        save_update_state(&state);
    }

    #[cfg(target_os = "windows")]
    {
        if try_launch_companion_updater(&app, &cleaned, Some(&installer_path), is_silent) {
            return Ok("updater-exe".to_string());
        }

        let mut cmd = std::process::Command::new(&installer_path);
        if is_silent {
            cmd.arg("/S");
        }
        cmd.spawn()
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
    let base_endpoint = option_env!("APP_UPDATE_URL").unwrap_or(DEFAULT_VERSION_ENDPOINT);
    let endpoint = format!("{base_endpoint}?t={}", now_unix_secs());

    let client = match reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .user_agent(format!("UniversalMusic/{current_version}"))
        .build()
    {
        Ok(c) => c,
        Err(_) => return,
    };

    let resp = match client.get(&endpoint).send().await {
        Ok(r) if r.status().is_success() => r,
        _ => return,
    };

    let payload = match resp.json::<RemoteVersionPayload>().await {
        Ok(p) => p,
        Err(_) => return,
    };

    let Some(download_url) = payload.download_url.filter(|u| is_allowed_update_url(u)) else {
        return;
    };

    let remote_release_key = payload
        .desktop_release_key
        .or_else(|| payload.desktop_asset.as_ref().and_then(|a| a.release_key.clone()));
    let remote_asset_ts = payload
        .desktop_asset
        .as_ref()
        .and_then(|a| a.updated_at.as_deref())
        .and_then(parse_iso8601_utc);

    let mut state = load_update_state();
    let newer_semver = is_newer_version(&payload.version, &current_version);
    let same_semver = parse_semver(&payload.version) == parse_semver(&current_version);

    let mut same_version_hotfix = false;
    if same_semver {
        if let Some(ref key) = remote_release_key {
            match state.last_installed_release_key.as_deref() {
                Some(installed_key) => {
                    if installed_key != key {
                        same_version_hotfix = true;
                    }
                }
                None => {
                    // First launch after installing: only treat as hotfix if the GitHub asset
                    // is strictly newer than our own exe mtime (+120s grace window).
                    if let (Some(asset_ts), Some(exe_ts)) = (remote_asset_ts, current_exe_mtime_secs()) {
                        if asset_ts > exe_ts.saturating_add(120) {
                            same_version_hotfix = true;
                        } else {
                            state.last_installed_version = Some(current_version.clone());
                            state.last_installed_release_key = Some(key.clone());
                            save_update_state(&state);
                        }
                    } else {
                        state.last_installed_version = Some(current_version.clone());
                        state.last_installed_release_key = Some(key.clone());
                        save_update_state(&state);
                    }
                }
            }
        }
    }

    if !newer_semver && !same_version_hotfix {
        return;
    }

    // Cooldown guard: avoid retrying a broken network download in a tight loop
    if let Some(ref key) = remote_release_key {
        if state.last_attempted_release_key.as_deref() == Some(key.as_str())
            && now_unix_secs().saturating_sub(state.last_attempt_unix) < 600
        {
            return;
        }
    }

    if state.auto_update_enabled {
        // Silent background download + install + relaunch (no browser, no blocking prompt)
        let _ = download_and_run_update(app, download_url, remote_release_key, Some(true)).await;
        return;
    }

    let notes = payload
        .release_notes
        .filter(|n| !n.trim().is_empty())
        .map(|n| format!("\n\nHinweise: {n}"))
        .unwrap_or_default();

    let message = if same_version_hotfix {
        format!(
            "Für Universal Music v{current_version} gibt es eine aktualisierte Version (kleine Verbesserungen/Einstellungen).{notes}\n\nMöchtest du das Update jetzt im Hintergrund installieren?"
        )
    } else {
        format!(
            "Eine neue Version von Universal Music (v{}) ist verfügbar (installiert: v{}).{notes}\n\nMöchtest du das Update jetzt automatisch herunterladen und installieren?",
            payload.version, current_version
        )
    };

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
                let key = remote_release_key.clone();
                tauri::async_runtime::spawn(async move {
                    if download_and_run_update(handle.clone(), url.clone(), key, Some(true))
                        .await
                        .is_err()
                    {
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
            download_and_run_update,
            get_auto_update_enabled,
            set_auto_update_enabled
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
