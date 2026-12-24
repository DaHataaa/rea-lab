//! Lean / verification bridge for Rea Studio.
//!
//! This crate is deliberately small and dependency-light.  It locates the
//! Rea workspace, checks whether `lake` is available and runs the existing
//! proof-carrying pipeline (`python -m rea_lang build ...`) capturing timing
//! and diagnostics for the UI.  Later this module will own incremental Lean
//! scheduling and persistent caches.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Instant;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VerifyResult {
    pub ok: bool,
    pub exit_code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
    pub elapsed_ms: u128,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckCertResult {
    pub ok: bool,
    pub exit_code: Option<i32>,
    pub output: String,
    pub elapsed_ms: u128,
}

/// Walk up from `start` until a directory containing `Rea/Semantics.lean`
/// and `rea_lang/` is found.
pub fn find_workspace_root(start: &Path) -> Option<PathBuf> {
    let mut cur = Some(start);
    while let Some(dir) = cur {
        if dir.join("Rea").join("Semantics.lean").is_file() && dir.join("rea_lang").is_dir() {
            return Some(dir.to_path_buf());
        }
        cur = dir.parent();
    }
    None
}

pub fn default_workspace_root() -> PathBuf {
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    find_workspace_root(&manifest).unwrap_or(manifest)
}

fn python_command() -> String {
    std::env::var("REA_PYTHON").unwrap_or_else(|_| "python".to_string())
}

pub fn lean_version() -> Option<String> {
    let output = Command::new("lake").arg("--version").output().ok()?;
    if !output.status.success() {
        return None;
    }
    Some(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

pub fn lean_available() -> bool {
    lean_version().is_some()
}

/// Run the reference Python + Lean build for one `.rea` file.
pub fn verify_model(root: &Path, path: &Path, cap: Option<u32>) -> VerifyResult {
    let started = Instant::now();
    // Pass a path relative to the workspace root so generated Lean headers
    // keep stable `examples/...` paths instead of absolute machine paths.
    let target = if path.is_absolute() {
        path.strip_prefix(root)
            .map(|p| p.to_path_buf())
            .unwrap_or_else(|_| path.to_path_buf())
    } else {
        path.to_path_buf()
    };
    let mut cmd = Command::new(python_command());
    cmd.current_dir(root)
        .arg("-m")
        .arg("rea_lang")
        .arg("build")
        .arg(&target)
        .env("PYTHONUTF8", "1");
    if let Some(cap) = cap {
        cmd.arg("--cap").arg(cap.to_string());
    }
    match cmd.output() {
        Ok(out) => VerifyResult {
            ok: out.status.success(),
            exit_code: out.status.code(),
            stdout: String::from_utf8_lossy(&out.stdout).to_string(),
            stderr: String::from_utf8_lossy(&out.stderr).to_string(),
            elapsed_ms: started.elapsed().as_millis(),
        },
        Err(err) => VerifyResult {
            ok: false,
            exit_code: None,
            stdout: String::new(),
            stderr: format!("не удалось запустить python: {err}"),
            elapsed_ms: started.elapsed().as_millis(),
        },
    }
}

/// Export `rea-cert/1` JSON and verify it with the independent checker.
pub fn certify_and_check(root: &Path, path: &Path, cap: Option<u32>) -> CheckCertResult {
    let started = Instant::now();
    let target = if path.is_absolute() {
        path.strip_prefix(root)
            .map(|p| p.to_path_buf())
            .unwrap_or_else(|_| path.to_path_buf())
    } else {
        path.to_path_buf()
    };
    let tmp = std::env::temp_dir().join(format!(
        "rea-studio-{}-{}.json",
        std::process::id(),
        started.elapsed().as_nanos()
    ));
    let mut cert = Command::new(python_command());
    cert.current_dir(root)
        .args(["-m", "rea_lang", "certify"])
        .arg(&target)
        .arg("-o")
        .arg(&tmp)
        .env("PYTHONUTF8", "1");
    if let Some(cap) = cap {
        cert.arg("--cap").arg(cap.to_string());
    }
    let first = match cert.output() {
        Ok(out) => out,
        Err(err) => {
            return CheckCertResult {
                ok: false,
                exit_code: None,
                output: format!("не удалось запустить certify: {err}"),
                elapsed_ms: started.elapsed().as_millis(),
            }
        }
    };
    if !first.status.success() {
        let _ = std::fs::remove_file(&tmp);
        return CheckCertResult {
            ok: false,
            exit_code: first.status.code(),
            output: format!(
                "{}{}",
                String::from_utf8_lossy(&first.stdout),
                String::from_utf8_lossy(&first.stderr)
            ),
            elapsed_ms: started.elapsed().as_millis(),
        };
    }
    let check = Command::new(python_command())
        .current_dir(root)
        .args(["-m", "rea_lang", "check-cert"])
        .arg(&tmp)
        .env("PYTHONUTF8", "1")
        .output();
    let _ = std::fs::remove_file(&tmp);
    match check {
        Ok(out) => CheckCertResult {
            ok: out.status.success(),
            exit_code: out.status.code(),
            output: format!(
                "{}{}",
                String::from_utf8_lossy(&out.stdout),
                String::from_utf8_lossy(&out.stderr)
            ),
            elapsed_ms: started.elapsed().as_millis(),
        },
        Err(err) => CheckCertResult {
            ok: false,
            exit_code: None,
            output: format!("не удалось запустить check-cert: {err}"),
            elapsed_ms: started.elapsed().as_millis(),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_workspace_root() {
        let root = default_workspace_root();
        assert!(root.join("Rea").join("Semantics.lean").is_file());
        assert!(root.join("rea_lang").is_dir());
    }
}
