// Standalone companion updater bundled alongside Universal Music.exe inside Setup.exe.
// Downloads Universal-Music-Setup.exe directly without opening a web browser,
// validates host + file size + PE header, runs the installer (preserving all user data & logins),
// and relaunches Universal Music.exe afterwards.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

const DEFAULT_UPDATE_URL: &str =
    "https://github.com/helluvaboss2663-web/Universal-Music/releases/latest/download/Universal-Music-Setup.exe";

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

fn parse_arg(args: &[String], flag: &str) -> Option<String> {
    let mut iter = args.iter();
    while let Some(item) = iter.next() {
        if item == flag {
            return iter.next().cloned();
        }
    }
    None
}

fn pause_on_error() {
    eprintln!("\nDruecke Enter, um dieses Fenster zu schliessen...");
    let mut dummy = String::new();
    let _ = std::io::stdin().read_line(&mut dummy);
}

fn find_main_exe(explicit: Option<String>) -> Option<PathBuf> {
    if let Some(p) = explicit {
        let path = PathBuf::from(p);
        if path.exists() {
            return Some(path);
        }
    }
    if let Ok(current_exe) = std::env::current_exe() {
        let mut search_dirs = Vec::new();
        if let Some(dir) = current_exe.parent() {
            search_dirs.push(dir.to_path_buf());
            if let Some(parent) = dir.parent() {
                search_dirs.push(parent.to_path_buf());
            }
        }
        for dir in search_dirs {
            for name in ["Universal Music.exe", "universal-music.exe"] {
                let candidate = dir.join(name);
                if candidate.exists() {
                    return Some(candidate);
                }
            }
        }
    }
    None
}

fn run() -> Result<(), String> {
    let args: Vec<String> = std::env::args().collect();
    let download_url = parse_arg(&args, "--url").unwrap_or_else(|| DEFAULT_UPDATE_URL.to_string());
    let relaunch_arg = parse_arg(&args, "--relaunch");

    if !is_allowed_update_url(&download_url) {
        return Err("Update-Quelle ist nicht freigegeben (nur HTTPS GitHub / Universal Music).".to_string());
    }

    println!("==========================================");
    println!("  Universal Music – Desktop Updater");
    println!("==========================================");
    println!("Lade neue Version herunter...");
    println!("(Alle Anmeldungen, Verknuepfungen und Einstellungen bleiben erhalten.)\n");

    // Wait briefly so Universal Music.exe can finish exiting cleanly
    std::thread::sleep(Duration::from_millis(900));

    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(180))
        .user_agent("UniversalMusic-Updater/1.0")
        .build()
        .map_err(|e| format!("Updater-Client fehlgeschlagen: {e}"))?;

    let mut resp = client
        .get(&download_url)
        .send()
        .map_err(|e| format!("Download fehlgeschlagen: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Server antwortet mit HTTP {}", resp.status()));
    }

    let final_url = resp.url().as_str().to_string();
    if !is_allowed_update_url(&final_url) {
        return Err("Weiterleitung auf eine nicht erlaubte Domain wurde blockiert.".to_string());
    }

    let total_bytes = resp.content_length().unwrap_or(0);
    let installer_path = std::env::temp_dir().join("Universal-Music-Setup.exe");
    let mut file = std::fs::File::create(&installer_path)
        .map_err(|e| format!("Temporäre Setup-Datei konnte nicht erstellt werden: {e}"))?;

    let mut buf = [0u8; 64 * 1024];
    let mut downloaded: u64 = 0;
    let mut first_two = [0u8; 2];
    let mut captured_magic = 0usize;
    let mut last_pct: u64 = 101;

    loop {
        let n = resp
            .read(&mut buf)
            .map_err(|e| format!("Fehler beim Herunterladen: {e}"))?;
        if n == 0 {
            break;
        }
        if captured_magic < 2 {
            let need = 2 - captured_magic;
            let take = need.min(n);
            first_two[captured_magic..captured_magic + take].copy_from_slice(&buf[..take]);
            captured_magic += take;
        }
        downloaded += n as u64;
        if downloaded > 300_000_000 {
            let _ = std::fs::remove_file(&installer_path);
            return Err("Heruntergeladene Datei ist unerwartet groß (>300 MB).".to_string());
        }
        file.write_all(&buf[..n])
            .map_err(|e| format!("Fehler beim Schreiben der Setup-Datei: {e}"))?;

        if total_bytes > 0 {
            let pct = (downloaded * 100 / total_bytes).min(100);
            if pct != last_pct && (pct % 5 == 0 || pct == 100) {
                last_pct = pct;
                print!(
                    "\rFortschritt: {pct}% ({:.1} MB / {:.1} MB)   ",
                    downloaded as f64 / 1_048_576.0,
                    total_bytes as f64 / 1_048_576.0
                );
                let _ = std::io::stdout().flush();
            }
        }
    }
    drop(file);
    println!();

    if downloaded < 500_000 {
        let _ = std::fs::remove_file(&installer_path);
        return Err(format!("Heruntergeladene Datei ist zu klein ({downloaded} Bytes)."));
    }
    if first_two != *b"MZ" {
        let _ = std::fs::remove_file(&installer_path);
        return Err("Datei ist keine gültige Windows-Setup.exe.".to_string());
    }

    println!("\nStarte Installation (bitte warten)...");
    let status = Command::new(&installer_path)
        .arg("/S")
        .status()
        .map_err(|e| format!("Setup konnte nicht ausgeführt werden: {e}"))?;

    if !status.success() {
        // Fallback: run interactive installer if silent switch fails
        let interactive = Command::new(&installer_path)
            .status()
            .map_err(|e| format!("Interaktives Setup fehlgeschlagen: {e}"))?;
        if !interactive.success() {
            return Err("Die Installation wurde abgebrochen oder schlug fehl.".to_string());
        }
    }

    println!("Update erfolgreich installiert!");
    if let Some(main_exe) = find_main_exe(relaunch_arg) {
        if Path::new(&main_exe).exists() {
            let _ = Command::new(main_exe).spawn();
        }
    }
    std::thread::sleep(Duration::from_millis(600));
    Ok(())
}

fn main() {
    if let Err(err) = run() {
        eprintln!("\nUpdate-Fehler: {err}");
        pause_on_error();
        std::process::exit(1);
    }
}
