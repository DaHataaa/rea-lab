//! Rea engine foundation.
//!
//! The long-term home of the fast Rust analysis core (parser/CST, BFS, SCC,
//! simulation, CTMC/ODE, sweep and synthesis).  This first slice provides a
//! dependency-light, unicode-friendly line parser and model summary so the
//! Studio shell and LSP can already show real symbols, diagnostics and an
//! interactive species-reaction graph.  The Python `rea_lang` remains the
//! reference implementation and certificate generator for now.

use serde::{Deserialize, Serialize};

mod model;
pub use model::*;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostic {
    pub line: usize,
    pub severity: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InitInfo {
    pub line: usize,
    pub raw: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ReactionInfo {
    pub name: String,
    pub line: usize,
    pub raw: String,
    pub lhs: String,
    pub rhs: String,
    pub reactants: Vec<String>,
    pub products: Vec<String>,
    pub conditions: String,
    pub rate: Option<String>,
    pub candidate: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ClaimInfo {
    pub kind: String,
    pub name: String,
    pub line: usize,
    pub raw: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct ParseResult {
    pub ok: bool,
    pub network: Option<String>,
    pub species: Vec<String>,
    pub inits: Vec<InitInfo>,
    pub reactions: Vec<ReactionInfo>,
    pub candidates: Vec<ReactionInfo>,
    pub claims: Vec<ClaimInfo>,
    pub diagnostics: Vec<Diagnostic>,
    pub lines: usize,
}

pub(crate) const CLAIM_KINDS: &[&str] = &[
    "invariant",
    "siphon",
    "trap",
    "ranking",
    "lyapunov",
    "converge",
    "inevitable",
    "fair",
    "strong-fair",
    "acyclic",
    "cycle",
    "exact",
    "reversible",
    "can-fire",
    "dead-reaction",
    "leads-to",
    "until",
    "release",
    "bound",
    "always",
    "ef",
    "eg",
    "reachable-if",
    "unreachable-if",
    "reachable",
    "unreachable",
    "deadlock-free",
    "unique-deadlock",
    "explore",
];

pub(crate) fn normalize_readability(s: &str) -> String {
    let mut out = s.to_string();
    for (src, dst) in [
        ("→", " -> "),
        ("⟶", " -> "),
        ("⇒", " => "),
        ("⟹", " => "),
        ("≤", "<="),
        ("≥", ">="),
        ("≠", "!="),
        ("∧", " and "),
        ("∨", " or "),
        ("¬", " not "),
        ("×", " * "),
        ("·", " * "),
    ] {
        if out.contains(src) {
            out = out.replace(src, dst);
        }
    }
    // Programmer-style boolean aliases: &&, || and prefix ! (but keep !=).
    out = out.replace("&&", " and ").replace("||", " or ");
    if out.contains('!') {
        let chars: Vec<char> = out.chars().collect();
        let mut rewritten = String::with_capacity(out.len());
        for (i, ch) in chars.iter().enumerate() {
            if *ch == '!' && chars.get(i + 1) != Some(&'=') {
                rewritten.push_str(" not ");
            } else {
                rewritten.push(*ch);
            }
        }
        out = rewritten;
    }
    out
}

/// Return the rest after a whole-word `keyword` (or None).
pub(crate) fn strip_keyword<'a>(content: &'a str, keyword: &str) -> Option<&'a str> {
    if content == keyword {
        return Some("");
    }
    let rest = content.strip_prefix(keyword)?;
    let first = rest.chars().next()?;
    if first.is_whitespace() {
        Some(rest.trim_start())
    } else {
        None
    }
}

pub(crate) fn starts_keyword(content: &str, keyword: &str) -> bool {
    if content == keyword {
        return true;
    }
    let Some(rest) = content.strip_prefix(keyword) else {
        return false;
    };
    match rest.chars().next() {
        Some(c) => c.is_whitespace() || c == ':',
        None => false,
    }
}

pub(crate) fn claim_shorthand_kind(content: &str) -> Option<&'static str> {
    let end = content
        .find(|c: char| c.is_whitespace() || c == ':')
        .unwrap_or(content.len());
    let first = &content[..end];
    CLAIM_KINDS.iter().copied().find(|k| *k == first)
}

/// Preprocess source into trimmed statements with original line numbers.
///
/// Handles backslash line continuations, `;` separators and optional model
/// braces `{ ... }`.  Returns the statements plus the opening line of an
/// unclosed block comment, if any.
pub(crate) fn split_statements(source: &str) -> (Vec<(usize, String)>, Option<usize>) {
    let (cleaned, unclosed) = strip_comments(source);
    let mut logical: Vec<(usize, String)> = Vec::new();
    let mut current: Option<(usize, String)> = None;
    for (idx, raw) in cleaned.iter().enumerate() {
        let lineno = idx + 1;
        let normalized = normalize_readability(raw);
        let trimmed_end = normalized.trim_end();
        let continued = trimmed_end.ends_with('\\');
        let piece = if continued {
            trimmed_end[..trimmed_end.len() - 1].trim()
        } else {
            trimmed_end.trim()
        };
        let entry = current.get_or_insert_with(|| (lineno, String::new()));
        if !piece.is_empty() {
            if !entry.1.is_empty() {
                entry.1.push(' ');
            }
            entry.1.push_str(piece);
        }
        if !continued {
            if let Some((line, text)) = current.take() {
                if !text.is_empty() {
                    logical.push((line, text));
                }
            }
        }
    }
    if let Some((line, text)) = current {
        if !text.is_empty() {
            logical.push((line, text));
        }
    }
    let mut out = Vec::new();
    for (line, text) in logical {
        let mut start = 0usize;
        for (i, ch) in text.char_indices() {
            if matches!(ch, ';' | '{' | '}') {
                let stmt = text[start..i].trim();
                if !stmt.is_empty() {
                    out.push((line, stmt.to_string()));
                }
                start = i + ch.len_utf8();
            }
        }
        let stmt = text[start..].trim();
        if !stmt.is_empty() {
            out.push((line, stmt.to_string()));
        }
    }
    (out, unclosed)
}

/// Strip `#` / `//` line comments and non-nested `/* ... */` block comments,
/// preserving line numbers. Returns cleaned lines and optional unclosed-block line.
pub(crate) fn strip_comments(source: &str) -> (Vec<String>, Option<usize>) {
    let mut out = Vec::new();
    let mut in_block = false;
    let mut block_start = 0usize;
    for (idx, raw) in source.lines().enumerate() {
        let lineno = idx + 1;
        let chars: Vec<char> = raw.chars().collect();
        let mut cleaned = String::new();
        let mut i = 0usize;
        while i < chars.len() {
            if in_block {
                if chars[i] == '*' && i + 1 < chars.len() && chars[i + 1] == '/' {
                    in_block = false;
                    cleaned.push(' ');
                    i += 2;
                } else {
                    i += 1;
                }
            } else if chars[i] == '/' && i + 1 < chars.len() && chars[i + 1] == '*' {
                in_block = true;
                block_start = lineno;
                cleaned.push(' ');
                i += 2;
            } else if chars[i] == '#'
                || (chars[i] == '/' && i + 1 < chars.len() && chars[i + 1] == '/')
            {
                break;
            } else {
                cleaned.push(chars[i]);
                i += 1;
            }
        }
        out.push(cleaned);
    }
    (out, if in_block { Some(block_start) } else { None })
}

fn is_ident(s: &str) -> bool {
    let mut chars = s.chars();
    match chars.next() {
        Some(c) if c.is_ascii_alphabetic() || c == '_' => {}
        _ => return false,
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

fn side_names(side: &str, species: &[String]) -> Vec<String> {
    let mut names = Vec::new();
    for term in side.split('+') {
        let term = term.trim();
        if term.is_empty() || term == "0" {
            continue;
        }
        let token = term
            .split(|c: char| c.is_whitespace() || c == '*')
            .filter(|p| !p.is_empty())
            .last()
            .unwrap_or("");
        if species.iter().any(|s| s == token) && !names.iter().any(|s| s == token) {
            names.push(token.to_string());
        }
    }
    names
}

fn parse_reaction(
    content: &str,
    lineno: usize,
    candidate: bool,
    species: &[String],
    diagnostics: &mut Vec<Diagnostic>,
) -> Option<ReactionInfo> {
    let after = if candidate {
        strip_keyword(content, "candidate")?
    } else if let Some(rest) = strip_keyword(content, "reaction") {
        rest
    } else {
        content.trim_start()
    };
    let mut header_name: Option<String> = None;
    let mut rate: Option<String> = None;
    let mut body = after.trim_start().to_string();
    if let Some(colon) = body.find(':') {
        let arrow = body.find("->");
        if arrow.is_none() || colon < arrow.unwrap() {
            let head = body[..colon].trim().to_string();
            body = body[colon + 1..].trim_start().to_string();
            if let Some(bracket) = head.find('[') {
                let name_part = head[..bracket].trim();
                if !name_part.is_empty() {
                    header_name = Some(name_part.to_string());
                }
                if let Some(close_rel) = head[bracket..].find(']') {
                    let inside = &head[bracket + 1..bracket + close_rel];
                    if let Some(eq) = inside.find('=') {
                        rate = Some(inside[eq + 1..].trim().to_string());
                    }
                }
            } else if !head.is_empty() {
                header_name = Some(head);
            }
        }
    }
    let mut core = body
        .split_once(" unless ")
        .map(|(l, _)| l)
        .or_else(|| body.split_once(" when ").map(|(l, _)| l))
        .unwrap_or(&body)
        .trim()
        .to_string();
    // Compact rate suffix before the arrow: `A -> B @ 2.5`.
    if let Some(at) = core.rfind('@') {
        let suffix = core[at + 1..].trim().to_string();
        let valid = suffix.parse::<f64>().map(|v| v > 0.0).unwrap_or(false);
        if valid {
            if rate.is_some() {
                diagnostics.push(Diagnostic {
                    line: lineno,
                    severity: "error".into(),
                    message: "rate указан дважды: в заголовке и после '@'".into(),
                });
            } else {
                rate = Some(suffix);
            }
        } else {
            diagnostics.push(Diagnostic {
                line: lineno,
                severity: "error".into(),
                message: format!("после '@' ожидается положительный rate, получено '{suffix}'"),
            });
        }
        core = core[..at].trim().to_string();
    }
    let mut conditions = String::new();
    for kw in ["unless", "when"] {
        let marker = format!(" {kw} ");
        if let Some(pos) = body.find(&marker) {
            if !conditions.is_empty() {
                conditions.push_str("; ");
            }
            conditions.push_str(body[pos + 1..].trim());
        }
    }
    let Some((lhs, rhs)) = core.split_once("->") else {
        diagnostics.push(Diagnostic {
            line: lineno,
            severity: "error".into(),
            message: "в реакции ожидается стрелка '->'".into(),
        });
        return None;
    };
    let name = header_name.unwrap_or_else(|| {
        format!(
            "r{}",
            species.len() + diagnostics.len() + lineno
        )
    });
    Some(ReactionInfo {
        name,
        line: lineno,
        raw: content.to_string(),
        lhs: lhs.trim().to_string(),
        rhs: rhs.trim().to_string(),
        reactants: side_names(lhs, species),
        products: side_names(rhs, species),
        conditions,
        rate,
        candidate,
    })
}

/// Parse a Rea source file into a UI/LSP-friendly model summary.
pub fn analyze_source(source: &str) -> ParseResult {
    let (statements, unclosed) = split_statements(source);
    let mut res = ParseResult {
        lines: source.lines().count(),
        ..Default::default()
    };
    if let Some(line) = unclosed {
        res.diagnostics.push(Diagnostic {
            line,
            severity: "error".into(),
            message: "незакрытый блочный комментарий /* ... */".into(),
        });
    }
    let mut seen_species = false;
    let mut pending = Vec::new();
    for (lineno, content) in statements {
        if let Some(rest) =
            strip_keyword(&content, "network").or_else(|| strip_keyword(&content, "model"))
        {
            let name = rest.trim();
            if name.is_empty() || !is_ident(name) {
                res.diagnostics.push(Diagnostic {
                    line: lineno,
                    severity: "error".into(),
                    message: "ожидается 'network Имя' или 'model Имя'".into(),
                });
            } else if res.network.is_some() {
                res.diagnostics.push(Diagnostic {
                    line: lineno,
                    severity: "error".into(),
                    message: "network уже объявлена ранее".into(),
                });
            } else {
                res.network = Some(name.to_string());
            }
            continue;
        }
        if let Some(rest) = strip_keyword(&content, "species") {
            let body = rest.trim();
            let mut parts: Vec<String> = if body.contains(',') {
                body.split(',').map(|p| p.trim().to_string()).collect()
            } else {
                body.split_whitespace().map(|p| p.to_string()).collect()
            };
            if parts.len() > 1 && parts.last().map(|p| p.is_empty()).unwrap_or(false) {
                parts.pop();
            }
            if parts.is_empty() || parts.iter().any(|p| p.is_empty() || !is_ident(p)) {
                res.diagnostics.push(Diagnostic {
                    line: lineno,
                    severity: "error".into(),
                    message: "ожидается 'species A, B, C' или 'species A B C'".into(),
                });
            } else if seen_species {
                res.diagnostics.push(Diagnostic {
                    line: lineno,
                    severity: "error".into(),
                    message: "species можно объявить только один раз".into(),
                });
            } else {
                res.species = parts;
                seen_species = true;
            }
            continue;
        }
        if starts_keyword(&content, "init") || starts_keyword(&content, "scenario") {
            if !seen_species {
                res.diagnostics.push(Diagnostic {
                    line: lineno,
                    severity: "error".into(),
                    message: "сначала объявите виды: species ...".into(),
                });
            }
            res.inits.push(InitInfo {
                line: lineno,
                raw: content,
            });
            continue;
        }
        if starts_keyword(&content, "reaction") || starts_keyword(&content, "candidate") {
            if !seen_species {
                res.diagnostics.push(Diagnostic {
                    line: lineno,
                    severity: "error".into(),
                    message: "сначала объявите виды: species ...".into(),
                });
                continue;
            }
            let candidate = starts_keyword(&content, "candidate");
            if let Some(info) = parse_reaction(&content, lineno, candidate, &res.species, &mut res.diagnostics) {
                pending.push(info);
            }
            continue;
        }
        if starts_keyword(&content, "check") || claim_shorthand_kind(&content).is_some() {
            if !seen_species {
                res.diagnostics.push(Diagnostic {
                    line: lineno,
                    severity: "error".into(),
                    message: "сначала объявите виды: species ...".into(),
                });
            }
            let after = strip_keyword(&content, "check")
                .unwrap_or(&content)
                .trim();
            let (kind_text, tail) = match after.find(|c: char| c.is_whitespace() || c == ':') {
                Some(pos) => (&after[..pos], after[pos..].trim_start_matches(':').trim_start()),
                None => (after, ""),
            };
            let kind = kind_text.to_string();
            if kind.is_empty() {
                res.diagnostics.push(Diagnostic {
                    line: lineno,
                    severity: "error".into(),
                    message: "ожидается 'check <вид> [имя]: ...'".into(),
                });
                continue;
            }
            if !CLAIM_KINDS.contains(&kind.as_str()) {
                res.diagnostics.push(Diagnostic {
                    line: lineno,
                    severity: "error".into(),
                    message: format!("неизвестный вид проверки '{kind}'"),
                });
                continue;
            }
            let head = tail.split(':').next().unwrap_or("").trim();
            let name = if !head.is_empty() && is_ident(head) {
                head.to_string()
            } else {
                format!("c{}", res.claims.len() + 1)
            };
            res.claims.push(ClaimInfo {
                kind,
                name,
                line: lineno,
                raw: content,
            });
            continue;
        }
        if content.contains("->") {
            if !seen_species {
                res.diagnostics.push(Diagnostic {
                    line: lineno,
                    severity: "error".into(),
                    message: "сначала объявите виды: species ...".into(),
                });
                continue;
            }
            if let Some(info) = parse_reaction(&content, lineno, false, &res.species, &mut res.diagnostics) {
                pending.push(info);
            }
            continue;
        }
        res.diagnostics.push(Diagnostic {
            line: lineno,
            severity: "error".into(),
            message: "неизвестный оператор; ожидается network/model, species, init/scenario, reaction, candidate, check или сокращённая запись".into(),
        });
    }
    if res.network.is_none() {
        res.diagnostics.push(Diagnostic {
            line: 1,
            severity: "error".into(),
            message: "в файле нет строки 'network Имя' или 'model Имя'".into(),
        });
    }
    if !seen_species {
        res.diagnostics.push(Diagnostic {
            line: 1,
            severity: "error".into(),
            message: "в файле нет строки 'species ...'".into(),
        });
    }
    for info in pending {
        if info.candidate {
            res.candidates.push(info);
        } else {
            res.reactions.push(info);
        }
    }
    res.ok = res.diagnostics.iter().all(|d| d.severity != "error");
    res
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_switch_example() {
        let src = r#"
            // comment
            network Switch
            species A B
            init A = 1, B = 0
            reaction toB: A → B
            reaction toA: B → A
            check invariant total: A + B = 1
            check reachable other: 0, 1
        "#;
        let res = analyze_source(src);
        assert!(res.ok, "diagnostics: {:?}", res.diagnostics);
        assert_eq!(res.network.as_deref(), Some("Switch"));
        assert_eq!(res.species, vec!["A", "B"]);
        assert_eq!(res.reactions.len(), 2);
        assert_eq!(res.reactions[0].reactants, vec!["A"]);
        assert_eq!(res.reactions[0].products, vec!["B"]);
        assert_eq!(res.claims.len(), 2);
        assert_eq!(res.claims[0].kind, "invariant");
        assert_eq!(res.claims[1].name, "other");
    }

    #[test]
    fn reports_unclosed_block_comment() {
        let res = analyze_source("network T\nspecies A\nreaction A -> A\n/* oops\n");
        assert!(!res.ok);
        assert!(res.diagnostics.iter().any(|d| d.message.contains("незакрытый")));
    }

    #[test]
    fn parses_unicode_conditions_and_comment_styles() {
        let src = r#"
            /* block
               comment */
            network U
            species A, B, C
            init A = 2, B = 0, C = 0
            reaction r1 [rate = 0.5]: 2 A → A + B when A + B ≤ 3
            check always safe: ¬ (C ≥ 1) ∨ A ≤ 2
        "#;
        let res = analyze_source(src);
        assert!(res.ok, "{:?}", res.diagnostics);
        let r = &res.reactions[0];
        assert_eq!(r.rate.as_deref(), Some("0.5"));
        assert_eq!(r.reactants, vec!["A"]);
        assert_eq!(r.products, vec!["A", "B"]);
        assert!(r.conditions.contains("when"));
    }

    #[test]
    fn parses_compact_programming_syntax_summary() {
        let src = r#"
            model Switch {
              species A, B,;
              init: A = 1;
              toB: A -> B @ 0.5;
              toA: B -> A @ 0.5;
              invariant total: A + B = 1;
              always safe: A + B <= 1 && !(A > 1);
              deadlock-free;
              reachable other: B = 1;
              explore states;
            }
        "#;
        let res = analyze_source(src);
        assert!(res.ok, "diagnostics: {:?}", res.diagnostics);
        assert_eq!(res.network.as_deref(), Some("Switch"));
        assert_eq!(res.species, vec!["A", "B"]);
        assert_eq!(res.inits.len(), 1);
        assert_eq!(res.reactions.len(), 2);
        assert_eq!(res.reactions[0].name, "toB");
        assert_eq!(res.reactions[0].rate.as_deref(), Some("0.5"));
        assert_eq!(res.reactions[0].rhs, "B");
        assert_eq!(res.reactions[1].name, "toA");
        assert_eq!(res.reactions[1].lhs, "B");
        assert_eq!(
            res.claims.iter().map(|c| c.kind.as_str()).collect::<Vec<_>>(),
            vec!["invariant", "always", "deadlock-free", "reachable", "explore"]
        );
        assert_eq!(res.claims[0].name, "total");
        assert_eq!(res.claims[3].name, "other");
    }

    #[test]
    fn parses_continuation_scenario_and_shorthand_claims() {
        let src = r#"
            model Lines {
              species A, B;
              scenario low: A = k, B = 0 for k in 1..5 step 2;
              grow: A -> 2 B \
                 when A + B <= 9;
              always ok: A + B <= 10 \
                 && A >= 0;
            }
        "#;
        let res = analyze_source(src);
        assert!(res.ok, "diagnostics: {:?}", res.diagnostics);
        assert_eq!(res.inits.len(), 1);
        assert!(res.inits[0].raw.starts_with("scenario low:"));
        assert_eq!(res.reactions.len(), 1);
        assert_eq!(res.reactions[0].name, "grow");
        assert!(res.reactions[0].conditions.contains("when"));
        assert_eq!(res.claims.len(), 1);
        assert_eq!(res.claims[0].kind, "always");
    }
}
