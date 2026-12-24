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

pub(crate) fn normalize_readability(s: &str) -> String {
    let mut out = s.to_string();
    for (src, dst) in [
        ("→", " -> "),
        ("⇒", " => "),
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
    out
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
    let keyword = if candidate { "candidate" } else { "reaction" };
    let after = content.strip_prefix(keyword).unwrap_or("").trim_start();
    let mut header_name: Option<String> = None;
    let mut rate: Option<String> = None;
    let mut body = after.to_string();
    if let Some(colon) = after.find(':') {
        let arrow = after.find("->");
        if arrow.is_none() || colon < arrow.unwrap() {
            let head = after[..colon].trim();
            body = after[colon + 1..].trim_start().to_string();
            if let Some(bracket) = head.find('[') {
                let name_part = head[..bracket].trim();
                if !name_part.is_empty() {
                    header_name = Some(name_part.to_string());
                }
                let inside = head[bracket..].trim_matches(|c| c == '[' || c == ']');
                if let Some(eq) = inside.find('=') {
                    rate = Some(inside[eq + 1..].trim().to_string());
                }
            } else if !head.is_empty() {
                header_name = Some(head.to_string());
            }
        }
    }
    let core = body
        .split_once(" unless ")
        .map(|(l, _)| l)
        .or_else(|| body.split_once(" when ").map(|(l, _)| l))
        .unwrap_or(&body)
        .trim();
    let Some((lhs, rhs)) = core.split_once("->") else {
        diagnostics.push(Diagnostic {
            line: lineno,
            severity: "error".into(),
            message: "в реакции ожидается стрелка '->'".into(),
        });
        return None;
    };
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
    let (cleaned_lines, unclosed) = strip_comments(source);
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
    for (idx, raw) in cleaned_lines.iter().enumerate() {
        let lineno = idx + 1;
        let content = normalize_readability(raw).trim().to_string();
        if content.is_empty() {
            continue;
        }
        if content.starts_with("network") {
            let rest = content.strip_prefix("network").unwrap_or("").trim();
            if rest.is_empty() || !is_ident(rest) {
                res.diagnostics.push(Diagnostic {
                    line: lineno,
                    severity: "error".into(),
                    message: "ожидается 'network Имя'".into(),
                });
            } else if res.network.is_some() {
                res.diagnostics.push(Diagnostic {
                    line: lineno,
                    severity: "error".into(),
                    message: "network уже объявлена ранее".into(),
                });
            } else {
                res.network = Some(rest.to_string());
            }
            continue;
        }
        if content.starts_with("species") {
            let rest = content.strip_prefix("species").unwrap_or("").trim();
            let parts: Vec<String> = if rest.contains(',') {
                rest.split(',').map(|p| p.trim().to_string()).collect()
            } else {
                rest.split_whitespace().map(|p| p.to_string()).collect()
            };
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
        if content.starts_with("init") {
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
        if content.starts_with("reaction") || content.starts_with("candidate") {
            if !seen_species {
                res.diagnostics.push(Diagnostic {
                    line: lineno,
                    severity: "error".into(),
                    message: "сначала объявите виды: species ...".into(),
                });
                continue;
            }
            let candidate = content.starts_with("candidate");
            if let Some(info) = parse_reaction(&content, lineno, candidate, &res.species, &mut res.diagnostics) {
                pending.push(info);
            }
            continue;
        }
        if content.starts_with("check") {
            if !seen_species {
                res.diagnostics.push(Diagnostic {
                    line: lineno,
                    severity: "error".into(),
                    message: "сначала объявите виды: species ...".into(),
                });
            }
            let after = content.strip_prefix("check").unwrap_or("").trim();
            let mut split = after.splitn(2, char::is_whitespace);
            let kind = split.next().unwrap_or("").to_string();
            let tail = split.next().unwrap_or("").trim();
            if kind.is_empty() {
                res.diagnostics.push(Diagnostic {
                    line: lineno,
                    severity: "error".into(),
                    message: "ожидается 'check <вид> [имя]: ...'".into(),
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
        res.diagnostics.push(Diagnostic {
            line: lineno,
            severity: "error".into(),
            message: "неизвестный оператор; ожидается network, species, init, reaction, candidate или check".into(),
        });
    }
    if res.network.is_none() {
        res.diagnostics.push(Diagnostic {
            line: 1,
            severity: "error".into(),
            message: "в файле нет строки 'network Имя'".into(),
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
}
