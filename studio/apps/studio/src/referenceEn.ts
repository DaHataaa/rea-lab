/**
 * English overrides for the built-in Rea reference.
 *
 * Keys are `ReferenceEntry.id` values from `reference.ts`.  Only human-readable
 * fields are overridden; code examples, insert templates and keywords keep
 * working in both languages.
 */
export interface ReferenceOverride {
  title?: string;
  syntax?: string;
  summary?: string;
  example?: string;
}

export const REFERENCE_EN: Record<string, ReferenceOverride> = {
  // -------------------------------------------------------------------- guide
  "guide-quickstart": {
    title: "Quick start: from model to proof",
    syntax: "Workspace → Monaco → Visualizations → Verify / Certify",
    summary:
      "1) Open a model in Workspace (Ctrl+P searches; + or Ctrl+N creates a new one from a template). 2) Edit in Monaco: errors are underlined and the Inspector shows species, reactions, rates and claims. 3) Bottom panel: Model Graph, State Space, Proof Inspector, Time Lab. 4) Click Verify — Lean builds the proofs; Certify exports rea-cert/1 and verifies it with the independent check-cert. 5) In Time Lab click Run for Gillespie/ODE/ensemble; in State Space click Build State Space for the BFS graph.",
  },
  "guide-syntax": {
    title: "Rea syntax: complete cheat sheet",
    syntax: "model Name { species ...; init ...; reaction; claim; }",
    summary:
      "A model starts with network or model Name. Then: species A, B, C; init or scenario name: A = 1 (omitted species are 0; sweep for k in a..b step s). Reactions: reaction [name] [rate = r]: 2 A + B -> C [unless ...] [when ...]; shorter: name: A -> B @ r. Claims: check <kind> [name]: ... or without check: invariant total: ..., always safe: ..., reachable other: ..., deadlock-free;. Supported: ;, optional { }, trailing \\ continuations, # // /* */ comments, Unicode arrows and && || !. States in reachable/unreachable/unique-deadlock/converge may use species assignments: A = 1, C = 1.",
  },
  "guide-edit": {
    title: "Editor, diagnostics and shortcuts",
    summary:
      "Ctrl/Cmd+S saves the file (a yellow dot means unsaved changes). Ctrl/Cmd+P focuses model search, Ctrl/Cmd+N opens the new-model wizard, F1 or ? opens Help, Esc closes Help/Updates/modals. Parser errors are underlined in Monaco and listed in Diagnostics on the right; clicking a diagnostic jumps to the line. Completions suggest keywords, species, reactions and check snippets; hovering a check kind shows syntax and meaning.",
  },
  "guide-graph": {
    title: "Model Graph and Inspector",
    syntax: "bottom panel → Model Graph / Inspector",
    summary:
      "Model Graph is a species–reaction hypergraph: blue nodes are species, pink nodes are reactions, dashed yellow nodes are candidate reactions; grey edges are reactants, green edges are products. Hover a node for a highlight; the mouse wheel zooms quickly, dragging pans; buttons on the right: +, percentage (reset to 100%), −, fit; double-click the background to fit. The Inspector on the right shows species, reactions with unless/when conditions and rates, claims and diagnostics; clicking a claim opens Proof Inspector, ? opens help for that check kind.",
  },
  "guide-state-space": {
    title: "State Space: reachable-state graph",
    syntax: "bottom panel → State Space → Build State Space",
    summary:
      "The Rust engine runs BFS from the initial state (cap limits the number of vertices; multiple scenarios can be selected). Click a state to see concentrations and enabled reactions; for the selected state the shortest path from initial is built, and for a cycle an explicit witness cycle is available (Show/Hide). Zoom panel: +, percentage (reset to 100%), −, fit, focus selected; the wheel zooms quickly, dragging pans, double-click background fits, double-click a state centers and zooms it. Badges show states / edges / deadlocks / cycle|acyclic / cap reached.",
  },
  "guide-time-lab": {
    title: "Time Lab: Gillespie, ODE, ensemble and phase portrait",
    syntax: "bottom panel → Time Lab → Run",
    summary:
      "Set Steps, Seed (and Runs for the ensemble) and click Run. Trajectories: Gillespie step-lines and dashed RK4 ODE curves (ODE toggle). Ensemble: mean lines of all species, a p10–p90 band for the selected species, final mean ± σ, min–max, deadlock share. Phase portrait: two species on X/Y axes, Gillespie path, ODE curve, initial/final markers. In every mode: wheel zooms, drag pans, + / % / − / fit panel, click percentage or double-click the chart resets; the phase portrait zooms both axes. The side panel (rates/events/statistics) is resizable.",
  },
  "guide-proof": {
    title: "Proofs: Verify, Certify, JSON checker and TCB",
    syntax: "top bar Verify / Certify · Proof Inspector",
    summary:
      "Verify saves the model and runs the Lean build; a claim becomes verified only after the Lean kernel accepts it (failed — rejected, stale — model changed after verification). Certify exports rea-cert/1, runs the independent check-cert and opens the Certificates tab: theorem, description, payload, Lean code; Export JSON / Export Lean write files to Downloads/ReaStudio-exports. The Verify JSON tab accepts any certificate (paste or use the Certify result), strict mode forbids kernel-only claims. TCB / Trust shows the Lean version, last check results, axiom audit (sorryAx) and trust boundary.",
  },
  "guide-troubleshooting": {
    title: "Common issues and fixes",
    syntax: "diagnostic → line → fix",
    summary:
      "“species not declared” — add it to species before use. “reaction expects ->” — check the arrow and the name before the colon. In when only comparisons joined by commas/and are supported (no or/not or !=). “cap reached” — increase cap and rebuild State Space. “deadlock” in Time Lab means all reactions are disabled (often due to unless/when) — not a simulator error. If Lean is offline, check that lake is in PATH; Certify/check-cert and simulations still work. If an update download fails, use Download manually or retry. Double-click a splitter to reset pane sizes; the maximize button expands the visualization panel.",
  },

  // ------------------------------------------------------------------- claims
  "claim-invariant": {
    syntax: "check invariant name: expression = const",
    summary:
      "Linear P-invariant: y·x is constant on all reachable states. Also generates ode_drift_* — zero CTMC/ODE drift.",
  },
  "claim-bound": {
    syntax: "check bound name: expression",
    summary:
      "Bound from a non-negative invariant: when every species weight ≥ 1, its concentration never exceeds the initial value.",
  },
  "claim-siphon": {
    syntax: "check siphon name: A, B",
    summary:
      "A siphon that is empty initially stays empty: these species can never appear; useful for unreachability proofs.",
  },
  "claim-trap": {
    syntax: "check trap name: A, B",
    summary:
      "A trap marked initially always contains at least one molecule from the set.",
  },
  "claim-ranking": {
    syntax: "check ranking name: expression  |  check ranking name: auto",
    summary:
      "Linear ranking with non-negative weights: decreases by at least 1 on every reaction ⇒ no infinite executions.",
  },
  "claim-lyapunov": {
    syntax: "check lyapunov name: expression",
    summary:
      "Linear Lyapunov function: non-increasing on transitions; with non-negative rates the CTMC drift and ODE derivative are ≤ 0.",
  },
  "claim-converge": {
    syntax: "check converge name: <ranking|auto> -> <state|formula>",
    summary:
      "Every maximal execution is finite and ends in the target; auto builds a table ranking for a finite acyclic graph.",
  },
  "claim-inevitable": {
    syntax: "check inevitable name: <ranking outside target|auto> -> <formula>",
    summary:
      "Every infinite execution visits the target, and every reachable deadlock satisfies it.",
  },
  "claim-fair": {
    syntax: "check fair name: <reaction|auto> -> <formula>",
    summary:
      "Weak fairness: the selected reaction is enabled in every state outside the target and strictly decreases the table ranking; other reactions do not increase the rank.",
  },
  "claim-strong-fair": {
    syntax: "check strong-fair name: <reaction|auto> -> <formula>",
    summary:
      "Strong fairness: the reaction may be disabled in some states; a detour ranking proves it cannot be avoided forever.",
  },
  "claim-always": {
    syntax: "check always name: <formula>",
    summary:
      "The formula holds in all reachable states. For an infinite state space it can be proved symbolically from linear invariants.",
  },
  "claim-ef": {
    syntax: "check ef name: <formula>",
    summary:
      "CTL EF: from every reachable state there is a path to a state where the formula holds (table of witness traces).",
  },
  "claim-eg": {
    syntax: "check eg name: <formula>",
    summary:
      "CTL EG: there is an infinite execution that stays inside the P-subgraph forever; the formula may be false in other reachable states.",
  },
  "claim-until": {
    syntax: "check until name: <P> until <Q>",
    summary:
      "LTL Until: in every reachable state P or Q holds, and every execution reaches Q; outside Q a table/linear ranking is used.",
  },
  "claim-release": {
    syntax: "check release name: <P> release <Q>",
    summary:
      "LTL Release P R Q: Q holds up to and including the first P; if P never occurs — Q always holds. After the first P there are no restrictions on Q.",
  },
  "claim-reachable-if": {
    syntax: "check reachable-if name: <formula>",
    summary:
      "There exists a reachable state where the formula holds; an explicit witness trace is generated.",
  },
  "claim-unreachable-if": {
    syntax: "check unreachable-if name: <formula>",
    summary: "No reachable state satisfies the formula.",
  },
  "claim-reachable": {
    syntax: "check reachable name: n1, ..., nn",
    summary:
      "The specified state is reachable; an explicit witness trace is generated.",
  },
  "claim-unreachable": {
    syntax: "check unreachable name: n1, ..., nn",
    summary:
      "The specified state is unreachable; the certificate is searched automatically via an invariant, siphon or closed set.",
  },
  "claim-deadlock-free": {
    syntax: "check deadlock-free [name]",
    summary: "Every reachable state has at least one enabled reaction.",
  },
  "claim-unique-deadlock": {
    syntax: "check unique-deadlock name: n1, ..., nn",
    summary: "Any reachable deadlock equals the specified state.",
  },
  "claim-acyclic": {
    syntax: "check acyclic [name]",
    summary:
      "The reachable state graph is acyclic; an explicit table ranking is built, no linear ranking is required.",
  },
  "claim-cycle": {
    syntax: "check cycle [name]",
    summary:
      "Prove that an infinite execution exists: a reachable cycle of states is exhibited.",
  },
  "claim-exact": {
    syntax: "check exact [name]",
    summary:
      "Complete characterization Reachable x0 x ↔ x ∈ C: a witness trace is generated for every state in C.",
  },
  "claim-reversible": {
    syntax: "check reversible [name]",
    summary:
      "Reversibility: the initial state x0 is reachable from every reachable state (reverse witness traces).",
  },
  "claim-can-fire": {
    syntax: "check can-fire name: <reaction>",
    summary: "There exists a reachable state in which the reaction is enabled.",
  },
  "claim-dead-reaction": {
    syntax: "check dead-reaction name: <reaction>",
    summary: "The reaction is never enabled in any reachable state.",
  },
  "claim-leads-to": {
    syntax: "check leads-to name: <P> -> <Q>",
    summary:
      "From every reachable state satisfying P there is a path to a state satisfying Q (possibility, not inevitability).",
  },
  "claim-explore": {
    syntax: "check explore [name]",
    summary: "All reachable states belong to an explicit finite closed list.",
  },

  // ----------------------------------------------------------------- language
  "lang-network": {
    title: "network / model — model name",
    syntax: "network Name   # or model Name { ... }",
    summary:
      "First statement of the file. `network` can be replaced by `model`; optional { } delimit the model block. The name defines the Lean module Rea.Generated.Name; use Latin letters/digits/_.",
  },
  "lang-species": {
    title: "species — species declaration",
    syntax: "species A, B, C   # or species A B C",
    summary:
      "Fixes the order of species — also the order of numbers in states (n1, n2, ...). Species are declared before init/reaction/check.",
  },
  "lang-init": {
    title: "init / scenario — initial state and scenarios",
    syntax: "init A = 2, B = 0   # or scenario high: A = 2",
    summary:
      "Omitted species default to 0. Several init/scenario statements define scenarios (modules <Name>_s1, _s2, ...); scenario names are shown in Studio. Sweep: init A = k, B = 0 for k in 1..5 step 2.",
  },
  "lang-reaction": {
    title: "reaction — reaction",
    syntax: "reaction [name] [rate = r]: 2 A + B -> C [unless ...] [when ...]",
    summary:
      "Arrow -> or →. The reaction keyword is optional: `toB: A -> B @ 0.5`. unless C — inhibition when C=0/threshold; when L <= R, ... — linear guards. rate can be set via [rate = r] or the @ r suffix.",
  },
  "lang-candidate": {
    title: "candidate — reaction for synthesis",
    syntax: "candidate name: ...",
    summary:
      "Same as reaction, but goes into the candidate pool of proof-carrying synthesis; `rea synthesize` enumerates subsets and checks all claims.",
  },
  "lang-comments": {
    title: "Comments and Unicode readability",
    syntax: "# ...   // ...   /* ... */",
    summary:
      "Line comments # and //, non-nested block /* ... */. Unicode aliases → ≤ ≥ ≠ ∧ ∨ ¬ ⇒ × · are normalized to ASCII.",
    example:
      "reaction r: A → B   // Unicode arrow\ncheck always safe: ¬ (C ≥ 1) ∨ A ≤ 2",
  },

  // ------------------------------------------------------------------ formulas
  "formula-logic": {
    title: "Boolean formulas",
    summary:
      "Precedence: => (implication) below or, below and, below not. Formulas compare linear expressions over species.",
  },
  "formula-compare": {
    title: "Comparisons and linear expressions",
    syntax: "expression (<= | >= | < | > | = | !=) expression",
    summary:
      "Expressions are integer linear combinations of species: +, -, integer coefficients, *, constants. In when only conjunctive comparisons are supported (no !=).",
  },
  "formula-unicode": {
    title: "Unicode aliases and operators",
    syntax: "→ ⇒ ≤ ≥ ≠ ∧ ∨ ¬ × ·   && || !",
    summary:
      "You can write mathematical symbols and familiar operators: the parser normalizes them to ->, =>, <=, >=, !=, and, or, not, *. Prefix `!` never breaks `!=`.",
  },

  // ------------------------------------------------------- compact Rea syntax
  "lang-model-block": {
    title: "Rea syntax: model, braces and ;",
    syntax: "model Name { ... ; }",
    summary:
      "`network` can be replaced by `model`. Statements are separated by `;` or newlines; optional { } delimit the model block, and several statements may share one line.",
  },
  "lang-shorthand": {
    title: "Shorthand reactions and claims",
    syntax: "toB: A -> B @ r;   invariant total: A + B = 1;   deadlock-free",
    summary:
      "Inside a model you can omit `reaction` and `check`: a statement with `->` (and an optional `name:`) is a reaction, while a statement starting with a check kind is a claim. Explicit keywords always take precedence.",
  },
  "lang-line-continuation": {
    title: "Line continuation and && || !",
    syntax: "expression \\",
    summary:
      "Long reactions or formulas can span lines: a trailing `\\` joins the next physical line. Formulas accept `&&`, `||`, `!` (distinct from `!=`) alongside `and/or/not` and Unicode aliases.",
  },
  "lang-named-state": {
    title: "Named states",
    syntax: "A = 0, B = 1",
    summary:
      "In reachable, unreachable, unique-deadlock and converge a state can be written as species assignments: order does not matter, omitted species are 0. In converge a single bare `A = 1` stays a formula; several assignments or `(A = 1)` denote a state.",
  },
  "lang-scenario": {
    title: "Scenarios and stepped sweeps",
    syntax: "scenario high: A = 3   |   init A = k, B = 0 for k in 1..5 step 2",
    summary:
      "`scenario name: ...` is equivalent to `init ...`; the name is displayed by the Studio scenario selector. init accepts an optional colon, and sweeps support `step s` (default 1).",
  },

  // ------------------------------------------------------------------ workflow
  "workflow-create": {
    title: "Minimal model",
    summary:
      "Start with network, declare species, the initial state and reactions, then add check claims. The inspector on the right immediately shows species/reactions/errors.",
  },
  "workflow-commands": {
    title: "Rea CLI commands",
    summary:
      "discover — candidates; sim — Gillespie exploration; build — Lean proofs; certify — rea-cert/1 JSON; check-cert — independent checker; synthesize — proof-carrying synthesis.",
  },
  "workflow-verify": {
    title: "Verify and Certify in Studio",
    syntax: "Proof Inspector panel / top bar buttons",
    summary:
      "Verify saves the file and runs the Lean build; Certify exports rea-cert/1 and runs the independent check-cert. The UI status is updated only after the Lean kernel/checker responds.",
    example:
      "Click Verify → Proof Inspector opens with timing, stdout and stderr.",
  },
  "workflow-lsp": {
    title: "Language Server (rea-lsp)",
    summary:
      "Rust LSP server: full-sync documents, diagnostics, hover summaries. Planned: completion, semantic tokens and a VS Code extension on top of the same server.",
    example: "stdio LSP; will be connectable in VS Code/Neovim settings.",
  },

  // ----------------------------------------------------------------- shortcuts
  "shortcut-save": {
    title: "Save model",
    summary:
      "Saves the current .rea file to the workspace; a yellow dot next to the file shows unsaved changes.",
  },
  "shortcut-help": {
    title: "Open help",
    syntax: "F1 or ?",
    summary:
      "Opens/closes the Rea Reference & Help drawer. Search across all sections; Escape closes the panel.",
  },
  "shortcut-diagnostics": {
    title: "Go to diagnostic",
    syntax: "click a Diagnostics row",
    summary:
      "The editor scrolls to the given line; diagnostic markers are also shown inline in Monaco.",
  },
  "shortcut-claim-help": {
    title: "Help for a check kind",
    syntax: "? button next to a claim / click the kind badge",
    summary:
      "Opens help for a specific check kind (invariant, fair, release, ...) with syntax, meaning and an example.",
  },

  // --------------------------------------------------------------------- trust
  "trust-tcb": {
    title: "Trust boundary",
    syntax: "Lean kernel ⊂ TCB; Python/Rust/JS — no",
    summary:
      "The parser, analysis, simulation and UI are untrusted. The formal guarantee is only the generated Lean theorem checked by the Lean kernel; the independent check-cert is an additional control.",
  },
  "trust-axioms": {
    title: "Axioms and sorryAx",
    summary:
      "Audit of all generated theorems: standard Lean axioms are allowed (propext, Classical.choice, Quot.sound); sorryAx is forbidden.",
  },
  "trust-cert": {
    title: "rea-cert/1 and the independent checker",
    summary:
      "JSON certificates can be checked by a separate implementation (rea_lang/checker.py) that does not import the generator. Symbolic always claims outside enumeration are marked kernel-only.",
  },
};
