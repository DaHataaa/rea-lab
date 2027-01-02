use std::fs;
use std::path::{Component, Path, PathBuf};

use rea_engine::{
    EnsembleResult, OdeResult, ParseResult, SimulationResult, StateSpaceResult,
};
use rea_lean_bridge::{AxiomAuditResult, CheckCertResult, VerifyResult};
use rea_updater::{DownloadResult, InstallNowResult, UpdateInfo};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ModelFile {
    path: String,
    name: String,
    group: String,
    species: usize,
    reactions: usize,
    claims: usize,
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

fn downloads_dir() -> PathBuf {
    if let Ok(profile) = std::env::var("USERPROFILE") {
        return PathBuf::from(profile).join("Downloads");
    }
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home).join("Downloads");
    }
    std::env::temp_dir().join("ReaStudio-exports")
}

fn sanitize_export_name(file_name: &str) -> String {
    let base = file_name
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("")
        .trim();
    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') {
                c
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.is_empty() || cleaned == "." || cleaned == ".." {
        "rea-artifact.txt".to_string()
    } else {
        cleaned
    }
}

fn unique_export_path(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let path = Path::new(name);
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("artifact");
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
        let (species, reactions, claims) = fs::read_to_string(&path)
            .ok()
            .map(|src| {
                let parsed = analyze_model(src);
                (parsed.species.len(), parsed.reactions.len(), parsed.claims.len())
            })
            .unwrap_or((0, 0, 0));
        out.push(ModelFile {
            path: rel_str,
            name,
            group: group.to_string(),
            species,
            reactions,
            claims,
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

#[tauri::command]
async fn check_certificate_json(
    certificate_json: String,
    cap: Option<u32>,
    strict: Option<bool>,
) -> Result<CheckCertResult, String> {
    let workspace = root();
    let cap = cap.unwrap_or(20_000);
    let strict = strict.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || {
        rea_lean_bridge::check_certificate_json(&workspace, &certificate_json, Some(cap), strict)
    })
    .await
    .map_err(|e| format!("certificate check task failed: {e}"))
}

/// Save a generated proof artifact (certificate JSON, Lean snippet, …) to
/// Downloads/ReaStudio-exports (or an explicit `destDir`) with a safe name.
#[tauri::command]
fn export_artifact(
    file_name: String,
    content: String,
    dest_dir: Option<String>,
) -> Result<String, String> {
    let dir = match dest_dir {
        Some(d) if !d.trim().is_empty() => PathBuf::from(d),
        _ => downloads_dir().join("ReaStudio-exports"),
    };
    fs::create_dir_all(&dir).map_err(|e| format!("не удалось создать {}: {e}", dir.display()))?;
    let dest = unique_export_path(&dir, &sanitize_export_name(&file_name));
    fs::write(&dest, content).map_err(|e| format!("не удалось записать {}: {e}", dest.display()))?;
    Ok(dest.to_string_lossy().to_string())
}

#[tauri::command]
fn app_version() -> String {
    rea_updater::current_version()
}

#[tauri::command]
fn axiom_audit() -> AxiomAuditResult {
    rea_lean_bridge::axiom_audit(&root())
}

#[tauri::command]
fn check_updates() -> Result<UpdateInfo, String> {
    rea_updater::check_latest(&rea_updater::current_version())
}

#[tauri::command]
fn download_update(
    url: String,
    file_name: String,
    dest_dir: Option<String>,
) -> Result<DownloadResult, String> {
    rea_updater::download_asset(&url, &file_name, dest_dir.as_deref())
}

#[tauri::command]
fn launch_update_installer(path: String) -> Result<String, String> {
    rea_updater::launch_installer(&path)
}

#[tauri::command]
fn install_update_now(url: String, file_name: String) -> Result<InstallNowResult, String> {
    rea_updater::install_update_now(&url, &file_name)
}

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    app.exit(0);
}

fn valid_model_name(name: &str) -> bool {
    let mut chars = name.chars();
    match chars.next() {
        Some(c) if c.is_ascii_alphabetic() || c == '_' => {}
        _ => return false,
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

fn model_template(name: &str, template: &str) -> String {
    match template {
        "switch" => format!(
            "# Модель-переключатель в компактном синтаксисе Rea\n\
             # model + {{ }} + ; + сокращённые реакции и утверждения\n\
             model {name} {{\n\
                 species A, B;\n\
                 init A = 1;              // не указанные виды = 0\n\
             \n\
                 toB: A -> B @ 1;         // reaction необязателен, @ 1 — rate\n\
                 toA: B -> A @ 1;\n\
             \n\
                 invariant total: A + B = 1;\n\
                 deadlock-free;\n\
                 cycle endless;\n\
                 reachable other: B = 1;\n\
                 explore states;\n\
             }}\n"
        ),
        "threshold" => format!(
            "# Пороговый ингибитор, созданная в Rea Studio\n\
             model {name} {{\n\
                 species A, B, C;\n\
                 init A = 3;              // B = 0, C = 0 по умолчанию\n\
             \n\
                 r: A -> B + C unless C >= 2;\n\
             \n\
                 ranking steps: 3 A + B + C;\n\
                 acyclic;\n\
                 always c_le_two: C <= 2;\n\
                 converge finish: auto -> A = 1, B = 2, C = 2;\n\
                 explore states;\n\
             }}\n"
        ),
        "inhibitor" => format!(
            "# Ингибирование unless, созданная в Rea Studio\n\
             model {name} {{\n\
                 species A, B, I;\n\
                 init A = 2;              // B = 0, I = 0\n\
             \n\
                 go: A -> B unless I;\n\
                 makeI: A -> I;\n\
             \n\
                 invariant total: A + B + I = 2;\n\
                 ranking progress: A;\n\
                 reachable-if b_possible: B >= 1;\n\
                 explore states;\n\
             }}\n"
        ),
        _ => format!(
            "# Новая модель Rea Studio\n\
             model {name} {{\n\
                 species A, B;\n\
                 init A = 1;\n\
             \n\
                 r1: A -> B @ 1;\n\
             \n\
                 explore states;\n\
             }}\n"
        ),
    }
}

fn clean_relative_path(path: &str) -> Result<PathBuf, String> {
    let p = Path::new(path);
    if p.is_absolute() {
        return Err("Путь должен быть относительным".to_string());
    }
    let mut clean = PathBuf::new();
    for comp in p.components() {
        match comp {
            Component::Normal(part) => clean.push(part),
            Component::CurDir => {}
            _ => return Err("Недопустимый путь к файлу".to_string()),
        }
    }
    if clean.as_os_str().is_empty() {
        return Err("Пустой путь к файлу".to_string());
    }
    if clean.extension().and_then(|s| s.to_str()) != Some("rea") {
        return Err("Ожидается файл .rea".to_string());
    }
    Ok(clean)
}

fn assert_solutions_path(clean: &Path) -> Result<(), String> {
    match clean.components().next() {
        Some(Component::Normal(first)) if first == "solutions" => Ok(()),
        _ => Err("Переименовывать и удалять можно только модели в solutions/".to_string()),
    }
}

fn slash_path(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

/// Rename a user model inside `solutions/` (curated examples/corpus are read-only).
#[tauri::command]
fn rename_model(path: String, new_name: String) -> Result<String, String> {
    let workspace = root();
    let old_clean = clean_relative_path(&path)?;
    assert_solutions_path(&old_clean)?;
    let old_abs = workspace.join(&old_clean);
    if !old_abs.is_file() {
        return Err(format!("Файл не найден: {path}"));
    }
    let new_name = new_name.trim();
    if !valid_model_name(new_name) {
        return Err("Имя модели: латиница/цифры/_ и не может начинаться с цифры".to_string());
    }
    let parent = old_clean.parent().unwrap_or_else(|| Path::new("solutions"));
    let new_clean = parent.join(format!("{new_name}.rea"));
    if new_clean == old_clean {
        return Ok(slash_path(&new_clean));
    }
    let new_abs = workspace.join(&new_clean);
    if new_abs.exists() {
        return Err(format!("Файл {} уже существует", slash_path(&new_clean)));
    }
    fs::rename(&old_abs, &new_abs)
        .map_err(|e| format!("не удалось переименовать {}: {e}", slash_path(&old_clean)))?;
    Ok(slash_path(&new_clean))
}

/// Delete a user model inside `solutions/`.
#[tauri::command]
fn delete_model(path: String) -> Result<(), String> {
    let workspace = root();
    let clean = clean_relative_path(&path)?;
    assert_solutions_path(&clean)?;
    let abs = workspace.join(&clean);
    if !abs.is_file() {
        return Err(format!("Файл не найден: {path}"));
    }
    fs::remove_file(&abs)
        .map_err(|e| format!("не удалось удалить {}: {e}", slash_path(&clean)))
}

/// Copy any workspace model into `solutions/` under an automatically chosen
/// unique name (`<stem>_copy.rea`, `<stem>_copy_2.rea`, …).
#[tauri::command]
fn duplicate_model(path: String) -> Result<String, String> {
    let workspace = root();
    let src_clean = clean_relative_path(&path)?;
    let src_abs = workspace.join(&src_clean);
    if !src_abs.is_file() {
        return Err(format!("Файл не найден: {path}"));
    }
    let dir = workspace.join("solutions");
    fs::create_dir_all(&dir).map_err(|e| format!("не удалось создать solutions: {e}"))?;
    let stem = src_clean
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("model");
    let base = format!("{stem}_copy");
    let mut name = base.clone();
    let mut counter = 2usize;
    while dir.join(format!("{name}.rea")).exists() {
        name = format!("{base}_{counter}");
        counter += 1;
    }
    let dest = dir.join(format!("{name}.rea"));
    fs::copy(&src_abs, &dest)
        .map_err(|e| format!("не удалось создать копию {}: {e}", slash_path(&src_clean)))?;
    Ok(format!("solutions/{name}.rea"))
}

#[tauri::command]
fn create_model(name: String, template: String) -> Result<String, String> {
    let name = name.trim();
    if !valid_model_name(name) {
        return Err("Имя модели: латиница/цифры/_ и не может начинаться с цифры".to_string());
    }
    let root = root();
    let dir = root.join("solutions");
    fs::create_dir_all(&dir).map_err(|e| format!("не удалось создать {}: {e}", dir.display()))?;
    let path = dir.join(format!("{name}.rea"));
    if path.exists() {
        return Err(format!("Файл solutions/{name}.rea уже существует"));
    }
    fs::write(&path, model_template(name, &template))
        .map_err(|e| format!("не удалось записать {}: {e}", path.display()))?;
    Ok(format!("solutions/{name}.rea"))
}

#[tauri::command]
async fn explore_state_space(
    source: String,
    cap: Option<usize>,
    init_index: Option<usize>,
) -> Result<StateSpaceResult, String> {
    let cap = cap.unwrap_or(2000).clamp(1, 20000);
    let init_index = init_index.unwrap_or(0);
    tauri::async_runtime::spawn_blocking(move || {
        rea_engine::explore_state_space(&source, cap, init_index)
    })
    .await
    .map_err(|e| format!("state-space task failed: {e}"))?
}

#[tauri::command]
async fn simulate_trace(
    source: String,
    steps: Option<u32>,
    seed: Option<u64>,
) -> Result<SimulationResult, String> {
    let steps = steps.unwrap_or(20).clamp(1, 5000) as usize;
    tauri::async_runtime::spawn_blocking(move || {
        rea_engine::simulate_gillespie(&source, steps, seed)
    })
    .await
    .map_err(|e| format!("simulation task failed: {e}"))?
}

#[tauri::command]
async fn simulate_ensemble(
    source: String,
    steps: Option<u32>,
    runs: Option<u32>,
    seed: Option<u64>,
) -> Result<EnsembleResult, String> {
    let steps = steps.unwrap_or(20).clamp(1, 1000) as usize;
    let runs = runs.unwrap_or(24).clamp(1, 200) as usize;
    tauri::async_runtime::spawn_blocking(move || {
        rea_engine::simulate_ensemble(&source, steps, runs, seed)
    })
    .await
    .map_err(|e| format!("ensemble task failed: {e}"))?
}

#[tauri::command]
async fn simulate_ode(
    source: String,
    total_time: Option<f64>,
    points: Option<u32>,
) -> Result<OdeResult, String> {
    let total_time = total_time.unwrap_or(10.0);
    let points = points.unwrap_or(160) as usize;
    tauri::async_runtime::spawn_blocking(move || {
        rea_engine::simulate_ode(&source, total_time, points)
    })
    .await
    .map_err(|e| format!("ode task failed: {e}"))?
}

#[tauri::command]
fn run_simulation_preview(path: String, steps: u32, seed: Option<u32>) -> Result<String, String> {
    let root = root();
    let target = Path::new(&path);
    let arg = if target.is_absolute() {
        target
            .strip_prefix(&root)
            .map(|p| p.to_path_buf())
            .unwrap_or_else(|_| target.to_path_buf())
    } else {
        target.to_path_buf()
    };
    let mut cmd = std::process::Command::new("python");
    cmd.current_dir(&root)
        .args(["-m", "rea_lang", "sim"])
        .arg(&arg)
        .arg("--steps")
        .arg(steps.to_string())
        .env("PYTHONUTF8", "1");
    if let Some(seed) = seed {
        cmd.arg("--seed").arg(seed.to_string());
    }
    let out = cmd
        .output()
        .map_err(|e| format!("не удалось запустить python sim: {e}"))?;
    if out.status.success() {
        Ok(format!(
            "{}{}",
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        ))
    } else {
        Err(format!(
            "{}{}",
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn workspace_info_finds_models() {
        let info = workspace_info();
        assert!(!info.models.is_empty());
        let switch = info
            .models
            .iter()
            .find(|m| m.path == "examples/switch.rea")
            .expect("switch.rea in workspace");
        assert_eq!(switch.species, 2);
        assert_eq!(switch.reactions, 2);
        assert!(switch.claims >= 10);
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
        assert!(result.target_modules.iter().any(|m| m == "Switch"));
        assert!(result
            .module_statuses
            .iter()
            .any(|m| m.name == "Switch" && m.ok));
    }

    #[test]
    fn certify_returns_certificate_json_and_checker_result() {
        let result = certify_model("examples/switch.rea".into(), Some(20000));
        assert!(result.ok, "{}", result.output);
        let json = result.certificate_json.expect("certificate_json must be present");
        assert!(json.contains("\"schema\": \"rea-cert/1\""));
        assert!(json.contains("Switch"));
        assert!(result.output.contains("независимо проверено"));
    }

    #[test]
    fn state_space_command_explores_switch() {
        let source = read_model("examples/switch.rea".into()).unwrap();
        let graph = tauri::async_runtime::block_on(explore_state_space(
            source,
            Some(100),
            Some(0),
        ))
        .expect("state-space command should work");
        assert_eq!(graph.states.len(), 2);
        assert_eq!(graph.edges.len(), 2);
        assert!(graph.has_cycle);
    }

    #[test]
    fn create_model_rejects_bad_names_without_writing() {
        assert!(create_model("../escape".into(), "blank".into()).is_err());
        assert!(create_model("1Bad".into(), "blank".into()).is_err());
        assert!(valid_model_name("MyModel_2"));
        assert!(!valid_model_name("bad-name"));
    }

    #[test]
    fn model_templates_parse_as_rea_models() {
        for template in ["blank", "switch", "threshold", "inhibitor"] {
            let source = model_template("StudioTemplate", template);
            let parsed = rea_engine::analyze_source(&source);
            assert!(parsed.ok, "{template}: {:?}", parsed.diagnostics);
            assert_eq!(parsed.network.as_deref(), Some("StudioTemplate"));
            let model = rea_engine::parse_model(&source);
            assert!(model.is_ok(), "{template}: {:?}", model.err());
        }
    }

    #[test]
    fn file_browser_rename_duplicate_delete_and_guards() {
        let pid = std::process::id();
        let base = format!("UiFileOps{pid}");
        let renamed = format!("UiFileOpsRen{pid}");
        let created = create_model(base, "blank".into()).unwrap();
        let renamed_path = rename_model(created.clone(), renamed).unwrap();
        assert_eq!(renamed_path, format!("solutions/UiFileOpsRen{pid}.rea"));
        assert!(root().join(&renamed_path).is_file());
        assert!(!root().join(&created).exists());

        let dup = duplicate_model("examples/switch.rea".into()).unwrap();
        assert!(dup.starts_with("solutions/switch_copy"), "dup={dup}");
        assert!(root().join(&dup).is_file());
        let dup2 = duplicate_model("examples/switch.rea".into()).unwrap();
        assert_ne!(dup, dup2);

        assert!(rename_model("examples/switch.rea".into(), "Hack".into()).is_err());
        assert!(delete_model("examples/switch.rea".into()).is_err());
        assert!(duplicate_model("../outside.rea".into()).is_err());
        assert!(rename_model(renamed_path.clone(), "bad name".into()).is_err());

        delete_model(renamed_path).unwrap();
        let _ = fs::remove_file(root().join(&dup));
        let _ = fs::remove_file(root().join(&dup2));
    }

    #[test]
    fn simulation_preview_runs_gillespie() {
        let out = run_simulation_preview("examples/switch.rea".into(), 5, Some(1))
            .expect("simulation preview should work");
        assert!(!out.is_empty());
        assert!(out.to_lowercase().contains("switch") || out.contains("A") || out.contains("B"));
    }

    #[test]
    fn structured_simulation_trace_works() {
        let source = read_model("examples/switch.rea".into()).unwrap();
        let sim = tauri::async_runtime::block_on(simulate_trace(source, Some(8), Some(3)))
            .expect("simulate_trace should work");
        assert_eq!(sim.trace.len(), 9);
        assert!(!sim.deadlocked);
        assert!(sim.total_time > 0.0);
        assert_eq!(sim.species.len(), 2);
    }

    #[test]
    fn structured_ensemble_trace_works() {
        let source = read_model("examples/switch.rea".into()).unwrap();
        let ens = tauri::async_runtime::block_on(simulate_ensemble(
            source,
            Some(10),
            Some(12),
            Some(7),
        ))
        .expect("simulate_ensemble should work");
        assert_eq!(ens.runs, 12);
        assert_eq!(ens.points.len(), 81);
        assert_eq!(ens.deadlock_runs, 0);
        for point in &ens.points {
            let total: f64 = point.mean.iter().sum();
            assert!((total - 1.0).abs() < 1e-9);
        }
    }

    #[test]
    fn certificate_checker_accepts_exported_and_rejects_broken_json() {
        let issued = certify_model("examples/switch.rea".into(), None);
        let json = issued
            .certificate_json
            .expect("certify_model returns certificate JSON");
        let checked = tauri::async_runtime::block_on(check_certificate_json(
            json,
            Some(20_000),
            Some(false),
        ))
        .expect("check_certificate_json should run");
        assert!(checked.ok, "check-cert output: {}", checked.output);
        assert!(!checked.output.is_empty());

        let broken = tauri::async_runtime::block_on(check_certificate_json(
            "{not json".into(),
            None,
            None,
        ))
        .expect("broken JSON should still return a report");
        assert!(!broken.ok);
        assert!(!broken.output.is_empty());
    }

    #[test]
    fn export_artifact_sanitizes_and_deduplicates_names() {
        let dir = std::env::temp_dir().join(format!(
            "rea-studio-export-test-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        let dest = Some(dir.to_string_lossy().to_string());
        let first = export_artifact(
            "../../evil name.json".into(),
            "{\"a\":1}".into(),
            dest.clone(),
        )
        .unwrap();
        let second = export_artifact("evil_name.json".into(), "second".into(), dest).unwrap();
        assert!(first.ends_with("evil_name.json"), "first={first}");
        assert!(second.ends_with("evil_name (2).json"), "second={second}");
        assert_eq!(fs::read_to_string(&first).unwrap(), "{\"a\":1}");
        assert!(Path::new(&first).starts_with(&dir));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn structured_ode_trace_works() {
        let source = read_model("examples/switch.rea".into()).unwrap();
        let ode = tauri::async_runtime::block_on(simulate_ode(source, Some(2.0), Some(40)))
            .expect("simulate_ode should work");
        assert_eq!(ode.trace.len(), 41);
        assert_eq!(ode.method, "RK4");
        let last = ode.trace.last().unwrap();
        let total: f64 = last.state.iter().sum();
        assert!((total - 1.0).abs() < 1e-6);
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
            certify_model,
            check_certificate_json,
            export_artifact,
            app_version,
            axiom_audit,
            check_updates,
            download_update,
            launch_update_installer,
            install_update_now,
            quit_app,
            create_model,
            rename_model,
            delete_model,
            duplicate_model,
            explore_state_space,
            simulate_trace,
            simulate_ensemble,
            simulate_ode,
            run_simulation_preview
        ])
        .run(tauri::generate_context!())
        .expect("error while running Rea Studio");
}
