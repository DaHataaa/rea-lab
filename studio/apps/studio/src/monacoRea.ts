import type { Monaco } from "@monaco-editor/react";
import type { languages } from "monaco-editor";
import type { ParseResult } from "@rea/protocol";
import { CLAIM_SNIPPETS, getClaimReference, getReferenceEntries } from "./reference";
import type { Lang } from "./i18n";

export const REA_LANGUAGE_ID = "rea";
const intelligenceRegistered = new WeakSet<Monaco>();

export function registerReaLanguage(monaco: Monaco): void {
  if (monaco.languages.getLanguages().some((l) => l.id === REA_LANGUAGE_ID)) {
    return;
  }

  monaco.languages.register({
    id: REA_LANGUAGE_ID,
    extensions: [".rea"],
    aliases: ["Rea", "rea"],
  });

  monaco.languages.setLanguageConfiguration(REA_LANGUAGE_ID, {
    comments: {
      lineComment: "//",
      blockComment: ["/*", "*/"],
    },
    brackets: [
      ["(", ")"],
      ["[", "]"],
    ],
    autoClosingPairs: [
      { open: "(", close: ")" },
      { open: "[", close: "]" },
      { open: "/*", close: "*/" },
    ],
    surroundingPairs: [
      { open: "(", close: ")" },
      { open: "[", close: "]" },
    ],
  });

  monaco.languages.setMonarchTokensProvider(REA_LANGUAGE_ID, {
    defaultToken: "",
    tokenPostfix: ".rea",
    keywords: [
      "network",
      "model",
      "species",
      "init",
      "scenario",
      "reaction",
      "candidate",
      "check",
      "unless",
      "when",
      "auto",
      "and",
      "or",
      "not",
      "true",
      "false",
      "for",
      "in",
      "step",
    ],
    claimKinds: [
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
    ],
    tokenizer: {
      root: [
        [/\/\*/, "comment", "@comment"],
        [/#.*$/, "comment"],
        [/\/\/.*$/, "comment"],
        [/\\$/, "comment"],
        [/\b\d+(?:\.\d+)?\b/, "number"],
        [
          /[A-Za-z_][A-Za-z0-9_-]*/,
          {
            cases: {
              "@keywords": "keyword",
              "@claimKinds": "type.identifier",
              "@default": "identifier",
            },
          },
        ],
        [/->|⟶|→|=>|⟹|⇒|<=|>=|≤|≥|!=|≠|&&|\|\||!|=|<|>|@/, "operator"],
        [/[{}()\[\]]/, "@brackets"],
        [/[+\-*×·]/, "operator"],
        [/[,:;]/, "delimiter"],
      ],
      comment: [
        [/[^/*]+/, "comment"],
        [/\*\//, "comment", "@pop"],
        [/[/*]/, "comment"],
      ],
    },
  });

  monaco.editor.defineTheme("rea-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "keyword", foreground: "ff7ac6", fontStyle: "bold" },
      { token: "type.identifier", foreground: "7aa2f7" },
      { token: "identifier", foreground: "e6edf3" },
      { token: "number", foreground: "ffcb6b" },
      { token: "operator", foreground: "89ddff" },
      { token: "delimiter", foreground: "9aa4b2" },
      { token: "comment", foreground: "6b7b8d", fontStyle: "italic" },
    ],
    colors: {
      "editor.background": "#0d1117",
      "editor.foreground": "#e6edf3",
      "editorLineNumber.foreground": "#4b5563",
      "editorLineNumber.activeForeground": "#9ecbff",
      "editorCursor.foreground": "#4cc9f0",
      "editor.selectionBackground": "#264f78",
      "editor.lineHighlightBackground": "#161b22",
      "editorIndentGuide.background1": "#1f2937",
      "editorGutter.background": "#0d1117",
    },
  });
}

/** Context-aware completions and hover cards for Rea in Monaco. */
export function registerReaIntelligence(
  monaco: Monaco,
  getAnalysis: () => ParseResult | null,
  getLang: () => Lang = () => "ru",
): void {
  if (intelligenceRegistered.has(monaco)) return;
  intelligenceRegistered.add(monaco);

  const keywords = [
    "model",
    "network",
    "species",
    "init",
    "scenario",
    "reaction",
    "candidate",
    "check",
    "unless",
    "when",
    "for",
    "in",
    "step",
    "auto",
    "and",
    "or",
    "not",
    "true",
    "false",
  ];

  monaco.languages.registerCompletionItemProvider(REA_LANGUAGE_ID, {
    triggerCharacters: [":", " ", "(", "+", "="],
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };
      const suggestions: languages.CompletionItem[] = [];
      for (const kw of keywords) {
        suggestions.push({
          label: kw,
          kind: monaco.languages.CompletionItemKind.Keyword,
          insertText: kw,
          range,
        });
      }
      const lang = getLang();
      const claimReference = getClaimReference(lang);
      for (const snippet of CLAIM_SNIPPETS) {
        suggestions.push({
          label: `check ${snippet.kind}`,
          kind: monaco.languages.CompletionItemKind.Snippet,
          insertText: snippet.example,
          detail: lang === "en" ? "claim template" : "шаблон утверждения",
          documentation: claimReference[snippet.kind]?.summary,
          range,
        });
      }
      const analysis = getAnalysis();
      if (analysis) {
        for (const species of analysis.species) {
          suggestions.push({
            label: species,
            kind: monaco.languages.CompletionItemKind.Variable,
            insertText: species,
            detail: "species",
            range,
          });
        }
        for (const rxn of [...analysis.reactions, ...analysis.candidates]) {
          suggestions.push({
            label: rxn.name,
            kind: monaco.languages.CompletionItemKind.Function,
            insertText: rxn.name,
            detail: rxn.candidate ? "candidate reaction" : "reaction",
            documentation: `${rxn.lhs} → ${rxn.rhs}`,
            range,
          });
        }
      }
      return { suggestions };
    },
  });

  monaco.languages.registerHoverProvider(REA_LANGUAGE_ID, {
    provideHover(model, position) {
      const word = model.getWordAtPosition(position);
      if (!word) return null;
      const range = new monaco.Range(
        position.lineNumber,
        word.startColumn,
        position.lineNumber,
        word.endColumn,
      );
      const lang = getLang();
      const claim = getClaimReference(lang)[word.word];
      if (claim) {
        const parts = [
          `**${claim.title}**`,
          "",
          `\`${claim.syntax ?? ""}\``,
          "",
          claim.summary,
        ];
        if (claim.example) {
          parts.push("", "```rea", claim.example, "```");
        }
        return { range, contents: [{ value: parts.join("\n") }] };
      }
      const analysis = getAnalysis();
      if (analysis) {
        if (analysis.species.includes(word.word)) {
          const uses = [...analysis.reactions, ...analysis.candidates]
            .filter((r) => r.reactants.includes(word.word) || r.products.includes(word.word))
            .map((r) => r.name);
          return {
            range,
            contents: [
              {
                value: `**species \`${word.word}\`**\n\n${
                  lang === "en" ? "Reactions" : "Реакции"
                }: ${uses.length ? uses.join(", ") : "—"}`,
              },
            ],
          };
        }
        const rxn = [...analysis.reactions, ...analysis.candidates].find(
          (r) => r.name === word.word,
        );
        if (rxn) {
          const parts = [
            `**${rxn.candidate ? "candidate" : "reaction"} \`${rxn.name}\`**`,
            "",
            "```rea",
            rxn.raw,
            "```",
          ];
          if (rxn.conditions) {
            parts.push("", `${lang === "en" ? "Conditions" : "Условия"}: \`${rxn.conditions}\``);
          }
          if (rxn.rate) {
            parts.push("", `${lang === "en" ? "Rate" : "Скорость"}: \`${rxn.rate}\``);
          }
          return { range, contents: [{ value: parts.join("\n") }] };
        }
      }
      const entry = getReferenceEntries(lang).find((e) => e.keywords?.includes(word.word));
      if (entry) {
        return {
          range,
          contents: [
            { value: `**${entry.title}**\n\n${entry.summary}\n\n\`${entry.syntax ?? ""}\`` },
          ],
        };
      }
      return null;
    },
  });
}
