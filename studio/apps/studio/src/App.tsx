import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Editor, { type OnMount } from "@monaco-editor/react";
import { invoke } from "@tauri-apps/api/core";
import type {
  CheckCertResult,
  ModelFile,
  ParseResult,
  VerifyResult,
  WorkspaceInfo,
} from "@rea/protocol";
import {
  AlertTriangle,
  BadgeCheck,
  BookOpen,
  Boxes,
  Braces,
  CheckCircle2,
  Circle,
  FileCode2,
  FlaskConical,
  GitBranch,
  Layers,
  Loader2,
  Microscope,
  Network,
  Play,
  Save,
  ShieldCheck,
  Sparkles,
  Terminal,
  Workflow,
  XCircle,
} from "lucide-react";
import { ModelGraph } from "./ModelGraph";
import { registerReaLanguage, REA_LANGUAGE_ID } from "./monacoRea";
import "./App.css";

type Panel = "graph" | "state" | "proof" | "time";
type Busy = "verify" | "certify" | null;

const PANEL_META: Record<Panel, { label: string; icon: typeof Network }> = {
  graph: { label: "Model Graph", icon: Network },
  state: { label: "State Space", icon: GitBranch },
  proof: { label: "Proof Inspector", icon: ShieldCheck },
  time: { label: "Time Lab", icon: Microscope },
};

function App() {
  const [workspace, setWorkspace] = useState<WorkspaceInfo | null>(null);
  const [selectedPath, setSelectedPath] = useState("");
  const [content, setContent] = useState("");
  const [analysis, setAnalysis] = useState<ParseResult | null>(null);
  const [dirty, setDirty] = useState(false);
  const [loadingModel, setLoadingModel] = useState(false);
  const [panel, setPanel] = useState<Panel>("graph");
  const [verify, setVerify] = useState<VerifyResult | null>(null);
  const [certify, setCertify] = useState<CheckCertResult | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [toast, setToast] = useState("");
  const toastTimer = useRef<number | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 3200);
  }, []);

  const openModel = useCallback(
    async (path: string) => {
      setLoadingModel(true);
      try {
        const text = await invoke<string>("read_model", { path });
        setSelectedPath(path);
        setContent(text);
        setDirty(false);
        setVerify(null);
        setCertify(null);
        const parsed = await invoke<ParseResult>("analyze_model", { source: text });
        setAnalysis(parsed);
        setPanel("graph");
      } catch (error) {
        notify(`Ошибка открытия: ${String(error)}`);
      } finally {
        setLoadingModel(false);
      }
    },
    [notify],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const info = await invoke<WorkspaceInfo>("workspace_info");
        if (cancelled) return;
        setWorkspace(info);
        const preferred =
          info.models.find((m) => m.path === "examples/switch.rea") ?? info.models[0];
        if (preferred) {
          const text = await invoke<string>("read_model", { path: preferred.path });
          if (cancelled) return;
          setSelectedPath(preferred.path);
          setContent(text);
          const parsed = await invoke<ParseResult>("analyze_model", { source: text });
          if (!cancelled) setAnalysis(parsed);
        }
      } catch (error) {
        if (!cancelled) notify(`Backend недоступен: ${String(error)}`);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [notify]);

  useEffect(() => {
    if (!selectedPath && content === "") return;
    const timer = window.setTimeout(async () => {
      try {
        const parsed = await invoke<ParseResult>("analyze_model", { source: content });
        setAnalysis(parsed);
      } catch {
        // Keep the last good analysis while Tauri is restarting.
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [content, selectedPath]);

  const saveCurrent = useCallback(async (): Promise<boolean> => {
    if (!selectedPath) return false;
    try {
      await invoke("save_model", { path: selectedPath, content });
      setDirty(false);
      return true;
    } catch (error) {
      notify(`Не удалось сохранить: ${String(error)}`);
      return false;
    }
  }, [content, notify, selectedPath]);

  const handleSave = useCallback(async () => {
    if (await saveCurrent()) notify("Сохранено");
  }, [notify, saveCurrent]);

  const handleVerify = useCallback(async () => {
    if (!selectedPath) return;
    if (dirty && !(await saveCurrent())) return;
    setBusy("verify");
    setPanel("proof");
    setVerify(null);
    try {
      const result = await invoke<VerifyResult>("verify_model", { path: selectedPath });
      setVerify(result);
      notify(result.ok ? "Lean принял доказательства" : "Проверка Lean не прошла");
    } catch (error) {
      notify(`Ошибка verify: ${String(error)}`);
    } finally {
      setBusy(null);
    }
  }, [dirty, notify, saveCurrent, selectedPath]);

  const handleCertify = useCallback(async () => {
    if (!selectedPath) return;
    if (dirty && !(await saveCurrent())) return;
    setBusy("certify");
    setPanel("proof");
    setCertify(null);
    try {
      const result = await invoke<CheckCertResult>("certify_model", { path: selectedPath });
      setCertify(result);
      notify(result.ok ? "rea-cert/1 проверен независимо" : "Независимая проверка не прошла");
    } catch (error) {
      notify(`Ошибка certify: ${String(error)}`);
    } finally {
      setBusy(null);
    }
  }, [dirty, notify, saveCurrent, selectedPath]);

  const onMount: OnMount = (editor, monaco) => {
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      void handleSave();
    });
  };

  const groupedModels = useMemo(() => {
    const groups = new Map<string, ModelFile[]>();
    for (const model of workspace?.models ?? []) {
      const list = groups.get(model.group) ?? [];
      list.push(model);
      groups.set(model.group, list);
    }
    return [...groups.entries()];
  }, [workspace]);

  const rates = useMemo(() => {
    const rows = (analysis?.reactions ?? []).map((rxn) => ({
      name: rxn.name,
      rate: rxn.rate ? Number(rxn.rate) : 1,
    }));
    const max = Math.max(1, ...rows.map((r) => r.rate));
    return rows.map((r) => ({ ...r, pct: Math.max(6, (r.rate / max) * 100) }));
  }, [analysis]);

  const speciesCount = analysis?.species.length ?? 0;
  const reactionCount = analysis?.reactions.length ?? 0;
  const claimCount = analysis?.claims.length ?? 0;
  const diagnostics = analysis?.diagnostics ?? [];
  const hasErrors = diagnostics.some((d) => d.severity === "error");

  return (
    <div className="studio">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">R</div>
          <div>
            <div className="brand-name">Rea Studio</div>
            <div className="brand-sub">proof-carrying CRN workbench</div>
          </div>
        </div>

        <div className="topbar-model">
          {selectedPath ? (
            <>
              <FileCode2 size={15} />
              <span className="model-path">{selectedPath}</span>
              {dirty && <span className="dirty-dot" title="Есть несохранённые изменения" />}
            </>
          ) : (
            <span className="muted">Открытие рабочего пространства…</span>
          )}
        </div>

        <div className="topbar-actions">
          <span
            className={`pill ${workspace?.leanAvailable ? "pill-ok" : "pill-warn"}`}
            title={workspace?.leanVersion ?? "Lean toolchain не найден"}
          >
            <Circle size={8} fill="currentColor" strokeWidth={0} />
            {workspace?.leanAvailable ? "Lean ready" : "Lean offline"}
          </span>
          <button
            className="btn"
            onClick={() => void handleSave()}
            disabled={!selectedPath || !dirty || busy !== null}
            title="Сохранить (Ctrl/Cmd+S)"
          >
            <Save size={14} /> Save
          </button>
          <button
            className="btn primary"
            onClick={() => void handleVerify()}
            disabled={!selectedPath || busy !== null}
          >
            {busy === "verify" ? <Loader2 size={14} className="spin" /> : <ShieldCheck size={14} />}
            Verify
          </button>
          <button
            className="btn"
            onClick={() => void handleCertify()}
            disabled={!selectedPath || busy !== null}
            title="Экспорт rea-cert/1 + независимый check-cert"
          >
            {busy === "certify" ? <Loader2 size={14} className="spin" /> : <BadgeCheck size={14} />}
            Certify
          </button>
        </div>
      </header>

      <div className="workspace">
        <aside className="sidebar">
          <div className="sidebar-title">
            <span>Workspace</span>
            <span className="count-badge">{workspace?.models.length ?? 0}</span>
          </div>
          <div className="workspace-root" title={workspace?.root ?? ""}>
            <Boxes size={13} />
            <span>{workspace?.root ? workspace.root.split(/[\\/]/).slice(-2).join("/") : "rea-lab"}</span>
          </div>

          <div className="sidebar-scroll">
            {groupedModels.map(([group, models]) => (
              <div className="model-group" key={group}>
                <div className="group-label">
                  <Layers size={12} /> {group}
                </div>
                {models.map((model) => (
                  <button
                    key={model.path}
                    className={`model-item ${selectedPath === model.path ? "active" : ""}`}
                    onClick={() => void openModel(model.path)}
                    disabled={loadingModel}
                  >
                    <FileCode2 size={14} />
                    <span>{model.name}</span>
                    <small>.rea</small>
                  </button>
                ))}
              </div>
            ))}
          </div>

          <div className="sidebar-footer">
            <div className="trust-title">
              <ShieldCheck size={13} /> Trust boundary
            </div>
            <p>
              Анализ и симуляция недоверенные. Статус «доказано» ставится только после ядра
              Lean и независимого <code>rea-cert/1</code>.
            </p>
          </div>
        </aside>

        <main className="center">
          <div className="editor-shell">
            <div className="editor-tabs">
              <div className="editor-tab active">
                <Braces size={13} />
                {selectedPath ? selectedPath.split("/").pop() : "editor.rea"}
              </div>
              <div className="editor-meta">
                {analysis?.network && <span className="network-name">{analysis.network}</span>}
                <span className={`validity ${hasErrors ? "bad" : "good"}`}>
                  {hasErrors ? <AlertTriangle size={13} /> : <CheckCircle2 size={13} />}
                  {hasErrors ? `${diagnostics.length} diagnostics` : "model parsed"}
                </span>
              </div>
            </div>
            <div className="editor-host">
              <Editor
                language={REA_LANGUAGE_ID}
                theme="rea-dark"
                value={content}
                beforeMount={(monaco) => {
                  registerReaLanguage(monaco);
                  monaco.editor.defineTheme("rea-dark", {
                    base: "vs-dark",
                    inherit: true,
                    rules: [
                      { token: "keyword", foreground: "ff7ac6", fontStyle: "bold" },
                      { token: "type.identifier", foreground: "7aa2f7" },
                      { token: "number", foreground: "ffcb6b" },
                      { token: "operator", foreground: "89ddff" },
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
                    },
                  });
                }}
                onMount={onMount}
                onChange={(value) => {
                  setContent(value ?? "");
                  setDirty(true);
                }}
                options={{
                  fontSize: 14,
                  lineHeight: 22,
                  fontFamily: "'JetBrains Mono', 'Cascadia Code', Consolas, monospace",
                  fontLigatures: true,
                  minimap: { enabled: true, scale: 1 },
                  smoothScrolling: true,
                  scrollBeyondLastLine: false,
                  padding: { top: 12, bottom: 12 },
                  automaticLayout: true,
                  tabSize: 4,
                  renderWhitespace: "selection",
                  cursorBlinking: "smooth",
                  guides: { indentation: true },
                }}
              />
            </div>
          </div>

          <section className="bottom-panel">
            <div className="panel-tabs">
              {(Object.keys(PANEL_META) as Panel[]).map((key) => {
                const meta = PANEL_META[key];
                const Icon = meta.icon;
                return (
                  <button
                    key={key}
                    className={`panel-tab ${panel === key ? "active" : ""}`}
                    onClick={() => setPanel(key)}
                  >
                    <Icon size={14} /> {meta.label}
                  </button>
                );
              })}
              <div className="panel-spacer" />
              <span className="panel-hint">
                {speciesCount} species · {reactionCount} reactions · {claimCount} claims
              </span>
            </div>

            <div className="panel-body">
              {panel === "graph" && <ModelGraph analysis={analysis} />}

              {panel === "state" && (
                <div className="placeholder-panel">
                  <div className="metric-grid">
                    <div className="metric-card">
                      <div className="metric-value">{speciesCount}</div>
                      <div className="metric-label">species</div>
                    </div>
                    <div className="metric-card">
                      <div className="metric-value">{reactionCount}</div>
                      <div className="metric-label">reactions</div>
                    </div>
                    <div className="metric-card">
                      <div className="metric-value">{claimCount}</div>
                      <div className="metric-label">claims</div>
                    </div>
                    <div className="metric-card">
                      <div className="metric-value">{analysis?.lines ?? 0}</div>
                      <div className="metric-label">source lines</div>
                    </div>
                  </div>
                  <div className="next-card">
                    <div className="next-card-title">
                      <GitBranch size={15} /> State Space Explorer
                    </div>
                    <p>
                      Модель разобрана, граф видов и реакций уже интерактивен. Следующий слой —
                      BFS/SCC/циклы/тупики из <code>rea-engine</code> и визуализация достижимых
                      состояний, свидетелей и замкнутых множеств.
                    </p>
                    <div className="reaction-strip">
                      {(analysis?.reactions ?? []).map((rxn) => (
                        <div className="reaction-chip" key={rxn.name}>
                          <span className="rxn-name">{rxn.name}</span>
                          <span>
                            {rxn.lhs} <b>→</b> {rxn.rhs}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {panel === "proof" && (
                <div className="proof-panel">
                  <div className="proof-claims">
                    <div className="section-kicker">
                      <ShieldCheck size={13} /> Утверждения модели
                    </div>
                    {(analysis?.claims ?? []).length === 0 && (
                      <div className="empty-note">В модели нет `check`-утверждений.</div>
                    )}
                    {(analysis?.claims ?? []).map((claim) => (
                      <div className="claim-row" key={`${claim.kind}-${claim.name}`}>
                        <span className="kind-badge">{claim.kind}</span>
                        <span className="claim-name">{claim.name}</span>
                        <span className="claim-line">:{claim.line}</span>
                        <Circle size={8} className="claim-pending" fill="currentColor" strokeWidth={0} />
                      </div>
                    ))}
                  </div>
                  <div className="proof-results">
                    <div className="proof-actions">
                      <button
                        className="btn primary"
                        onClick={() => void handleVerify()}
                        disabled={!selectedPath || busy !== null}
                      >
                        {busy === "verify" ? <Loader2 size={14} className="spin" /> : <Play size={14} />}
                        Lean build
                      </button>
                      <button
                        className="btn"
                        onClick={() => void handleCertify()}
                        disabled={!selectedPath || busy !== null}
                      >
                        {busy === "certify" ? <Loader2 size={14} className="spin" /> : <BadgeCheck size={14} />}
                        rea-cert/1 + independent check
                      </button>
                    </div>

                    {!verify && !certify && (
                      <div className="empty-result">
                        <Sparkles size={18} />
                        <p>
                          Запусти <b>Lean build</b>, чтобы сгенерировать и проверить доказательства,
                          или <b>Certify</b>, чтобы экспортировать JSON и прогнать независимый чекер.
                        </p>
                      </div>
                    )}

                    {verify && (
                      <div className={`result-card ${verify.ok ? "ok" : "fail"}`}>
                        <div className="result-head">
                          {verify.ok ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
                          <b>{verify.ok ? "Lean принял доказательства" : "Lean отклонил"}</b>
                          <span className="result-time">{verify.elapsedMs} ms</span>
                        </div>
                        <pre>{verify.stdout}{verify.stderr}</pre>
                      </div>
                    )}

                    {certify && (
                      <div className={`result-card ${certify.ok ? "ok" : "fail"}`}>
                        <div className="result-head">
                          {certify.ok ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
                          <b>{certify.ok ? "rea-cert/1 проверен независимо" : "Ошибка check-cert"}</b>
                          <span className="result-time">{certify.elapsedMs} ms</span>
                        </div>
                        <pre>{certify.output}</pre>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {panel === "time" && (
                <div className="placeholder-panel">
                  <div className="next-card">
                    <div className="next-card-title">
                      <Microscope size={15} /> Time Lab
                    </div>
                    <p>
                      Здесь появятся Gillespie-ансамбли, CTMC/ODE-траектории и фазовые портреты.
                      Уже сейчас редактор читает <code>rate = r</code> из реакций.
                    </p>
                    {rates.length === 0 ? (
                      <div className="empty-note">Открой модель с реакциями, чтобы увидеть скорости.</div>
                    ) : (
                      <div className="rate-list">
                        {rates.map((r) => (
                          <div className="rate-row" key={r.name}>
                            <span className="rate-name">{r.name}</span>
                            <div className="rate-track">
                              <div className="rate-fill" style={{ width: `${r.pct}%` }} />
                            </div>
                            <span className="rate-value">{r.rate}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>
        </main>

        <aside className="inspector">
          <div className="inspector-title">
            <span>Inspector</span>
            <span className="inspector-net">{analysis?.network ?? "—"}</span>
          </div>

          <div className="inspector-scroll">
            {diagnostics.length > 0 && (
              <section className="inspect-section diagnostics">
                <div className="section-kicker">
                  <AlertTriangle size={13} /> Diagnostics
                </div>
                {diagnostics.map((d, i) => (
                  <div className={`diag-row ${d.severity}`} key={`${d.line}-${i}`}>
                    <span className="diag-line">:{d.line}</span>
                    <span>{d.message}</span>
                  </div>
                ))}
              </section>
            )}

            <section className="inspect-section">
              <div className="section-kicker">
                <FlaskConical size={13} /> Species <span className="kicker-count">{speciesCount}</span>
              </div>
              <div className="chips">
                {(analysis?.species ?? []).map((s) => (
                  <span className="chip species-chip" key={s}>{s}</span>
                ))}
              </div>
            </section>

            <section className="inspect-section">
              <div className="section-kicker">
                <Workflow size={13} /> Reactions <span className="kicker-count">{reactionCount}</span>
              </div>
              {(analysis?.reactions ?? []).map((rxn) => (
                <div className="inspector-reaction" key={rxn.name}>
                  <div className="ir-head">
                    <span className="ir-name">{rxn.name}</span>
                    {rxn.rate && <span className="rate-badge">rate {rxn.rate}</span>}
                  </div>
                  <code>{rxn.lhs} → {rxn.rhs}</code>
                  {rxn.conditions && <div className="ir-cond">{rxn.conditions}</div>}
                </div>
              ))}
            </section>

            <section className="inspect-section">
              <div className="section-kicker">
                <BookOpen size={13} /> Claims <span className="kicker-count">{claimCount}</span>
              </div>
              {(analysis?.claims ?? []).map((claim) => (
                <button
                  className="claim-inspector-row"
                  key={`${claim.kind}-${claim.name}`}
                  onClick={() => setPanel("proof")}
                >
                  <span className="kind-badge">{claim.kind}</span>
                  <span className="claim-name">{claim.name}</span>
                  <Terminal size={12} className="claim-open" />
                </button>
              ))}
            </section>
          </div>
        </aside>
      </div>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

export default App;
