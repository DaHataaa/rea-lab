use std::fs;
use std::path::PathBuf;

fn repo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .find(|p| p.join("Rea").join("Semantics.lean").is_file())
        .expect("rea-lab root")
        .to_path_buf()
}

#[test]
fn parses_and_explores_all_project_models() {
    let root = repo_root();
    let mut checked = 0usize;
    for folder in ["examples", "corpus", "solutions"] {
        let dir = root.join(folder);
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries {
            let path = entry.unwrap().path();
            if path.extension().and_then(|e| e.to_str()) != Some("rea") {
                continue;
            }
            let source = fs::read_to_string(&path).unwrap();
            let graph = rea_engine::explore_state_space(&source, 300, 0)
                .unwrap_or_else(|e| panic!("{}: {e}", path.display()));
            assert!(!graph.states.is_empty(), "{}: empty state space", path.display());
            assert!(graph.initial < graph.states.len());
            checked += 1;
        }
    }
    assert!(checked >= 40, "expected to check all models, got {checked}");
}

#[test]
fn switch_example_has_two_state_cycle() {
    let root = repo_root();
    let source = fs::read_to_string(root.join("examples").join("switch.rea")).unwrap();
    let graph = rea_engine::explore_state_space(&source, 100, 0).unwrap();
    assert_eq!(graph.states.len(), 2);
    assert_eq!(graph.edges.len(), 2);
    assert!(graph.has_cycle);
    assert!(graph.deadlocks.is_empty());
}

#[test]
fn guard_and_threshold_examples_explore() {
    let root = repo_root();
    for name in ["guard.rea", "threshold.rea", "lyapunov.rea", "inhibit.rea"] {
        let source = fs::read_to_string(root.join("examples").join(name)).unwrap();
        let graph = rea_engine::explore_state_space(&source, 1000, 0)
            .unwrap_or_else(|e| panic!("{name}: {e}"));
        assert!(!graph.states.is_empty());
        assert!(graph.edges.len() >= graph.states.len().saturating_sub(1));
    }
}
