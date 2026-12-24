use std::fs;
use std::path::{Path, PathBuf};

use rea_engine::ParseResult;
use rea_lean_bridge::{CheckCertResult, VerifyResult};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ModelFile {
    path: String,
    name: String,
    group: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceInfo {
    root: String,
    models: Vec<ModelFile>,
    lean_available: bool,
    lean_version: Option<String>,
}

fn root() -> PathBuf {
    rea_lean_bridge::default_workspace_root()
}

fn collect_models(dir: &Path, group: &str, root: &Path, out: &mut Vec<ModelFile>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut paths: Vec<PathBuf> = entries
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.extension().and_then(|e| e.to_str()) == Some("rea"))
        .collect();
    paths.sort();
    for path in paths {
        let Ok(rel) = path.strip_prefix(root) else {
            continue;
        };
        let rel_str = rel.to_string_lossy().replace('\\', "/");
        let name = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("model")
            .to_string();
        out.push(ModelFile {
            path: rel_str,
            name,
            group: group.to_string(),
        });
    }
}

#[tauri::command]
fn workspace_info() -> WorkspaceInfo {
    let root = root();
    let mut models = Vec::new();
    for group in ["examples", "corpus", "solutions"] {
        collect_models(&root.join(group), group, &root, &mut models);
    }
    WorkspaceInfo {
        root: root.to_string_lossy().replace('\\', "/"),
        models,
        lean_available: rea_lean_bridge::lean_available(),
        lean_version: rea_lean_bridge::lean_version(),
    }
}

#[tauri::command]
fn analyze_model(source: String) -> ParseResult {
    rea_engine::analyze_source(&source)
}

#[tauri::command]
fn read_model(path: String) -> Result<String, String> {
    fs::read_to_string(root().join(&path)).map_err(|e| format!("не удалось прочитать {path}: {e}"))
}

#[tauri::command]
fn save_model(path: String, content: String) -> Result<(), String> {
    fs::write(root().join(&path), content)
        .map_err(|e| format!("не удалось сохранить {path}: {e}"))
}

#[tauri::command]
fn verify_model(path: String, cap: Option<u32>) -> VerifyResult {
    rea_lean_bridge::verify_model(&root(), Path::new(&path), cap)
}

#[tauri::command]
fn certify_model(path: String, cap: Option<u32>) -> CheckCertResult {
    rea_lean_bridge::certify_and_check(&root(), Path::new(&path), cap)
}

#[tauri::command]
fn workspace_root() -> String {
    root().to_string_lossy().replace('\\', "/")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn workspace_info_finds_models() {
        let info = workspace_info();
        assert!(!info.models.is_empty());
        assert!(info.models.iter().any(|m| m.path == "examples/switch.rea"));
        assert!(info.root.ends_with("rea-lab"));
    }

    #[test]
    fn reads_and_analyzes_switch_model() {
        let text = read_model("examples/switch.rea".into()).expect("switch.rea must be readable");
        let parsed = analyze_model(text);
        assert!(parsed.ok, "diagnostics: {:?}", parsed.diagnostics);
        assert_eq!(parsed.network.as_deref(), Some("Switch"));
        assert_eq!(parsed.reactions.len(), 2);
        assert!(parsed.claims.len() >= 10);
    }

    #[test]
    fn lean_bridge_runs_reference_build() {
        let result = verify_model("examples/switch.rea".into(), Some(20000));
        assert!(result.ok, "stdout:\n{}\nstderr:\n{}", result.stdout, result.stderr);
        assert!(result.stdout.contains("Lean") || result.stdout.contains("Switch"));
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            workspace_info,
            workspace_root,
            analyze_model,
            read_model,
            save_model,
            verify_model,
            certify_model
        ])
        .run(tauri::generate_context!())
        .expect("error while running Rea Studio");
}
