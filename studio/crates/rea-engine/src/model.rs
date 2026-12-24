//! Full CRN model parser + finite state-space explorer (BFS) in Rust.
//!
//! This is the first real analysis engine slice behind the Studio State Space
//! tab. It supports species/init (including multiple scenarios), reactions with
//! stoichiometry, `unless` thresholds and conjunctive linear `when` guards,
//! and performs bounded BFS with edges, deadlocks, cycle detection and
//! truncation reporting.

use crate::{normalize_readability, strip_comments};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GuardModel {
    pub weights: Vec<i64>,
    pub rhs: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ReactionModel {
    pub name: String,
    pub react: Vec<u32>,
    pub prod: Vec<u32>,
    pub limits: Vec<u32>,
    pub guards: Vec<GuardModel>,
}

#[derive(Debug, Clone)]
pub struct Model {
    pub name: String,
    pub species: Vec<String>,
    pub species_index: HashMap<String, usize>,
    pub inits: Vec<Vec<u64>>,
    pub reactions: Vec<ReactionModel>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StateNode {
    pub id: usize,
    pub state: Vec<u64>,
    pub deadlock: bool,
    pub enabled: Vec<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StateEdge {
    pub source: usize,
    pub target: usize,
    pub reaction: usize,
    pub reaction_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StateCycle {
    pub nodes: Vec<usize>,
    pub edges: Vec<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StateSpaceResult {
    pub network: String,
    pub species: Vec<String>,
    pub reaction_names: Vec<String>,
    pub states: Vec<StateNode>,
    pub edges: Vec<StateEdge>,
    pub initial: usize,
    pub deadlocks: Vec<usize>,
    pub has_cycle: bool,
    pub cycle: Option<StateCycle>,
    pub truncated: bool,
    pub init_index: usize,
    pub available_inits: usize,
}

fn is_ident(text: &str) -> bool {
    let mut chars = text.chars();
    match chars.next() {
        Some(c) if c.is_ascii_alphabetic() || c == '_' => {}
        _ => return false,
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

fn parse_side(text: &str, model: &Model, errors: &mut Vec<String>) -> Vec<u32> {
    let mut out = vec![0u32; model.species.len()];
    let trimmed = text.trim();
    if trimmed.is_empty() || trimmed == "0" {
        return out;
    }
    for raw_term in trimmed.split('+') {
        let term = raw_term.trim();
        if term.is_empty() || term == "0" {
            continue;
        }
        let cleaned = term.replace('*', " ");
        let parts: Vec<&str> = cleaned.split_whitespace().collect();
        let (coef, name) = match parts.as_slice() {
            [name] => (1u32, *name),
            [coef, name] => match coef.parse::<u32>() {
                Ok(c) => (c, *name),
                Err(_) => {
                    errors.push(format!("не понимаю коэффициент '{coef}' в '{term}'"));
                    continue;
                }
            },
            _ => {
                errors.push(format!("не понимаю слагаемое '{term}'"));
                continue;
            }
        };
        match model.species_index.get(name) {
            Some(&idx) => out[idx] += coef,
            None => errors.push(format!("вид '{name}' не объявлен")),
        }
    }
    out
}

/// Parse a linear affine expression `2 A + B - 3` into `(weights, const)`.
fn parse_affine(text: &str, model: &Model) -> Result<(Vec<i64>, i64), String> {
    let mut weights = vec![0i64; model.species.len()];
    let mut constant = 0i64;
    let chars: Vec<char> = text.chars().collect();
    let mut i = 0usize;
    let mut sign: i64 = 1;
    let mut any = false;
    while i < chars.len() {
        while i < chars.len() && chars[i].is_whitespace() {
            i += 1;
        }
        if i >= chars.len() {
            break;
        }
        if chars[i] == '+' || chars[i] == '-' {
            sign = if chars[i] == '-' { -1 } else { 1 };
            i += 1;
            while i < chars.len() && chars[i].is_whitespace() {
                i += 1;
            }
        }
        let start = i;
        while i < chars.len() && chars[i].is_ascii_digit() {
            i += 1;
        }
        let has_number = i > start;
        let number: i64 = if has_number {
            chars[start..i]
                .iter()
                .collect::<String>()
                .parse::<i64>()
                .map_err(|e| format!("некорректное число в '{text}': {e}"))?
        } else {
            1
        };
        while i < chars.len() && chars[i].is_whitespace() {
            i += 1;
        }
        if i < chars.len() && chars[i] == '*' {
            i += 1;
            while i < chars.len() && chars[i].is_whitespace() {
                i += 1;
            }
        }
        let name_start = i;
        while i < chars.len() && (chars[i].is_ascii_alphanumeric() || chars[i] == '_') {
            i += 1;
        }
        if i > name_start {
            let name: String = chars[name_start..i].iter().collect();
            if !has_number && name.chars().all(|c| c.is_ascii_digit()) {
                // Only digits were read; treated as number below if not species.
            }
            let Some(&idx) = model.species_index.get(&name) else {
                return Err(format!("вид '{name}' не объявлен в выражении '{text}'"));
            };
            weights[idx] += sign * number;
            any = true;
        } else if has_number {
            constant += sign * number;
            any = true;
        } else {
            return Err(format!("не понимаю выражение '{text}'"));
        }
        sign = 1;
    }
    if !any && !text.trim().is_empty() {
        return Err(format!("пустое выражение '{text}'"));
    }
    Ok((weights, constant))
}

fn find_comparison(text: &str) -> Option<(usize, &'static str, usize)> {
    let bytes = text.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        if i + 1 < bytes.len() {
            match &text[i..i + 2] {
                "<=" => return Some((i, "<=", i + 2)),
                ">=" => return Some((i, ">=", i + 2)),
                "!=" => return Some((i, "!=", i + 2)),
                _ => {}
            }
        }
        match bytes[i] as char {
            '<' => return Some((i, "<", i + 1)),
            '>' => return Some((i, ">", i + 1)),
            '=' => return Some((i, "=", i + 1)),
            _ => i += 1,
        }
    }
    None
}

fn normalize_comparison(
    left: (&[i64], i64),
    op: &str,
    right: (&[i64], i64),
) -> Result<Vec<GuardModel>, String> {
    let wl = left.0;
    let cl = left.1;
    let wr = right.0;
    let cr = right.1;
    let diff_w = |a: &[i64], b: &[i64]| -> Vec<i64> {
        a.iter().zip(b.iter()).map(|(x, y)| x - y).collect()
    };
    match op {
        "<=" => Ok(vec![GuardModel { weights: diff_w(wl, wr), rhs: cr - cl }]),
        "<" => Ok(vec![GuardModel { weights: diff_w(wl, wr), rhs: cr - cl - 1 }]),
        ">=" => Ok(vec![GuardModel { weights: diff_w(wr, wl), rhs: cl - cr }]),
        ">" => Ok(vec![GuardModel { weights: diff_w(wr, wl), rhs: cl - cr - 1 }]),
        "=" => Ok(vec![
            GuardModel { weights: diff_w(wl, wr), rhs: cr - cl },
            GuardModel { weights: diff_w(wr, wl), rhs: cl - cr },
        ]),
        "!=" => Err("оператор '!=' не поддержан в when-guard".to_string()),
        _ => Err(format!("неизвестный оператор сравнения '{op}'")),
    }
}

fn parse_limits(text: &str, model: &Model) -> Result<Vec<u32>, String> {
    let mut limits = vec![0u32; model.species.len()];
    for raw in text.split(',') {
        let item = raw.trim();
        if item.is_empty() {
            return Err("пустой элемент в unless".to_string());
        }
        let mut name = item;
        let mut limit = 1u32;
        if let Some(pos) = item.find(">=") {
            name = item[..pos].trim();
            limit = item[pos + 2..]
                .trim()
                .parse::<u32>()
                .map_err(|_| format!("некорректный порог в '{item}'"))?;
        } else if let Some(pos) = item.find('>') {
            name = item[..pos].trim();
            let k = item[pos + 1..]
                .trim()
                .parse::<u32>()
                .map_err(|_| format!("некорректный порог в '{item}'"))?;
            limit = k + 1;
        }
        if !is_ident(name) {
            return Err(format!("не понимаю условие unless '{item}'"));
        }
        let Some(&idx) = model.species_index.get(name) else {
            return Err(format!("вид '{name}' не объявлен в unless"));
        };
        limits[idx] = limit;
    }
    Ok(limits)
}

fn parse_when(text: &str, model: &Model) -> Result<Vec<GuardModel>, String> {
    let mut guards = Vec::new();
    for raw in text.split(',') {
        let item = raw.trim();
        if item.is_empty() {
            return Err("пустой элемент в when".to_string());
        }
        let Some((pos, op, end)) = find_comparison(item) else {
            return Err(format!("в when ожидается сравнение, получено '{item}'"));
        };
        let left = parse_affine(item[..pos].trim(), model)?;
        let right = parse_affine(item[end..].trim(), model)?;
        guards.extend(normalize_comparison((&left.0, left.1), op, (&right.0, right.1))?);
    }
    Ok(guards)
}

fn split_conditions(body: &str) -> (String, Option<String>, Option<String>) {
    let mut cutoff = body.len();
    for kw in [" unless ", " when "] {
        if let Some(pos) = body.find(kw) {
            cutoff = cutoff.min(pos);
        }
    }
    let core = body[..cutoff].trim().to_string();
    let mut unless: Option<String> = None;
    let mut when: Option<String> = None;
    let mut rest = body[cutoff..].trim();
    while !rest.is_empty() {
        if let Some(after) = rest.strip_prefix("unless ") {
            if let Some(pos) = after.find(" when ") {
                unless = Some(after[..pos].trim().to_string());
                rest = after[pos..].trim();
            } else {
                unless = Some(after.trim().to_string());
                rest = "";
            }
        } else if let Some(after) = rest.strip_prefix("when ") {
            if let Some(pos) = after.find(" unless ") {
                when = Some(after[..pos].trim().to_string());
                rest = after[pos..].trim();
            } else {
                when = Some(after.trim().to_string());
                rest = "";
            }
        } else {
            break;
        }
    }
    (core, unless, when)
}

fn parse_reaction_line(
    content: &str,
    candidate: bool,
    model: &mut Model,
    errors: &mut Vec<String>,
) {
    let keyword = if candidate {
        "candidate"
    } else {
        "reaction"
    };
    let after = content.strip_prefix(keyword).unwrap_or("").trim_start();
    let mut header_name: Option<String> = None;
    let mut body = after.to_string();
    if let Some(colon) = after.find(':') {
        let arrow = after.find("->");
        if arrow.is_none() || colon < arrow.unwrap() {
            let head = after[..colon].trim();
            body = after[colon + 1..].trim_start().to_string();
            let name_part = head.split('[').next().unwrap_or("").trim();
            if !name_part.is_empty() {
                header_name = Some(name_part.to_string());
            }
        }
    }
    let (core, unless, when) = split_conditions(&body);
    let Some((lhs, rhs)) = core.split_once("->") else {
        errors.push(format!("в реакции ожидается '->': {content}"));
        return;
    };
    let react = parse_side(lhs, model, errors);
    let prod = parse_side(rhs, model, errors);
    let limits = match unless {
        Some(text) => match parse_limits(&text, model) {
            Ok(l) => l,
            Err(e) => {
                errors.push(e);
                vec![0; model.species.len()]
            }
        },
        None => vec![0; model.species.len()],
    };
    let guards = match when {
        Some(text) => match parse_when(&text, model) {
            Ok(g) => g,
            Err(e) => {
                errors.push(e);
                Vec::new()
            }
        },
        None => Vec::new(),
    };
    let name = header_name.unwrap_or_else(|| format!("r{}", model.reactions.len() + 1));
    model.reactions.push(ReactionModel {
        name,
        react,
        prod,
        limits,
        guards,
    });
}

fn parse_init_values(
    text: &str,
    model: &Model,
    extra: &mut Vec<Vec<u64>>,
) -> Result<(), String> {
    let body = text.trim();
    let (assign_part, sweep) = if let Some(pos) = body.find(" for ") {
        (&body[..pos], Some(&body[pos + 5..]))
    } else {
        (body, None)
    };
    if let Some(sweep_text) = sweep {
        // init A = k, B = 0 for k in 1..5
        let Some((var, range)) = sweep_text.split_once(" in ") else {
            return Err(format!("не понимаю init sweep: '{text}'"));
        };
        let var = var.trim();
        let Some((lo_s, hi_s)) = range.trim().split_once("..") else {
            return Err(format!("не понимаю диапазон init sweep: '{text}'"));
        };
        let lo: u64 = lo_s.trim().parse().map_err(|_| "некорректное начало диапазона".to_string())?;
        let hi: u64 = hi_s.trim().parse().map_err(|_| "некорректный конец диапазона".to_string())?;
        if hi < lo || hi - lo > 1000 {
            return Err("некорректный или слишком большой диапазон init sweep".to_string());
        }
        for value in lo..=hi {
            let mut parts: Vec<String> = Vec::new();
            for segment in assign_part.split(',') {
                if let Some((name, val)) = segment.split_once('=') {
                    let name = name.trim();
                    let val = if val.trim() == var {
                        value.to_string()
                    } else {
                        val.trim().to_string()
                    };
                    parts.push(format!("{name} = {val}"));
                }
            }
            parse_init_values(&parts.join(", "), model, extra)?;
        }
        return Ok(());
    }
    let mut state = vec![0u64; model.species.len()];
    for part in assign_part.split(',') {
        let item = part.trim();
        if item.is_empty() {
            continue;
        }
        let Some((name, val)) = item.split_once('=') else {
            return Err(format!("не понимаю init '{item}'"));
        };
        let name = name.trim();
        let val: u64 = val
            .trim()
            .parse()
            .map_err(|_| format!("некорректное значение в init '{item}'"))?;
        let Some(&idx) = model.species_index.get(name) else {
            return Err(format!("вид '{name}' не объявлен в init"));
        };
        state[idx] = val;
    }
    extra.push(state);
    Ok(())
}

/// Parse a Rea source file into a full transition-network model.
pub fn parse_model(source: &str) -> Result<Model, String> {
    let (lines, unclosed) = strip_comments(source);
    if let Some(line) = unclosed {
        return Err(format!("незакрытый блочный комментарий (строка {line})"));
    }
    let mut model = Model {
        name: String::new(),
        species: Vec::new(),
        species_index: HashMap::new(),
        inits: Vec::new(),
        reactions: Vec::new(),
    };
    let mut errors: Vec<String> = Vec::new();
    for (idx, raw) in lines.iter().enumerate() {
        let lineno = idx + 1;
        let content = normalize_readability(raw).trim().to_string();
        if content.is_empty() {
            continue;
        }
        if let Some(rest) = content.strip_prefix("network") {
            let name = rest.trim();
            if is_ident(name) {
                model.name = name.to_string();
            } else {
                errors.push(format!("строка {lineno}: ожидается 'network Имя'"));
            }
        } else if let Some(rest) = content.strip_prefix("species") {
            let body = rest.trim();
            let parts: Vec<&str> = if body.contains(',') {
                body.split(',').map(|p| p.trim()).collect()
            } else {
                body.split_whitespace().collect()
            };
            for name in parts {
                if !is_ident(name) {
                    errors.push(format!("строка {lineno}: некорректное имя вида '{name}'"));
                    continue;
                }
                if !model.species_index.contains_key(name) {
                    let id = model.species.len();
                    model.species.push(name.to_string());
                    model.species_index.insert(name.to_string(), id);
                }
            }
        } else if let Some(rest) = content.strip_prefix("init") {
            let mut parsed_inits = Vec::new();
            match parse_init_values(rest, &model, &mut parsed_inits) {
                Ok(()) => model.inits.extend(parsed_inits),
                Err(e) => errors.push(format!("строка {lineno}: {e}")),
            }
        } else if content.starts_with("reaction") || content.starts_with("candidate") {
            let candidate = content.starts_with("candidate");
            if !candidate {
                parse_reaction_line(&content, false, &mut model, &mut errors);
            }
        }
    }
    if model.name.is_empty() {
        errors.push("в файле нет строки 'network Имя'".to_string());
    }
    if model.species.is_empty() {
        errors.push("в файле нет строки 'species ...'".to_string());
    }
    if model.inits.is_empty() {
        model.inits.push(vec![0u64; model.species.len()]);
    }
    if !errors.is_empty() {
        return Err(errors.join("; "));
    }
    Ok(model)
}

fn enabled(_model: &Model, rxn: &ReactionModel, state: &[u64]) -> bool {
    for (i, &need) in rxn.react.iter().enumerate() {
        if need as u64 > state[i] {
            return false;
        }
    }
    for (i, &lim) in rxn.limits.iter().enumerate() {
        if lim != 0 && state[i] >= lim as u64 {
            return false;
        }
    }
    for guard in &rxn.guards {
        let mut sum: i128 = 0;
        for (w, &x) in guard.weights.iter().zip(state.iter()) {
            sum += (*w as i128) * (x as i128);
        }
        if sum > guard.rhs as i128 {
            return false;
        }
    }
    true
}

fn fire(model: &Model, rxn: &ReactionModel, state: &[u64]) -> Vec<u64> {
    let mut next = state.to_vec();
    for i in 0..model.species.len() {
        next[i] = next[i] - rxn.react[i] as u64 + rxn.prod[i] as u64;
    }
    next
}

fn find_cycle_witness(node_count: usize, edges: &[StateEdge]) -> Option<StateCycle> {
    if node_count == 0 {
        return None;
    }
    let mut indeg = vec![0usize; node_count];
    let mut outgoing: Vec<Vec<(usize, usize)>> = vec![Vec::new(); node_count];
    for (ei, e) in edges.iter().enumerate() {
        if e.source < node_count && e.target < node_count {
            outgoing[e.source].push((ei, e.target));
            indeg[e.target] += 1;
        }
    }
    // Kahn peeling: nodes left with nonzero indegree contain all cycles.
    let mut queue: VecDeque<usize> = indeg
        .iter()
        .enumerate()
        .filter_map(|(i, &d)| if d == 0 { Some(i) } else { None })
        .collect();
    let mut removed = vec![false; node_count];
    while let Some(u) = queue.pop_front() {
        removed[u] = true;
        for &(_, v) in &outgoing[u] {
            indeg[v] -= 1;
            if indeg[v] == 0 {
                queue.push_back(v);
            }
        }
    }
    let leftover = |i: usize| !removed[i];
    let mut done = vec![false; node_count];
    for start in 0..node_count {
        if !leftover(start) || done[start] {
            continue;
        }
        let mut local_pos: HashMap<usize, usize> = HashMap::new();
        let mut path_nodes: Vec<usize> = Vec::new();
        let mut path_edges: Vec<usize> = Vec::new();
        let mut cur = start;
        loop {
            if !leftover(cur) || done[cur] {
                break;
            }
            if let Some(&pos) = local_pos.get(&cur) {
                return Some(StateCycle {
                    nodes: path_nodes[pos..].to_vec(),
                    edges: path_edges[pos..].to_vec(),
                });
            }
            local_pos.insert(cur, path_nodes.len());
            path_nodes.push(cur);
            let next = outgoing[cur]
                .iter()
                .find(|(_, t)| leftover(*t) && !done[*t])
                .copied();
            match next {
                Some((ei, target)) => {
                    path_edges.push(ei);
                    cur = target;
                }
                None => break,
            }
        }
        for node in path_nodes {
            done[node] = true;
        }
    }
    None
}

/// Bounded BFS over the reachable state space of a Rea model.
pub fn explore_state_space(
    source: &str,
    cap: usize,
    init_index: usize,
) -> Result<StateSpaceResult, String> {
    let model = parse_model(source)?;
    let actual_cap = cap.max(1);
    let actual_init = init_index.min(model.inits.len() - 1);
    let initial_state = model.inits[actual_init].clone();
    let mut states: Vec<StateNode> = Vec::new();
    let mut edges: Vec<StateEdge> = Vec::new();
    let mut index: HashMap<Vec<u64>, usize> = HashMap::new();
    let mut queue: VecDeque<usize> = VecDeque::new();
    let mut truncated = false;

    index.insert(initial_state.clone(), 0);
    states.push(StateNode {
        id: 0,
        state: initial_state,
        deadlock: false,
        enabled: Vec::new(),
    });
    queue.push_back(0);

    while let Some(u) = queue.pop_front() {
        let state = states[u].state.clone();
        let mut enabled_indices = Vec::new();
        for (ri, rxn) in model.reactions.iter().enumerate() {
            if !enabled(&model, rxn, &state) {
                continue;
            }
            enabled_indices.push(ri);
            let next = fire(&model, rxn, &state);
            let target = if let Some(&v) = index.get(&next) {
                v
            } else {
                if states.len() >= actual_cap {
                    truncated = true;
                    continue;
                }
                let v = states.len();
                index.insert(next.clone(), v);
                states.push(StateNode {
                    id: v,
                    state: next,
                    deadlock: false,
                    enabled: Vec::new(),
                });
                queue.push_back(v);
                v
            };
            edges.push(StateEdge {
                source: u,
                target,
                reaction: ri,
                reaction_name: rxn.name.clone(),
            });
        }
        states[u].enabled = enabled_indices;
        states[u].deadlock = states[u].enabled.is_empty();
    }

    let deadlocks: Vec<usize> = states
        .iter()
        .filter(|s| s.deadlock)
        .map(|s| s.id)
        .collect();
    let cycle = find_cycle_witness(states.len(), &edges);
    let has_cycle = cycle.is_some();
    Ok(StateSpaceResult {
        network: model.name,
        species: model.species,
        reaction_names: model.reactions.iter().map(|r| r.name.clone()).collect(),
        states,
        edges,
        initial: 0,
        deadlocks,
        has_cycle,
        cycle,
        truncated,
        init_index: actual_init,
        available_inits: model.inits.len(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const SWITCH: &str = r#"
        network Switch
        species A, B
        init A = 1, B = 0
        reaction toB: A -> B
        reaction toA: B -> A
    "#;

    #[test]
    fn parses_model_and_explores_switch() {
        let graph = explore_state_space(SWITCH, 100, 0).unwrap();
        assert_eq!(graph.network, "Switch");
        assert_eq!(graph.species, vec!["A", "B"]);
        assert_eq!(graph.states.len(), 2);
        assert_eq!(graph.edges.len(), 2);
        assert!(graph.has_cycle);
        let cycle = graph.cycle.expect("switch has cycle witness");
        assert_eq!(cycle.nodes.len(), 2);
        assert_eq!(cycle.edges.len(), 2);
        assert!(graph.deadlocks.is_empty());
        assert!(!graph.truncated);
    }

    #[test]
    fn supports_guards_limits_and_multiple_inits() {
        let src = r#"
            network Guarded
            species A, B, C
            init A = 3, B = 0, C = 0
            init A = 1, B = 0, C = 0
            reaction r: A -> B + C unless C >= 2 when A + B <= 5
        "#;
        let model = parse_model(src).unwrap();
        assert_eq!(model.inits.len(), 2);
        assert_eq!(model.reactions[0].limits[2], 2);
        assert_eq!(model.reactions[0].guards.len(), 1);
        let g0 = explore_state_space(src, 100, 0).unwrap();
        assert_eq!(g0.states.len(), 3); // C=0 -> C=1 -> C=2 (blocked)
        assert_eq!(g0.deadlocks.len(), 1);
        let g1 = explore_state_space(src, 100, 1).unwrap();
        assert_eq!(g1.states.len(), 2);
        assert_eq!(g1.available_inits, 2);
    }

    #[test]
    fn reports_truncation_at_cap() {
        let src = r#"
            network Grow
            species A, B
            init A = 1, B = 0
            reaction grow: A -> A + B
        "#;
        let graph = explore_state_space(src, 5, 0).unwrap();
        assert_eq!(graph.states.len(), 5);
        assert!(graph.truncated);
    }

    #[test]
    fn parses_init_sweep() {
        let src = r#"
            network Sweep
            species A, B
            init A = k, B = 0 for k in 1..3
            reaction r: A -> B
        "#;
        let model = parse_model(src).unwrap();
        assert_eq!(model.inits.len(), 3);
        assert_eq!(model.inits[0][0], 1);
        assert_eq!(model.inits[2][0], 3);
    }
}
