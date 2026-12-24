import type { Monaco } from "@monaco-editor/react";

export const REA_LANGUAGE_ID = "rea";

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
      "species",
      "init",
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
        [/->|→|=>|⇒|<=|>=|≤|≥|!=|≠|=|<|>/, "operator"],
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
