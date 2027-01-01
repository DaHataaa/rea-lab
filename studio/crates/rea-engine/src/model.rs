//! Full CRN model parser + finite state-space explorer (BFS) in Rust.
//!
//! This is the first real analysis engine slice behind the Studio State Space
//! tab. It supports species/init (including multiple scenarios), reactions with
//! stoichiometry, `unless` thresholds and conjunctive linear `when` guards,
//! and performs bounded BFS with edges, deadlocks, cycle detection and
//! truncation reporting.

use crate::{claim_shorthand_kind, split_statements, starts_keyword, strip_keyword};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GuardModel {
    pub weights: Vec<i64>,
    pub rhs: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReactionModel {
    pub name: String,
    pub react: Vec<u32>,
    pub prod: Vec<u32>,
    pub limits: Vec<u32>,
    pub guards: Vec<GuardModel>,
    pub rate: f64,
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

fn split_trailing_csv(text: &str) -> Vec<&str> {
    let mut items: Vec<&str> = text.split(',').map(|p| p.trim()).collect();
    if items.len() > 1 && items.last() == Some(&"") {
        items.pop();
    }
    items
}

fn parse_limits(text: &str, model: &Model) -> Result<Vec<u32>, String> {
    let mut limits = vec![0u32; model.species.len()];
    for item in split_trailing_csv(text) {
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
    for item in split_trailing_csv(text) {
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
    let after = if candidate {
        match strip_keyword(content, "candidate") {
            Some(rest) => rest,
            None => {
                errors.push(format!("в candidate ожидается 'candidate [имя]: ...': {content}"));
                return;
            }
        }
    } else if let Some(rest) = strip_keyword(content, "reaction") {
        rest
    } else {
        content.trim_start()
    };
    let mut header_name: Option<String> = None;
    let mut header_rate = false;
    let mut rate = 1.0f64;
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
            if let Some(bracket) = head.find('[') {
                if let Some(end) = head[bracket..].find(']') {
                    let inside = &head[bracket + 1..bracket + end];
                    if let Some(eq) = inside.find('=') {
                        match inside[eq + 1..].trim().parse::<f64>() {
                            Ok(parsed) if parsed > 0.0 => {
                                rate = parsed;
                                header_rate = true;
                            }
                            _ => errors.push(format!(
                                "некорректный rate в заголовке реакции '{head}'"
                            )),
                        }
                    }
                }
            }
        }
    }
    let (core_raw, unless, when) = split_conditions(&body);
    let mut core = core_raw.trim().to_string();
    // Compact rate suffix before the arrow: `A -> B @ 2.5`.
    if let Some(at) = core.rfind('@') {
        let suffix = core[at + 1..].trim().to_string();
        match suffix.parse::<f64>() {
            Ok(parsed) if parsed > 0.0 => {
                if header_rate {
                    errors.push("rate указан дважды: в заголовке и после '@'".to_string());
                } else {
                    rate = parsed;
                }
            }
            _ => errors.push(format!(
                "после '@' ожидается положительный rate, получено '{suffix}'"
            )),
        }
        core = core[..at].trim().to_string();
    }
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
        rate,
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
        let range = range.trim();
        let (range_part, step_part) = match range.split_once(" step ") {
            Some((r, s)) => (r.trim(), Some(s.trim())),
            None => (range, None),
        };
        let Some((lo_s, hi_s)) = range_part.split_once("..") else {
            return Err(format!("не понимаю диапазон init sweep: '{text}'"));
        };
        let lo: u64 = lo_s.trim().parse().map_err(|_| "некорректное начало диапазона".to_string())?;
        let hi: u64 = hi_s.trim().parse().map_err(|_| "некорректный конец диапазона".to_string())?;
        let step: u64 = match step_part {
            Some(s) => s.parse().map_err(|_| "некорректный шаг sweep".to_string())?,
            None => 1,
        };
        if step == 0 {
            return Err("шаг sweep должен быть положительным".to_string());
        }
        if hi < lo {
            return Err("некорректный диапазон init sweep: конец меньше начала".to_string());
        }
        let count = (hi - lo) / step + 1;
        if count > 1001 {
            return Err("некорректный или слишком большой диапазон init sweep".to_string());
        }
        for value in (lo..=hi).step_by(step as usize) {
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
    let (statements, unclosed) = split_statements(source);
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
    for (lineno, content) in statements {
        if let Some(rest) =
            strip_keyword(&content, "network").or_else(|| strip_keyword(&content, "model"))
        {
            let name = rest.trim();
            if is_ident(name) {
                model.name = name.to_string();
            } else {
                errors.push(format!("строка {lineno}: ожидается 'network Имя' или 'model Имя'"));
            }
        } else if let Some(rest) = strip_keyword(&content, "species") {
            let body = rest.trim();
            let mut parts: Vec<&str> = if body.contains(',') {
                body.split(',').map(|p| p.trim()).collect()
            } else {
                body.split_whitespace().collect()
            };
            if parts.len() > 1 && parts.last() == Some(&"") {
                parts.pop();
            }
            for name in parts {
                if name.is_empty() {
                    continue;
                }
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
        } else if starts_keyword(&content, "init") || starts_keyword(&content, "scenario") {
            let is_scenario = starts_keyword(&content, "scenario");
            let raw_rest = if is_scenario {
                &content["scenario".len()..]
            } else {
                &content["init".len()..]
            };
            let mut rest = raw_rest.trim_start();
            if let Some(after) = rest.strip_prefix(':') {
                rest = after.trim_start();
            } else if is_scenario {
                if let Some(colon) = rest.find(':') {
                    let candidate_name = rest[..colon].trim();
                    if is_ident(candidate_name) {
                        rest = rest[colon + 1..].trim_start();
                    }
                }
            }
            let mut parsed_inits = Vec::new();
            match parse_init_values(rest, &model, &mut parsed_inits) {
                Ok(()) => model.inits.extend(parsed_inits),
                Err(e) => errors.push(format!("строка {lineno}: {e}")),
            }
        } else if starts_keyword(&content, "candidate") || starts_keyword(&content, "reaction") {
            let candidate = starts_keyword(&content, "candidate");
            if !candidate {
                parse_reaction_line(&content, false, &mut model, &mut errors);
            }
        } else if starts_keyword(&content, "check") || claim_shorthand_kind(&content).is_some() {
            // Claims are handled by the proof/certificate pipeline, not the state engine.
        } else if content.contains("->") {
            parse_reaction_line(&content, false, &mut model, &mut errors);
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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SimStep {
    pub step: usize,
    pub reaction: Option<usize>,
    pub reaction_name: Option<String>,
    pub state: Vec<u64>,
    pub time: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SimulationResult {
    pub network: String,
    pub species: Vec<String>,
    pub trace: Vec<SimStep>,
    pub total_time: f64,
    pub deadlocked: bool,
    pub requested_steps: usize,
    pub seed: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EnsemblePoint {
    pub time: f64,
    pub mean: Vec<f64>,
    pub p10: Vec<f64>,
    pub p50: Vec<f64>,
    pub p90: Vec<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EnsembleSpeciesSummary {
    pub name: String,
    pub final_mean: f64,
    pub final_std: f64,
    pub final_min: f64,
    pub final_max: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EnsembleResult {
    pub network: String,
    pub species: Vec<String>,
    pub runs: usize,
    pub requested_steps: usize,
    pub seed: u64,
    pub grid_points: usize,
    pub horizon: f64,
    pub points: Vec<EnsemblePoint>,
    pub summaries: Vec<EnsembleSpeciesSummary>,
    pub deadlock_runs: usize,
    pub mean_events: f64,
    pub mean_total_time: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OdePoint {
    pub time: f64,
    pub state: Vec<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OdeResult {
    pub network: String,
    pub species: Vec<String>,
    pub trace: Vec<OdePoint>,
    pub total_time: f64,
    pub steps: usize,
    pub method: String,
}

struct SimRng {
    state: u64,
}

impl SimRng {
    fn new(seed: u64) -> Self {
        Self {
            state: seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407),
        }
    }
    fn next_u64(&mut self) -> u64 {
        let mut x = self.state;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.state = x;
        x.wrapping_mul(2685821657736338717)
    }
    fn next_f64(&mut self) -> f64 {
        (self.next_u64() >> 11) as f64 / ((1u64 << 53) as f64)
    }
}

fn comb_f64(n: u64, k: u32) -> f64 {
    if k == 0 {
        return 1.0;
    }
    if n < k as u64 {
        return 0.0;
    }
    let kk = (k as u64).min(n - k as u64) as u64;
    let mut result = 1.0f64;
    for i in 0..kk {
        result *= (n - i) as f64 / (i + 1) as f64;
    }
    result
}

fn simulate_model(model: &Model, steps: usize, seed: u64) -> SimulationResult {
    let requested_steps = steps.clamp(1, 5000);
    let actual_seed = seed;
    let mut rng = SimRng::new(actual_seed ^ 0x9e3779b97f4a7c15);
    let mut state = model.inits[0].clone();
    let mut trace = vec![SimStep {
        step: 0,
        reaction: None,
        reaction_name: None,
        state: state.clone(),
        time: 0.0,
    }];
    let mut time = 0.0f64;
    let mut deadlocked = false;
    for step in 1..=requested_steps {
        let mut candidates: Vec<(usize, f64)> = Vec::new();
        for (ri, rxn) in model.reactions.iter().enumerate() {
            if !enabled(&model, rxn, &state) {
                continue;
            }
            let mut propensity = 1.0f64;
            for (i, &a) in rxn.react.iter().enumerate() {
                if a > 0 {
                    propensity *= comb_f64(state[i], a);
                }
            }
            let weight = propensity * rxn.rate;
            if weight > 0.0 {
                candidates.push((ri, weight));
            }
        }
        let total: f64 = candidates.iter().map(|(_, w)| *w).sum();
        if candidates.is_empty() || total <= 0.0 {
            deadlocked = true;
            break;
        }
        let u = rng.next_f64().max(1e-12);
        time += -u.ln() / total;
        let mut target = rng.next_f64() * total;
        let mut chosen = candidates.last().map(|(ri, _)| *ri).unwrap_or(0);
        for (ri, weight) in &candidates {
            if target <= *weight {
                chosen = *ri;
                break;
            }
            target -= *weight;
        }
        let rxn = &model.reactions[chosen];
        state = fire(&model, rxn, &state);
        trace.push(SimStep {
            step,
            reaction: Some(chosen),
            reaction_name: Some(rxn.name.clone()),
            state: state.clone(),
            time,
        });
    }
    SimulationResult {
        network: model.name.clone(),
        species: model.species.clone(),
        trace,
        total_time: time,
        deadlocked,
        requested_steps,
        seed: actual_seed,
    }
}

/// Gillespie stochastic simulation on the Rust engine model (combinatorial
/// propensities, same rule as the Python reference `rea_lang sim`), with
/// explicit time stamps and structured trace for Studio charts.
pub fn simulate_gillespie(
    source: &str,
    steps: usize,
    seed: Option<u64>,
) -> Result<SimulationResult, String> {
    let model = parse_model(source)?;
    Ok(simulate_model(&model, steps, seed.unwrap_or(1)))
}

fn percentile_sorted(sorted: &[f64], p: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    if sorted.len() == 1 {
        return sorted[0];
    }
    let pos = (sorted.len() - 1) as f64 * p;
    let lo = pos.floor() as usize;
    let hi = pos.ceil() as usize;
    sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo as f64)
}

/// State of a trace at physical time `t` treating events as right-continuous
/// step functions (the value after the last event with `event.time <= t`).
fn state_at_time(trace: &[SimStep], t: f64, out: &mut [f64]) {
    let mut idx = 0usize;
    while idx + 1 < trace.len() && trace[idx + 1].time <= t + 1e-12 {
        idx += 1;
    }
    for (slot, value) in out.iter_mut().zip(trace[idx].state.iter()) {
        *slot = *value as f64;
    }
}

/// Ensemble of independent Gillespie runs for the same model.
///
/// Seeds are `seed, seed+1, …`, so run 0 is identical to `simulate_gillespie`
/// with that seed.  Trajectories are aligned on a physical-time grid over the
/// ensemble horizon and summarised as mean / p10 / p50 / p90 per species,
/// plus final-value statistics and deadlock counts.
pub fn simulate_ensemble(
    source: &str,
    steps: usize,
    runs: usize,
    seed: Option<u64>,
) -> Result<EnsembleResult, String> {
    let model = parse_model(source)?;
    let actual_runs = runs.clamp(1, 200);
    let requested_steps = steps.clamp(1, 1000);
    let actual_seed = seed.unwrap_or(1);
    let runs_data: Vec<SimulationResult> = (0..actual_runs)
        .map(|i| simulate_model(&model, requested_steps, actual_seed.wrapping_add(i as u64)))
        .collect();

    let max_time = runs_data
        .iter()
        .map(|r| r.total_time)
        .fold(0.0f64, f64::max);
    let horizon = if max_time.is_finite() && max_time > 0.0 {
        max_time
    } else {
        1.0
    };
    let grid_points = 81usize;
    let species_count = model.species.len();
    let mut points = Vec::with_capacity(grid_points);
    let mut column: Vec<f64> = Vec::with_capacity(actual_runs);
    let mut column_sorted: Vec<f64> = Vec::with_capacity(actual_runs);
    for g in 0..grid_points {
        let t = horizon * g as f64 / (grid_points - 1) as f64;
        let mut mean = Vec::with_capacity(species_count);
        let mut p10 = Vec::with_capacity(species_count);
        let mut p50 = Vec::with_capacity(species_count);
        let mut p90 = Vec::with_capacity(species_count);
        for s in 0..species_count {
            column.clear();
            let mut tmp = vec![0.0f64; species_count];
            for run in &runs_data {
                state_at_time(&run.trace, t, &mut tmp);
                column.push(tmp[s]);
            }
            column_sorted.clear();
            column_sorted.extend_from_slice(&column);
            column_sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
            let avg = column.iter().sum::<f64>() / column.len() as f64;
            mean.push(avg);
            p10.push(percentile_sorted(&column_sorted, 0.10));
            p50.push(percentile_sorted(&column_sorted, 0.50));
            p90.push(percentile_sorted(&column_sorted, 0.90));
        }
        points.push(EnsemblePoint {
            time: t,
            mean,
            p10,
            p50,
            p90,
        });
    }

    let mut summaries = Vec::with_capacity(species_count);
    for (s, name) in model.species.iter().enumerate() {
        let final_values: Vec<f64> = runs_data
            .iter()
            .map(|r| r.trace.last().map(|step| step.state[s] as f64).unwrap_or(0.0))
            .collect();
        let mean = final_values.iter().sum::<f64>() / final_values.len() as f64;
        let variance = final_values
            .iter()
            .map(|v| {
                let d = v - mean;
                d * d
            })
            .sum::<f64>()
            / final_values.len() as f64;
        let min = final_values.iter().copied().fold(f64::INFINITY, f64::min);
        let max = final_values.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        summaries.push(EnsembleSpeciesSummary {
            name: name.clone(),
            final_mean: mean,
            final_std: variance.sqrt(),
            final_min: if min.is_finite() { min } else { 0.0 },
            final_max: if max.is_finite() { max } else { 0.0 },
        });
    }
    let deadlock_runs = runs_data.iter().filter(|r| r.deadlocked).count();
    let total_events: usize = runs_data
        .iter()
        .map(|r| r.trace.len().saturating_sub(1))
        .sum();
    let total_time_sum: f64 = runs_data.iter().map(|r| r.total_time).sum();

    Ok(EnsembleResult {
        network: model.name,
        species: model.species,
        runs: actual_runs,
        requested_steps,
        seed: actual_seed,
        grid_points,
        horizon,
        points,
        summaries,
        deadlock_runs,
        mean_events: total_events as f64 / actual_runs as f64,
        mean_total_time: total_time_sum / actual_runs as f64,
    })
}

fn mass_action_factor(x: f64, k: u32) -> f64 {
    if k == 0 {
        return 1.0;
    }
    if x <= 0.0 {
        return 0.0;
    }
    let mut factorial = 1.0f64;
    for j in 2..=k {
        factorial *= j as f64;
    }
    x.powi(k as i32) / factorial
}

fn ode_derivative(model: &Model, x: &[f64]) -> Vec<f64> {
    let n = model.species.len();
    let mut d = vec![0.0f64; n];
    for rxn in &model.reactions {
        let mut allowed = true;
        for i in 0..n {
            if rxn.react[i] > 0 && x[i] <= 1e-12 {
                allowed = false;
                break;
            }
            if rxn.limits[i] != 0 && x[i] >= rxn.limits[i] as f64 {
                allowed = false;
                break;
            }
        }
        if !allowed {
            continue;
        }
        for guard in &rxn.guards {
            let sum: f64 = guard
                .weights
                .iter()
                .zip(x.iter())
                .map(|(w, v)| (*w as f64) * *v)
                .sum();
            if sum > guard.rhs as f64 + 1e-9 {
                allowed = false;
                break;
            }
        }
        if !allowed {
            continue;
        }
        let mut flux = rxn.rate;
        for i in 0..n {
            let a = rxn.react[i];
            if a > 0 {
                flux *= mass_action_factor(x[i], a);
            }
        }
        if flux == 0.0 {
            continue;
        }
        for i in 0..n {
            d[i] += flux * (rxn.prod[i] as f64 - rxn.react[i] as f64);
        }
    }
    d
}

/// Deterministic mass-action ODE integration (classic RK4) for comparing
/// against Gillespie trajectories in Time Lab.
pub fn simulate_ode(
    source: &str,
    total_time: f64,
    steps: usize,
) -> Result<OdeResult, String> {
    let model = parse_model(source)?;
    let steps = steps.clamp(1, 4000);
    let total_time = total_time.clamp(0.01, 10_000.0);
    let dt = total_time / steps as f64;
    let mut x: Vec<f64> = model.inits[0].iter().map(|v| *v as f64).collect();
    let mut trace = vec![OdePoint {
        time: 0.0,
        state: x.clone(),
    }];
    for step in 1..=steps {
        let k1 = ode_derivative(&model, &x);
        let x2: Vec<f64> = x
            .iter()
            .zip(k1.iter())
            .map(|(v, k)| (v + 0.5 * dt * k).max(0.0))
            .collect();
        let k2 = ode_derivative(&model, &x2);
        let x3: Vec<f64> = x
            .iter()
            .zip(k2.iter())
            .map(|(v, k)| (v + 0.5 * dt * k).max(0.0))
            .collect();
        let k3 = ode_derivative(&model, &x3);
        let x4: Vec<f64> = x
            .iter()
            .zip(k3.iter())
            .map(|(v, k)| (v + dt * k).max(0.0))
            .collect();
        let k4 = ode_derivative(&model, &x4);
        let mut next = Vec::with_capacity(x.len());
        for i in 0..x.len() {
            let val = x[i] + dt * (k1[i] + 2.0 * k2[i] + 2.0 * k3[i] + k4[i]) / 6.0;
            next.push(if val.is_finite() { val.max(0.0) } else { x[i] });
        }
        x = next;
        trace.push(OdePoint {
            time: dt * step as f64,
            state: x.clone(),
        });
    }
    Ok(OdeResult {
        network: model.name,
        species: model.species,
        trace,
        total_time,
        steps,
        method: "RK4".to_string(),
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
    fn simulates_switch_deterministically() {
        let sim = simulate_gillespie(SWITCH, 12, Some(42)).unwrap();
        assert_eq!(sim.trace.len(), 13);
        assert!(!sim.deadlocked);
        assert!(sim.total_time > 0.0);
        for step in &sim.trace {
            assert_eq!(step.state.iter().sum::<u64>(), 1);
        }
        assert!(sim.trace[1].reaction_name.is_some());
        let again = simulate_gillespie(SWITCH, 12, Some(42)).unwrap();
        assert_eq!(sim.trace, again.trace);
    }

    #[test]
    fn simulation_reaches_guard_deadlock() {
        let src = r#"
            network Threshold
            species A, B, C
            init A = 3, B = 0, C = 0
            reaction r [rate = 2]: A -> B + C unless C >= 2
        "#;
        let sim = simulate_gillespie(src, 10, Some(7)).unwrap();
        assert!(sim.deadlocked);
        assert_eq!(sim.trace.len(), 3); // initial + two firings, then blocked
        assert_eq!(sim.trace.last().unwrap().state, vec![1, 2, 2]);
        let model = parse_model(src).unwrap();
        assert_eq!(model.reactions[0].rate, 2.0);
    }

    #[test]
    fn ensemble_preserves_mass_and_is_deterministic() {
        let ens = simulate_ensemble(SWITCH, 12, 16, Some(5)).unwrap();
        assert_eq!(ens.runs, 16);
        assert_eq!(ens.grid_points, 81);
        assert_eq!(ens.points.len(), 81);
        assert_eq!(ens.deadlock_runs, 0);
        assert!((ens.points.first().unwrap().time - 0.0).abs() < 1e-12);
        assert!((ens.points.last().unwrap().time - ens.horizon).abs() < 1e-9);
        for point in &ens.points {
            let total: f64 = point.mean.iter().sum();
            assert!((total - 1.0).abs() < 1e-9, "mean total={total}");
            for s in 0..2 {
                assert!(point.p10[s] <= point.p50[s] + 1e-12);
                assert!(point.p50[s] <= point.p90[s] + 1e-12);
                assert!(point.p10[s] >= 0.0 && point.p90[s] <= 1.0);
            }
        }
        let again = simulate_ensemble(SWITCH, 12, 16, Some(5)).unwrap();
        assert_eq!(ens, again);
        // Run 0 of the ensemble is identical to the single-run simulator.
        let single = simulate_gillespie(SWITCH, 12, Some(5)).unwrap();
        let one = simulate_ensemble(SWITCH, 12, 1, Some(5)).unwrap();
        assert!((single.total_time - one.horizon).abs() < 1e-9);
        assert_eq!(
            one.summaries[0].final_mean,
            single.trace.last().unwrap().state[0] as f64
        );
        assert!(single.total_time <= ens.horizon + 1e-9);
    }

    #[test]
    fn ensemble_reports_deadlock_runs_and_final_stats() {
        let src = r#"
            network Threshold
            species A, B, C
            init A = 3, B = 0, C = 0
            reaction r [rate = 2]: A -> B + C unless C >= 2
        "#;
        let ens = simulate_ensemble(src, 10, 8, Some(3)).unwrap();
        assert_eq!(ens.deadlock_runs, 8);
        assert!((ens.mean_events - 2.0).abs() < 1e-9);
        assert!((ens.summaries[2].final_mean - 2.0).abs() < 1e-9);
        assert_eq!(ens.summaries[2].final_std, 0.0);
        assert_eq!(ens.summaries[0].final_min, 1.0);
        assert_eq!(ens.summaries[0].final_max, 1.0);
    }

    #[test]
    fn ode_conserves_switch_mass() {
        let ode = simulate_ode(SWITCH, 3.0, 60).unwrap();
        assert_eq!(ode.trace.len(), 61);
        assert_eq!(ode.method, "RK4");
        assert!((ode.trace.last().unwrap().time - 3.0).abs() < 1e-9);
        for point in &ode.trace {
            let total: f64 = point.state.iter().sum();
            assert!((total - 1.0).abs() < 1e-6, "total={total}");
            assert!(point.state.iter().all(|v| *v >= 0.0));
        }
        let again = simulate_ode(SWITCH, 3.0, 60).unwrap();
        assert_eq!(ode.trace, again.trace);
    }

    #[test]
    fn ode_decays_irreversible_reaction() {
        let src = r#"
            network Threshold
            species A, B, C
            init A = 3, B = 0, C = 0
            reaction r [rate = 2]: A -> B + C
        "#;
        let ode = simulate_ode(src, 5.0, 150).unwrap();
        let last = ode.trace.last().unwrap();
        assert!(last.state[0] < 1e-3, "state={:?}", last.state);
        assert!((last.state[1] - 3.0).abs() < 1e-2);
        assert!((last.state[2] - 3.0).abs() < 1e-2);
    }

    #[test]
    fn parses_compact_programming_syntax_model() {
        let src = r#"
            model Switch {
              species A, B,;
              init: A = 1;
              toB: A -> B @ 0.5;
              toA: B -> A @ 0.5;
              invariant total: A + B = 1;
              deadlock-free;
              reachable other: B = 1;
            }
        "#;
        let model = parse_model(src).unwrap();
        assert_eq!(model.name, "Switch");
        assert_eq!(model.species, vec!["A", "B"]);
        assert_eq!(model.inits, vec![vec![1, 0]]);
        assert_eq!(model.reactions.len(), 2);
        assert_eq!(model.reactions[0].name, "toB");
        assert_eq!(model.reactions[0].rate, 0.5);
        assert_eq!(model.reactions[1].name, "toA");
        let graph = explore_state_space(src, 100, 0).unwrap();
        assert_eq!(graph.states.len(), 2);
        assert_eq!(graph.edges.len(), 2);
        assert!(graph.has_cycle);
    }

    #[test]
    fn parses_compact_scenario_sweep_and_continuation() {
        let src = r#"
            model Sweep {
              species A, B;
              scenario low: A = k, B = 0 for k in 1..5 step 2;
              grow: A -> 2 B @ 2 \
                  when A + B <= 9;
              explore states;
            }
        "#;
        let model = parse_model(src).unwrap();
        assert_eq!(model.inits, vec![vec![1, 0], vec![3, 0], vec![5, 0]]);
        assert_eq!(model.reactions[0].name, "grow");
        assert_eq!(model.reactions[0].rate, 2.0);
        assert_eq!(model.reactions[0].guards.len(), 1);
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
