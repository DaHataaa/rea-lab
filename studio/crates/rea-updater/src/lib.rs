//! In-app update checker for Rea Studio.
//!
//! Uses GitHub Releases API (`/releases/latest`) through the system `curl`
//! binary (available on Windows 10+, Linux and macOS), compares semantic
//! versions, recommends the right Windows installer asset and downloads it
//! directly from the app.  No manual browser download is required.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

pub const GITHUB_REPO: &str = "DaHataaa/rea-lab";
pub const RELEASES_API: &str = "https://api.github.com/repos/DaHataaa/rea-lab/releases/latest";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseAsset {
    pub name: String,
    pub url: String,
    pub size: u64,
    pub content_type: String,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub release_name: String,
    pub release_url: String,
    pub published_at: String,
    pub body: String,
    pub recommended_asset: Option<ReleaseAsset>,
    pub assets: Vec<ReleaseAsset>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DownloadResult {
    pub ok: bool,
    pub path: String,
    pub bytes: u64,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InstallNowResult {
    pub ok: bool,
    pub path: String,
    pub bytes: u64,
    pub message: String,
    pub requires_exit: bool,
    pub auto_restart: bool,
}

pub fn current_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

fn parse_version(text: &str) -> (u64, u64, u64) {
    let clean = text.trim().trim_start_matches(['v', 'V']);
    let core = clean.split(['-', '+']).next().unwrap_or(clean);
    let mut parts = core.split('.');
    let major = parts.next().and_then(|p| p.parse().ok()).unwrap_or(0);
    let minor = parts.next().and_then(|p| p.parse().ok()).unwrap_or(0);
    let patch = parts.next().and_then(|p| p.parse().ok()).unwrap_or(0);
    (major, minor, patch)
}

/// True iff `latest` is strictly newer than `current` (semver numeric parts).
pub fn is_newer(latest: &str, current: &str) -> bool {
    parse_version(latest) > parse_version(current)
}

fn asset_kind(name: &str) -> String {
    let lower = name.to_ascii_lowercase();
    if lower.ends_with(".msi") {
        "msi".to_string()
    } else if lower.ends_with(".exe") && lower.contains("setup") {
        "nsis".to_string()
    } else if lower.ends_with(".exe") {
        "exe".to_string()
    } else if lower.ends_with(".zip") {
        "portable".to_string()
    } else if lower.ends_with(".json") {
        "metadata".to_string()
    } else {
        "asset".to_string()
    }
}

fn recommend_asset(assets: &[ReleaseAsset]) -> Option<ReleaseAsset> {
    // Prefer NSIS setup on Windows x64, then MSI, then portable zip.
    for wanted in ["nsis", "msi", "portable", "exe"] {
        if let Some(asset) = assets.iter().find(|a| a.kind == wanted) {
            return Some(asset.clone());
        }
    }
    assets.first().cloned()
}

fn curl_get_text(url: &str) -> Result<String, String> {
    let output = Command::new("curl")
        .args([
            "-L",
            "--fail",
            "--silent",
            "--show-error",
            "-H",
            "User-Agent: ReaStudio",
            "-H",
            "Accept: application/vnd.github+json",
            url,
        ])
        .output()
        .map_err(|e| format!("не удалось запустить curl: {e}"))?;
    if !output.status.success() {
        return Err(format!(
            "GitHub API недоступен (код {}): {}",
            output.status.code().unwrap_or(-1),
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    String::from_utf8(output.stdout).map_err(|e| format!("некорректный UTF-8 ответ: {e}"))
}

fn parse_release_json(current_version: &str, raw: &str) -> Result<UpdateInfo, String> {
    let value: serde_json::Value =
        serde_json::from_str(raw).map_err(|e| format!("некорректный JSON GitHub: {e}"))?;
    let tag = value
        .get("tag_name")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "в ответе GitHub нет tag_name".to_string())?;
    let latest_version = tag.trim_start_matches(['v', 'V']).to_string();
    let release_name = value
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or(tag)
        .to_string();
    let release_url = value
        .get("html_url")
        .and_then(|v| v.as_str())
        .unwrap_or("https://github.com/DaHataaa/rea-lab/releases")
        .to_string();
    let published_at = value
        .get("published_at")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let body = value
        .get("body")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let mut assets = Vec::new();
    if let Some(arr) = value.get("assets").and_then(|v| v.as_array()) {
        for item in arr {
            let Some(name) = item.get("name").and_then(|v| v.as_str()) else {
                continue;
            };
            let Some(url) = item.get("browser_download_url").and_then(|v| v.as_str()) else {
                continue;
            };
            let size = item.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
            let content_type = item
                .get("content_type")
                .and_then(|v| v.as_str())
                .unwrap_or("application/octet-stream")
                .to_string();
            let kind = asset_kind(name);
            assets.push(ReleaseAsset {
                name: name.to_string(),
                url: url.to_string(),
                size,
                content_type,
                kind,
            });
        }
    }
    let recommended_asset = recommend_asset(&assets);
    Ok(UpdateInfo {
        current_version: current_version.to_string(),
        latest_version,
        update_available: is_newer(tag, current_version),
        release_name,
        release_url,
        published_at,
        body,
        recommended_asset,
        assets,
    })
}

/// Fetch the latest GitHub release and compare it with the running version.
pub fn check_latest(current_version: &str) -> Result<UpdateInfo, String> {
    let raw = curl_get_text(RELEASES_API)?;
    parse_release_json(current_version, &raw)
}

fn safe_file_name(name: &str) -> String {
    let base = name
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("rea-studio-update.bin")
        .trim();
    let cleaned: String = base
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') { c } else { '_' })
        .collect();
    if cleaned.is_empty() || cleaned == "." || cleaned == ".." {
        "rea-studio-update.bin".to_string()
    } else {
        cleaned
    }
}

fn downloads_dir() -> PathBuf {
    if let Ok(profile) = std::env::var("USERPROFILE") {
        return PathBuf::from(profile).join("Downloads");
    }
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home).join("Downloads");
    }
    std::env::temp_dir().join("ReaStudio-updates")
}

fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let candidate = dir.join(name);
    if !candidate.exists() {
        return candidate;
    }
    let path = Path::new(name);
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("update");
    let ext = path.extension().and_then(|s| s.to_str()).unwrap_or("");
    for i in 2..1000 {
        let next = if ext.is_empty() {
            dir.join(format!("{stem} ({i})"))
        } else {
            dir.join(format!("{stem} ({i}).{ext}"))
        };
        if !next.exists() {
            return next;
        }
    }
    dir.join(format!("{stem}-new.{ext}"))
}

/// Download a release asset directly into Downloads (or `dest_dir`).
pub fn download_asset(url: &str, file_name: &str, dest_dir: Option<&str>) -> Result<DownloadResult, String> {
    let dir = match dest_dir {
        Some(d) if !d.trim().is_empty() => PathBuf::from(d),
        _ => downloads_dir(),
    };
    fs::create_dir_all(&dir).map_err(|e| format!("не удалось создать {}: {e}", dir.display()))?;
    let dest = unique_path(&dir, &safe_file_name(file_name));
    let part = dest.with_extension(format!(
        "{}.part",
        dest.extension().and_then(|s| s.to_str()).unwrap_or("bin")
    ));
    let output = Command::new("curl")
        .args(["-L", "--fail", "--silent", "--show-error", "-o"])
        .arg(&part)
        .arg(url)
        .output()
        .map_err(|e| format!("не удалось запустить curl: {e}"))?;
    if !output.status.success() {
        let _ = fs::remove_file(&part);
        return Err(format!(
            "ошибка скачивания (код {}): {}",
            output.status.code().unwrap_or(-1),
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    if dest.exists() {
        // Should not happen after unique_path, keep defensive rename.
        fs::remove_file(&dest).ok();
    }
    fs::rename(&part, &dest).map_err(|e| format!("не удалось сохранить {}: {e}", dest.display()))?;
    let bytes = fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
    Ok(DownloadResult {
        ok: true,
        path: dest.to_string_lossy().to_string(),
        bytes,
        message: "Обновление скачано".to_string(),
    })
}

fn update_launch_spec(path: &str) -> Result<(String, Vec<String>), String> {
    let ext = Path::new(path)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if ext == "exe" {
        Ok((
            path.to_string(),
            vec![
                "/P".to_string(),
                "/UPDATE".to_string(),
                "/R".to_string(),
            ],
        ))
    } else if ext == "msi" {
        Ok((
            "msiexec".to_string(),
            vec![
                "/i".to_string(),
                path.to_string(),
                "/passive".to_string(),
                "/norestart".to_string(),
            ],
        ))
    } else {
        Err(
            "Автоматическая установка поддержана для NSIS .exe и MSI; portable zip распакуйте вручную"
                .to_string(),
        )
    }
}

/// Quote one argument using the Windows command-line rules understood by
/// `CommandLineToArgvW` / MSVC CRT (backslashes before a quote are doubled).
fn quote_windows_arg(arg: &str) -> String {
    if !arg.is_empty() && !arg.chars().any(|c| c == ' ' || c == '\t' || c == '"') {
        return arg.to_string();
    }
    let mut out = String::with_capacity(arg.len() + 2);
    out.push('"');
    let mut backslashes = 0usize;
    for ch in arg.chars() {
        match ch {
            '\\' => backslashes += 1,
            '"' => {
                out.push_str(&"\\".repeat(backslashes * 2 + 1));
                out.push('"');
                backslashes = 0;
            }
            _ => {
                out.push_str(&"\\".repeat(backslashes));
                backslashes = 0;
                out.push(ch);
            }
        }
    }
    out.push_str(&"\\".repeat(backslashes * 2));
    out.push('"');
    out
}

fn join_windows_args(args: &[String]) -> String {
    args.iter()
        .map(|a| quote_windows_arg(a))
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(target_os = "windows")]
fn wide_null(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Launch an installer elevated through `ShellExecuteExW` with the `runas`
/// verb.  The per-machine NSIS setup and `msiexec` carry a
/// requireAdministrator manifest, so a plain `CreateProcess` fails with
/// ERROR_ELEVATION_REQUIRED (os error 740).  `runas` shows the standard UAC
/// consent prompt and returns ERROR_CANCELLED (1223) when the user declines.
fn launch_elevated(program: &str, args: &[String]) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, ERROR_CANCELLED};
        use windows_sys::Win32::UI::Shell::{
            ShellExecuteExW, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW,
        };
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        let verb = wide_null("runas");
        let file = wide_null(program);
        let params_text = join_windows_args(args);
        let params = if params_text.is_empty() {
            None
        } else {
            Some(wide_null(&params_text))
        };
        let mut info: SHELLEXECUTEINFOW = unsafe { std::mem::zeroed() };
        info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
        info.fMask = SEE_MASK_NOASYNC | SEE_MASK_NOCLOSEPROCESS;
        info.lpVerb = verb.as_ptr();
        info.lpFile = file.as_ptr();
        info.lpParameters = params.as_ref().map_or(std::ptr::null(), |p| p.as_ptr());
        info.nShow = SW_SHOWNORMAL;

        let ok = unsafe { ShellExecuteExW(&mut info) };
        if ok == 0 {
            let code = unsafe { GetLastError() };
            if code == ERROR_CANCELLED {
                return Err(
                    "Запрос прав администратора (UAC) отменён. Установка не запущена — попробуйте ещё раз и нажмите «Да» в окне UAC.".to_string(),
                );
            }
            let io = std::io::Error::from_raw_os_error(code as i32);
            return Err(format!(
                "Не удалось запустить установщик с правами администратора: {io} (код {code})"
            ));
        }
        if !info.hProcess.is_null() {
            unsafe {
                CloseHandle(info.hProcess);
            }
        }
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        Command::new(program)
            .args(args)
            .spawn()
            .map_err(|e| format!("не удалось запустить установщик: {e}"))?;
        Ok(())
    }
}

/// One-click "update now": download and start the installer in Tauri's
/// update mode (`/P /UPDATE /R` for NSIS, passive MSI for `.msi`).
pub fn install_update_now(url: &str, file_name: &str) -> Result<InstallNowResult, String> {
    let downloaded = download_asset(url, file_name, None)?;
    let (program, args) = update_launch_spec(&downloaded.path)?;
    let is_nsis = program.to_ascii_lowercase().ends_with(".exe");
    launch_elevated(&program, &args)?;
    Ok(InstallNowResult {
        ok: true,
        path: downloaded.path,
        bytes: downloaded.bytes,
        message: if is_nsis {
            "Пассивная установка запущена (UAC подтверждён). Rea Studio сейчас закроется и перезапустится автоматически.".to_string()
        } else {
            "MSI-установка запущена в пассивном режиме. После завершения откройте Rea Studio заново.".to_string()
        },
        requires_exit: true,
        auto_restart: is_nsis,
    })
}

/// Launch a downloaded installer (NSIS `.exe` or MSI via `msiexec`).
pub fn launch_installer(path: &str) -> Result<String, String> {
    let p = Path::new(path);
    if !p.is_file() {
        return Err(format!("файл установщика не найден: {path}"));
    }
    let ext = p
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if ext == "exe" {
        launch_elevated(path, &[])?;
        Ok("Установщик запущен (UAC). Завершите установку и перезапустите Rea Studio.".to_string())
    } else if ext == "msi" {
        launch_elevated(
            "msiexec",
            &[
                "/i".to_string(),
                path.to_string(),
                "/passive".to_string(),
                "/norestart".to_string(),
            ],
        )?;
        Ok("Установщик MSI запущен (UAC). Завершите установку и перезапустите Rea Studio.".to_string())
    } else if ext == "zip" {
        Err("Portable zip нужно распаковать вручную".to_string())
    } else {
        Err("Неизвестный тип установщика; откройте файл вручную".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_versions() {
        assert!(is_newer("v0.7.0", "0.6.0"));
        assert!(is_newer("0.10.0", "0.9.9"));
        assert!(!is_newer("v0.6.0", "0.6.0"));
        assert!(!is_newer("0.5.9", "0.6.0"));
        assert_eq!(parse_version("v1.2.3-beta"), (1, 2, 3));
    }

    #[test]
    fn recommends_windows_installer() {
        let raw = r#"{
          "tag_name": "v0.7.0",
          "name": "Rea Studio 0.7.0",
          "html_url": "https://github.com/DaHataaa/rea-lab/releases/tag/v0.7.0",
          "published_at": "2026-12-24T12:00:00Z",
          "body": "notes",
          "assets": [
            {"name":"ReaStudio_0.7.0_x64_en-US.msi","browser_download_url":"https://example/a.msi","size":100,"content_type":"application/octet-stream"},
            {"name":"ReaStudio_0.7.0_x64-setup.exe","browser_download_url":"https://example/a-setup.exe","size":200,"content_type":"application/octet-stream"},
            {"name":"ReaStudio_0.7.0_windows_x64_portable.zip","browser_download_url":"https://example/a.zip","size":300,"content_type":"application/zip"}
          ]
        }"#;
        let info = parse_release_json("0.6.0", raw).unwrap();
        assert!(info.update_available);
        assert_eq!(info.latest_version, "0.7.0");
        assert_eq!(info.recommended_asset.unwrap().kind, "nsis");
        assert_eq!(info.assets.len(), 3);
    }

    #[test]
    fn builds_one_click_update_launch_spec() {
        let (program, args) = update_launch_spec("C:/Downloads/ReaStudio-setup.exe").unwrap();
        assert!(program.ends_with("ReaStudio-setup.exe"));
        assert_eq!(
            args,
            vec![
                "/P".to_string(),
                "/UPDATE".to_string(),
                "/R".to_string()
            ]
        );
        let (program, args) = update_launch_spec("C:/Downloads/ReaStudio.msi").unwrap();
        assert_eq!(program, "msiexec");
        assert_eq!(args[0], "/i");
        assert!(args.contains(&"/passive".to_string()));
        assert!(args.contains(&"/norestart".to_string()));
        assert!(update_launch_spec("C:/Downloads/portable.zip").is_err());
    }

    #[test]
    fn quotes_windows_installer_args_with_spaces_and_unicode() {
        assert_eq!(quote_windows_arg("/passive"), "/passive");
        assert_eq!(
            quote_windows_arg("C:\\Program Files\\Rea Studio\\update.msi"),
            "\"C:\\Program Files\\Rea Studio\\update.msi\""
        );
        assert_eq!(
            join_windows_args(&[
                "/i".to_string(),
                "C:\\Users\\Иван Иванов\\Downloads\\Rea Studio_0.14.1_x64_en-US.msi".to_string(),
                "/passive".to_string(),
                "/norestart".to_string(),
            ]),
            "/i \"C:\\Users\\Иван Иванов\\Downloads\\Rea Studio_0.14.1_x64_en-US.msi\" /passive /norestart"
        );
        // Trailing backslashes must be doubled before the closing quote; a
        // quote inside an argument must be escaped.
        assert_eq!(
            quote_windows_arg("C:\\dir with space\\"),
            "\"C:\\dir with space\\\\\""
        );
        assert_eq!(quote_windows_arg("a\"b"), "\"a\\\"b\"");
        assert_eq!(quote_windows_arg(""), "\"\"");
    }

    #[test]
    fn sanitizes_file_name() {
        assert_eq!(safe_file_name("../../evil name.exe"), "evil_name.exe");
        assert_eq!(safe_file_name("ReaStudio_0.6.0_x64-setup.exe"), "ReaStudio_0.6.0_x64-setup.exe");
    }

    #[test]
    #[ignore = "network test: hits GitHub Releases API"]
    fn live_check_github_release() {
        let info = check_latest("0.0.1").expect("GitHub API check should succeed");
        assert!(!info.latest_version.is_empty());
        assert!(info.update_available);
        assert!(!info.assets.is_empty());
        assert!(info.recommended_asset.is_some());
    }
}
