//! Minimal Rea Language Server foundation.
//!
//! Supports open/change/close with full-text sync, push diagnostics from
//! `rea-engine`, and hover summaries for species/reactions/claims.  It is the
//! shared language brain for Studio and future VS Code extension clients.

use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::RwLock;
use tower_lsp::jsonrpc::Result;
use tower_lsp::lsp_types::*;
use tower_lsp::{Client, LanguageServer, LspService, Server};

#[derive(Debug)]
struct Backend {
    client: Client,
    docs: Arc<RwLock<HashMap<Url, String>>>,
}

impl Backend {
    fn new(client: Client) -> Self {
        Self {
            client,
            docs: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    async fn analyze_and_publish(&self, uri: Url, text: String) {
        let analysis = rea_engine::analyze_source(&text);
        let diagnostics: Vec<Diagnostic> = analysis
            .diagnostics
            .iter()
            .map(|d| {
                let line = d.line.saturating_sub(1) as u32;
                Diagnostic {
                    range: Range {
                        start: Position { line, character: 0 },
                        end: Position {
                            line: line + 1,
                            character: 0,
                        },
                    },
                    severity: Some(match d.severity.as_str() {
                        "warning" => DiagnosticSeverity::WARNING,
                        "info" => DiagnosticSeverity::INFORMATION,
                        _ => DiagnosticSeverity::ERROR,
                    }),
                    source: Some("rea-lsp".into()),
                    message: d.message.clone(),
                    ..Default::default()
                }
            })
            .collect();
        self.docs.write().await.insert(uri.clone(), text);
        self.client.publish_diagnostics(uri, diagnostics, None).await;
    }
}

#[tower_lsp::async_trait]
impl LanguageServer for Backend {
    async fn initialize(&self, _: InitializeParams) -> Result<InitializeResult> {
        Ok(InitializeResult {
            server_info: Some(ServerInfo {
                name: "rea-lsp".into(),
                version: Some(env!("CARGO_PKG_VERSION").into()),
            }),
            capabilities: ServerCapabilities {
                text_document_sync: Some(TextDocumentSyncCapability::Kind(
                    TextDocumentSyncKind::FULL,
                )),
                hover_provider: Some(HoverProviderCapability::Simple(true)),
                ..Default::default()
            },
        })
    }

    async fn initialized(&self, _: InitializedParams) {}

    async fn shutdown(&self) -> Result<()> {
        Ok(())
    }

    async fn did_open(&self, params: DidOpenTextDocumentParams) {
        self.analyze_and_publish(params.text_document.uri, params.text_document.text)
            .await;
    }

    async fn did_change(&self, params: DidChangeTextDocumentParams) {
        if let Some(change) = params.content_changes.into_iter().last() {
            self.analyze_and_publish(params.text_document.uri, change.text)
                .await;
        }
    }

    async fn did_close(&self, params: DidCloseTextDocumentParams) {
        let uri = params.text_document.uri;
        self.docs.write().await.remove(&uri);
        self.client.publish_diagnostics(uri, vec![], None).await;
    }

    async fn hover(&self, params: HoverParams) -> Result<Option<Hover>> {
        let pos = params.text_document_position_params;
        let Some(text) = self.docs.read().await.get(&pos.text_document.uri).cloned() else {
            return Ok(None);
        };
        let analysis = rea_engine::analyze_source(&text);
        let line = pos.position.line as usize + 1;
        let mut markdown = String::new();
        if analysis.network.is_some() && line == 1 {
            markdown.push_str(&format!(
                "**Rea model** `{}` — {} species, {} reactions, {} claims\n",
                analysis.network.clone().unwrap_or_default(),
                analysis.species.len(),
                analysis.reactions.len(),
                analysis.claims.len()
            ));
        }
        if let Some(rxn) = analysis.reactions.iter().find(|r| r.line == line) {
            markdown.push_str(&format!(
                "**reaction `{}`**\n\n`{} -> {}`\n\nSpecies: {} → {}\n",
                rxn.name,
                rxn.lhs,
                rxn.rhs,
                rxn.reactants.join(", "),
                rxn.products.join(", ")
            ));
            if !rxn.conditions.is_empty() {
                markdown.push_str(&format!("\nConditions: `{}`\n", rxn.conditions));
            }
            if let Some(rate) = &rxn.rate {
                markdown.push_str(&format!("\nRate: `{rate}`\n"));
            }
        }
        if let Some(claim) = analysis.claims.iter().find(|c| c.line == line) {
            markdown.push_str(&format!(
                "**claim `{}`** (`{}`)\n\n```rea\n{}\n```\n",
                claim.name, claim.kind, claim.raw
            ));
        }
        if let Some(diag) = analysis.diagnostics.iter().find(|d| d.line == line) {
            markdown.push_str(&format!("**{}**: {}\n", diag.severity, diag.message));
        }
        if markdown.is_empty() {
            return Ok(None);
        }
        Ok(Some(Hover {
            contents: HoverContents::Markup(MarkupContent {
                kind: MarkupKind::Markdown,
                value: markdown,
            }),
            range: None,
        }))
    }
}

#[tokio::main]
async fn main() {
    let stdin = tokio::io::stdin();
    let stdout = tokio::io::stdout();
    let (service, socket) = LspService::new(Backend::new);
    Server::new(stdin, stdout, socket).serve(service).await;
}

#[cfg(test)]
mod tests {
    #[test]
    fn engine_summary_is_available_to_lsp() {
        let res = rea_engine::analyze_source("network T\nspecies A\nreaction A -> A\n");
        assert!(res.ok);
        assert_eq!(res.reactions.len(), 1);
    }
}
