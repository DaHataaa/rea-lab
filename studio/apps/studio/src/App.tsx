import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import Editor, { type Monaco, type OnMount } from "@monaco-editor/react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import type {
  AxiomAuditResult,
  CertDocument,
  CertificateClaim,
  CheckCertResult,
  DownloadResult,
  EnsembleResult,
  InstallNowResult,
  ModelFile,
  OdeResult,
  ParseResult,
  ReleaseAsset,
  SimulationResult,
  StateSpaceResult,
  UpdateInfo,
  VerifyResult,
  WorkspaceInfo,
} from "@rea/protocol";
import {
  AlertTriangle,
  BadgeCheck,
  BookOpen,
  Boxes,
  Braces,
  ChartLine,
  ChartScatter,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Copy,
  Download,
  Ellipsis,
  ExternalLink,
  FileCheck2,
  FileCode2,
  FlaskConical,
  GitBranch,
  HelpCircle,
  Languages,
  Layers,
  Loader2,
  Maximize2,
  Microscope,
  Minimize2,
  Network,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  Workflow,
  X,
  XCircle,
} from "lucide-react";
import { EnsembleChart } from "./EnsembleChart";
import { ModelGraph } from "./ModelGraph";
import { PhasePortrait } from "./PhasePortrait";
import { ResizeHandle } from "./ResizeHandle";
import { SimulationChart } from "./SimulationChart";
import { StateGraph } from "./StateGraph";
import { ZoomPanel } from "./ZoomPanel";
import { speciesColor } from "./echarts";
import type { ChartController } from "./echarts";
import {
  registerReaIntelligence,
  registerReaLanguage,
  REA_LANGUAGE_ID,
} from "./monacoRea";
import {
  categoryLabels,
  searchReference,
  type ReferenceCategory,
  type ReferenceEntry,
} from "./reference";
import { useI18n, type MessageKey } from "./i18n";
import "./App.css";

type Panel = "graph" | "state" | "proof" | "time";
type Busy = "verify" | "certify" | null;
type ProofTab = "result" | "certs" | "checker" | "tcb";
type TimeView = "trajectories" | "ensemble" | "phase";
type EditorInstance = Parameters<OnMount>[0];

interface CertEntry {
  module: string;
  claim: CertificateClaim;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function usePersistentSize(key: string, initial: number, min: number, max: number) {
  const [value, setValue] = useState<number>(() => {
    try {
      const raw = window.localStorage.getItem(key);
      const parsed = raw === null ? NaN : Number(raw);
      if (Number.isFinite(parsed)) return Math.min(max, Math.max(min, parsed));
    } catch {
      // localStorage may be unavailable in some webviews.
    }
    return initial;
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(key, String(value));
    } catch {
      // Ignore storage restrictions.
    }
  }, [key, value]);
  const adjust = useCallback(
    (delta: number) => {
      setValue((v) => Math.min(max, Math.max(min, v + delta)));
    },
    [max, min],
  );
  return [value, setValue, adjust] as const;
}

const NEW_MODEL_TEMPLATES = [
  {
    id: "switch",
    label: "Switch — переключатель A ↔ B",
    description: "Компактный синтаксис: model { }, ;, @ rate, инвариант суммы, deadlock-free, cycle, explore.",
  },
  {
    id: "threshold",
    label: "Threshold — пороговый ингибитор",
    description: "unless C >= 2, ранжирование, acyclic, converge, always.",
  },
  {
    id: "inhibitor",
    label: "Inhibitor — unless I",
    description: "Ветвление A -> B / A -> I, инвариант, ranking, reachable-if.",
  },
  {
    id: "blank",
    label: "Blank — минимальная модель",
    description: "Компактный синтаксис: model { }, два вида, одна реакция, explore states.",
  },
] as const;

const HELP_CATEGORIES: Array<ReferenceCategory | "all"> = [
  "all",
  "guide",
  "language",
  "formula",
  "claim",
  "workflow",
  "shortcut",
  "trust",
];

const PANEL_META: Record<Panel, { label: MessageKey; icon: typeof Network }> = {
  graph: { label: "Model Graph", icon: Network },
  state: { label: "State Space", icon: GitBranch },
  proof: { label: "Proof Inspector", icon: ShieldCheck },
  time: { label: "Time Lab", icon: Microscope },
};

function App() {
  const { lang, t, toggleLang } = useI18n();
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
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpQuery, setHelpQuery] = useState("");
  const [helpCategory, setHelpCategory] = useState<ReferenceCategory | "all">("all");
  const [appVersion, setAppVersion] = useState("…");
  const [updateOpen, setUpdateOpen] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [updateError, setUpdateError] = useState("");
  const [updateBusy, setUpdateBusy] = useState(false);
  const [downloadingUrl, setDownloadingUrl] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState<DownloadResult | null>(null);
  const [installMessage, setInstallMessage] = useState("");
  const [simSteps, setSimSteps] = useState(20);
  const [simSeed, setSimSeed] = useState(1);
  const [simRuns, setSimRuns] = useState(24);
  const [simulation, setSimulation] = useState<SimulationResult | null>(null);
  const [ode, setOde] = useState<OdeResult | null>(null);
  const [ensemble, setEnsemble] = useState<EnsembleResult | null>(null);
  const [ensembleFocus, setEnsembleFocus] = useState(0);
  const [timeView, setTimeView] = useState<TimeView>("trajectories");
  const [chartZoom, setChartZoom] = useState(100);
  const [phaseX, setPhaseX] = useState(0);
  const [phaseY, setPhaseY] = useState(1);
  const [showOde, setShowOde] = useState(true);
  const [simError, setSimError] = useState("");
  const [simBusy, setSimBusy] = useState(false);
  const [space, setSpace] = useState<StateSpaceResult | null>(null);
  const [spaceBusy, setSpaceBusy] = useState(false);
  const [spaceError, setSpaceError] = useState("");
  const [spacePath, setSpacePath] = useState("");
  const [spaceCap, setSpaceCap] = useState(2000);
  const [initIndex, setInitIndex] = useState(0);
  const [installingNow, setInstallingNow] = useState(false);
  const [newModelOpen, setNewModelOpen] = useState(false);
  const [newModelName, setNewModelName] = useState("NewModel");
  const [newModelTemplate, setNewModelTemplate] = useState<string>("switch");
  const [newModelError, setNewModelError] = useState("");
  const [newModelBusy, setNewModelBusy] = useState(false);
  const [fileMenu, setFileMenu] = useState<{
    path: string;
    name: string;
    group: string;
    x: number;
    y: number;
  } | null>(null);
  const [pendingOpenPath, setPendingOpenPath] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<{
    path: string;
    name: string;
    group: string;
  } | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameError, setRenameError] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    path: string;
    name: string;
    group: string;
  } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [selectedState, setSelectedState] = useState<number | null>(null);
  const [highlightCycle, setHighlightCycle] = useState(false);
  const [proofTab, setProofTab] = useState<ProofTab>("result");
  const [certDoc, setCertDoc] = useState<CertDocument | null>(null);
  const [selectedCert, setSelectedCert] = useState<CertEntry | null>(null);
  const [axiomResult, setAxiomResult] = useState<AxiomAuditResult | null>(null);
  const [axiomBusy, setAxiomBusy] = useState(false);
  const [certCheckInput, setCertCheckInput] = useState("");
  const [certCheckStrict, setCertCheckStrict] = useState(false);
  const [certCheckBusy, setCertCheckBusy] = useState(false);
  const [certCheckResult, setCertCheckResult] = useState<CheckCertResult | null>(null);
  const [exportPath, setExportPath] = useState("");
  const [sidebarWidth, setSidebarWidth, adjustSidebar] = usePersistentSize(
    "rea.sidebarWidth",
    232,
    180,
    380,
  );
  const [inspectorWidth, setInspectorWidth, adjustInspector] = usePersistentSize(
    "rea.inspectorWidth",
    306,
    240,
    460,
  );
  const [stateSideWidth, setStateSideWidth, adjustStateSide] = usePersistentSize(
    "rea.stateSideWidth",
    230,
    170,
    360,
  );
  const [timeSideWidth, setTimeSideWidth, adjustTimeSide] = usePersistentSize(
    "rea.timeSideWidth",
    248,
    190,
    420,
  );
  const [centerSplit, setCenterSplit, adjustCenterSplit] = usePersistentSize(
    "rea.centerSplit",
    54,
    25,
    76,
  );
  const [modelQuery, setModelQuery] = useState("");
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const centerRef = useRef<HTMLElement | null>(null);
  const modelSearchRef = useRef<HTMLInputElement | null>(null);
  const toastTimer = useRef<number | null>(null);
  const editorRef = useRef<EditorInstance | null>(null);
  const monacoRef = useRef<Monaco | null>(null);
  const analysisRef = useRef<ParseResult | null>(null);
  const langRef = useRef(lang);
  const certCheckResultRef = useRef<HTMLDivElement | null>(null);
  const chartControllerRef = useRef<ChartController | null>(null);
  const handleSaveRef = useRef<() => void>(() => {});
  analysisRef.current = analysis;
  langRef.current = lang;

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 3200);
  }, []);

  const openHelp = useCallback(
    (query = "", category: ReferenceCategory | "all" = "all") => {
      setHelpQuery(query);
      setHelpCategory(category);
      setUpdateOpen(false);
      setNewModelOpen(false);
      setHelpOpen(true);
    },
    [],
  );

  const toggleHelp = useCallback(() => {
    if (helpOpen) {
      setHelpOpen(false);
      return;
    }
    setUpdateOpen(false);
    setNewModelOpen(false);
    setHelpOpen(true);
  }, [helpOpen]);

  const checkUpdates = useCallback(async (silent = false) => {
    setUpdateBusy(true);
    if (!silent) setUpdateError("");
    try {
      const info = await invoke<UpdateInfo>("check_updates");
      setUpdateInfo(info);
      setAppVersion(info.currentVersion);
      setUpdateError("");
    } catch (error) {
      if (!silent) setUpdateError(String(error));
    } finally {
      setUpdateBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!certCheckResult) return;
    certCheckResultRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [certCheckResult]);

  useEffect(() => {
    setChartZoom(100);
  }, [timeView, simulation, ensemble]);

  useEffect(() => {
    void checkUpdates(true);
    invoke<string>("app_version")
      .then((v) => setAppVersion(v))
      .catch(() => {});
  }, [checkUpdates]);

  const openUpdates = useCallback(() => {
    setHelpOpen(false);
    setNewModelOpen(false);
    setUpdateOpen(true);
    setInstallMessage("");
    void checkUpdates(false);
  }, [checkUpdates]);

  const downloadAsset = useCallback(
    async (asset: ReleaseAsset) => {
      setDownloadingUrl(asset.url);
      setUpdateError("");
      setInstallMessage("");
      try {
        const result = await invoke<DownloadResult>("download_update", {
          url: asset.url,
          fileName: asset.name,
        });
        setDownloaded(result);
        notify(t("Скачано: {path}", { path: result.path }));
      } catch (error) {
        setUpdateError(String(error));
        notify(t("Ошибка скачивания: {error}", { error: String(error) }));
      } finally {
        setDownloadingUrl(null);
      }
    },
    [notify, t],
  );

  const launchInstaller = useCallback(async () => {
    if (!downloaded) return;
    setUpdateError("");
    try {
      await invoke<string>("launch_update_installer", {
        path: downloaded.path,
      });
      const message = t(
        "Установщик запущен (UAC). Завершите установку и перезапустите Rea Studio.",
      );
      setInstallMessage(message);
      notify(t("Установщик запущен"));
    } catch (error) {
      setUpdateError(String(error));
    }
  }, [downloaded, notify, t]);

  const installUpdateNow = useCallback(
    async (asset: ReleaseAsset) => {
      if (downloadingUrl !== null) return;
      setDownloadingUrl(asset.url);
      setUpdateError("");
      setInstallMessage("");
      try {
        const result = await invoke<InstallNowResult>("install_update_now", {
          url: asset.url,
          fileName: asset.name,
        });
        const message = result.autoRestart
          ? t(
              "Пассивная установка запущена (UAC подтверждён). Rea Studio сейчас закроется и перезапустится автоматически.",
            )
          : t(
              "MSI-установка запущена в пассивном режиме. После завершения откройте Rea Studio заново.",
            );
        setDownloaded({
          ok: result.ok,
          path: result.path,
          bytes: result.bytes,
          message,
        });
        setInstallMessage(message);
        setInstallingNow(true);
        notify(message);
        if (result.requiresExit) {
          window.setTimeout(() => {
            void invoke("quit_app").catch(() => {});
          }, 1800);
        }
      } catch (error) {
        setUpdateError(String(error));
        notify(t("Ошибка установки: {error}", { error: String(error) }));
      } finally {
        setDownloadingUrl(null);
      }
    },
    [downloadingUrl, notify, t],
  );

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
        setSpace(null);
        setSpacePath("");
        setSelectedState(null);
        setHighlightCycle(false);
        setSimulation(null);
        setOde(null);
        setEnsemble(null);
        setEnsembleFocus(0);
        setPhaseX(0);
        setPhaseY(parsed.species.length > 1 ? 1 : 0);
        setSimError("");
        setInitIndex(0);
        setSpaceError("");
        setCertDoc(null);
        setSelectedCert(null);
        setAxiomResult(null);
        setCertCheckInput("");
        setCertCheckResult(null);
        setCertCheckStrict(false);
        setExportPath("");
        setProofTab("result");
        setPanel("graph");
      } catch (error) {
        notify(t("Ошибка открытия: {error}", { error: String(error) }));
      } finally {
        setLoadingModel(false);
      }
    },
    [notify, t],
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
        if (!cancelled) {
          notify(t("Backend недоступен: {error}", { error: String(error) }));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [notify, t]);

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
      notify(t("Не удалось сохранить: {error}", { error: String(error) }));
      return false;
    }
  }, [content, notify, selectedPath, t]);

  const createNewModel = useCallback(async () => {
    const name = newModelName.trim();
    if (!name) {
      setNewModelError(t("Укажите имя модели"));
      return;
    }
    setNewModelBusy(true);
    setNewModelError("");
    try {
      // Never lose unsaved edits of the current model when opening a new one.
      if (dirty && !(await saveCurrent())) {
        setNewModelError(t("Не удалось сохранить текущую модель — создание отменено."));
        return;
      }
      const path = await invoke<string>("create_model", {
        name,
        template: newModelTemplate,
      });
      const info = await invoke<WorkspaceInfo>("workspace_info");
      setWorkspace(info);
      setNewModelOpen(false);
      await openModel(path);
      notify(t("Создана модель {path}", { path }));
    } catch (error) {
      setNewModelError(String(error));
    } finally {
      setNewModelBusy(false);
    }
  }, [dirty, newModelName, newModelTemplate, notify, openModel, saveCurrent, t]);

  const refreshWorkspace = useCallback(
    async (silent = false): Promise<WorkspaceInfo | null> => {
      try {
        const info = await invoke<WorkspaceInfo>("workspace_info");
        setWorkspace(info);
        if (!silent) {
          notify(t("Список моделей обновлён: {count}", { count: info.models.length }));
        }
        return info;
      } catch (error) {
        notify(t("Не удалось обновить список: {error}", { error: String(error) }));
        return null;
      }
    },
    [notify, t],
  );

  const requestOpenModel = useCallback(
    (path: string) => {
      setFileMenu(null);
      if (loadingModel || path === selectedPath) return;
      if (dirty) {
        setPendingOpenPath(path);
        return;
      }
      void openModel(path);
    },
    [dirty, loadingModel, openModel, selectedPath],
  );

  const openFileMenu = useCallback(
    (
      event: ReactMouseEvent,
      target: { path: string; name: string; group: string },
    ) => {
      event.preventDefault();
      event.stopPropagation();
      const menuWidth = 232;
      const menuHeight = target.group === "solutions" ? 226 : 140;
      const x = Math.max(8, Math.min(event.clientX, window.innerWidth - menuWidth - 8));
      const y = Math.max(8, Math.min(event.clientY, window.innerHeight - menuHeight - 8));
      setFileMenu({ ...target, x, y });
    },
    [],
  );

  const duplicateModelAction = useCallback(
    async (path: string) => {
      setFileMenu(null);
      try {
        const created = await invoke<string>("duplicate_model", { path });
        await refreshWorkspace(true);
        notify(t("Создана копия: {path}", { path: created }));
      } catch (error) {
        notify(t("Не удалось создать копию: {error}", { error: String(error) }));
      }
    },
    [notify, refreshWorkspace, t],
  );

  const beginRename = useCallback(
    (target: { path: string; name: string; group: string }) => {
      setFileMenu(null);
      setRenameTarget(target);
      setRenameValue(target.name);
      setRenameError("");
    },
    [],
  );

  const submitRename = useCallback(async () => {
    if (!renameTarget || renameBusy) return;
    const newName = renameValue.trim();
    if (!newName) {
      setRenameError(t("Укажите имя модели"));
      return;
    }
    if (newName === renameTarget.name) {
      setRenameTarget(null);
      return;
    }
    setRenameBusy(true);
    setRenameError("");
    try {
      if (selectedPath === renameTarget.path && dirty) {
        if (!(await saveCurrent())) {
          setRenameError(t("Не удалось сохранить текущую модель — переименование отменено."));
          return;
        }
      }
      const newPath = await invoke<string>("rename_model", {
        path: renameTarget.path,
        newName,
      });
      await refreshWorkspace(true);
      if (selectedPath === renameTarget.path) setSelectedPath(newPath);
      notify(t("Файл переименован: {path}", { path: newPath }));
      setRenameTarget(null);
    } catch (error) {
      setRenameError(String(error));
    } finally {
      setRenameBusy(false);
    }
  }, [
    dirty,
    notify,
    refreshWorkspace,
    renameBusy,
    renameTarget,
    renameValue,
    saveCurrent,
    selectedPath,
    t,
  ]);

  const beginDelete = useCallback(
    (target: { path: string; name: string; group: string }) => {
      setFileMenu(null);
      setDeleteTarget(target);
    },
    [],
  );

  const confirmDelete = useCallback(async () => {
    if (!deleteTarget || deleteBusy) return;
    const targetPath = deleteTarget.path;
    setDeleteBusy(true);
    try {
      await invoke("delete_model", { path: targetPath });
      const info = await refreshWorkspace(true);
      setDeleteTarget(null);
      if (selectedPath === targetPath) {
        setDirty(false);
        const remaining = info?.models ?? [];
        const next =
          remaining.find((m) => m.path === "examples/switch.rea") ?? remaining[0];
        if (next) {
          await openModel(next.path);
        } else {
          setSelectedPath("");
          setContent("");
          setAnalysis(null);
          setVerify(null);
          setCertify(null);
          setSimulation(null);
          setOde(null);
          setEnsemble(null);
          setSpace(null);
        }
      }
      notify(t("Файл удалён: {path}", { path: targetPath }));
    } catch (error) {
      notify(t("Не удалось удалить: {error}", { error: String(error) }));
    } finally {
      setDeleteBusy(false);
    }
  }, [deleteBusy, deleteTarget, notify, openModel, refreshWorkspace, selectedPath, t]);

  const continuePendingOpen = useCallback(
    async (save: boolean) => {
      const path = pendingOpenPath;
      if (!path) return;
      if (save && !(await saveCurrent())) return;
      setPendingOpenPath(null);
      await openModel(path);
    },
    [openModel, pendingOpenPath, saveCurrent],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        // Monaco has its own Ctrl/Cmd+S command; avoid saving twice there.
        if (!target?.closest(".monaco-editor")) void handleSaveRef.current();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "p") {
        event.preventDefault();
        modelSearchRef.current?.focus();
        modelSearchRef.current?.select();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "n") {
        event.preventDefault();
        setHelpOpen(false);
        setUpdateOpen(false);
        setNewModelName("NewModel");
        setNewModelTemplate("switch");
        setNewModelError("");
        setNewModelOpen(true);
      } else if (event.key === "F1") {
        event.preventDefault();
        toggleHelp();
      } else if (event.key === "Escape") {
        setHelpOpen(false);
        setUpdateOpen(false);
        setNewModelOpen(false);
        setFileMenu(null);
        setPendingOpenPath(null);
        setRenameTarget(null);
        setDeleteTarget(null);
      } else if (event.key === "?" && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        toggleHelp();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleHelp]);

  useEffect(() => {
    const monaco = monacoRef.current;
    const model = editorRef.current?.getModel();
    if (!monaco || !model) return;
    const lineCount = model.getLineCount();
    const markers = (analysis?.diagnostics ?? []).map((d) => {
      const line = Math.min(Math.max(1, d.line), lineCount);
      const endColumn = Math.max(1, model.getLineMaxColumn(line));
      return {
        severity:
          d.severity === "error"
            ? monaco.MarkerSeverity.Error
            : d.severity === "warning"
              ? monaco.MarkerSeverity.Warning
              : monaco.MarkerSeverity.Info,
        startLineNumber: line,
        startColumn: 1,
        endLineNumber: line,
        endColumn,
        message: d.message,
        source: "rea-engine",
      };
    });
    monaco.editor.setModelMarkers(model, "rea-engine", markers);
  }, [analysis, selectedPath]);

  const handleSave = useCallback(async () => {
    if (await saveCurrent()) notify(t("Сохранено"));
  }, [notify, saveCurrent, t]);
  handleSaveRef.current = handleSave;

  const runStateSpace = useCallback(
    async (capValue = spaceCap, initValue = initIndex) => {
      if (!selectedPath) return;
      setSpaceBusy(true);
      setSpaceError("");
      try {
        const result = await invoke<StateSpaceResult>("explore_state_space", {
          source: content,
          cap: capValue,
          initIndex: initValue,
        });
        setSpace(result);
        setSpacePath(selectedPath);
        setSelectedState(result.initial);
        setHighlightCycle(false);
        setInitIndex(result.initIndex);
      } catch (error) {
        setSpaceError(String(error));
        setSpace(null);
      } finally {
        setSpaceBusy(false);
      }
    },
    [content, initIndex, selectedPath, spaceCap],
  );

  const runSimulation = useCallback(async () => {
    if (!selectedPath) return;
    setSimBusy(true);
    setSimError("");
    const steps = Math.min(5000, Math.max(1, Math.trunc(simSteps) || 1));
    const seed = Math.min(2147483647, Math.max(0, Math.trunc(simSeed) || 0));
    const runs = Math.min(200, Math.max(1, Math.trunc(simRuns) || 1));
    try {
      const result = await invoke<SimulationResult>("simulate_trace", {
        source: content,
        steps,
        seed,
      });
      setSimulation(result);
      const [odeOutcome, ensembleOutcome] = await Promise.allSettled([
        invoke<OdeResult>("simulate_ode", {
          source: content,
          totalTime: Math.max(2, result.totalTime * 1.15),
          points: 160,
        }),
        invoke<EnsembleResult>("simulate_ensemble", {
          source: content,
          steps: Math.min(steps, 1000),
          runs,
          seed,
        }),
      ]);
      setOde(odeOutcome.status === "fulfilled" ? odeOutcome.value : null);
      if (ensembleOutcome.status === "fulfilled") {
        setEnsemble(ensembleOutcome.value);
        setEnsembleFocus((prev) =>
          Math.min(prev, Math.max(0, ensembleOutcome.value.species.length - 1)),
        );
      } else {
        setEnsemble(null);
      }
    } catch (error) {
      setSimError(String(error));
      setSimulation(null);
      setOde(null);
      setEnsemble(null);
    } finally {
      setSimBusy(false);
    }
  }, [content, selectedPath, simRuns, simSeed, simSteps]);

  const handleVerify = useCallback(async () => {
    if (!selectedPath) return;
    if (dirty && !(await saveCurrent())) return;
    setBusy("verify");
    setPanel("proof");
    setProofTab("result");
    setVerify(null);
    try {
      const result = await invoke<VerifyResult>("verify_model", { path: selectedPath });
      setVerify(result);
      notify(result.ok ? t("Lean принял доказательства") : t("Проверка Lean не прошла"));
    } catch (error) {
      notify(t("Ошибка verify: {error}", { error: String(error) }));
    } finally {
      setBusy(null);
    }
  }, [dirty, notify, saveCurrent, selectedPath, t]);

  const handleCertify = useCallback(async () => {
    if (!selectedPath) return;
    if (dirty && !(await saveCurrent())) return;
    setBusy("certify");
    setPanel("proof");
    setProofTab("certs");
    setCertify(null);
    setCertCheckResult(null);
    setExportPath("");
    try {
      const result = await invoke<CheckCertResult>("certify_model", { path: selectedPath });
      setCertify(result);
      if (result.certificateJson) {
        setCertCheckInput(result.certificateJson);
        try {
          const parsed = JSON.parse(result.certificateJson) as CertDocument;
          setCertDoc(parsed);
          const entries: CertEntry[] = [];
          for (const mod of parsed.modules ?? []) {
            for (const claim of mod.claims ?? []) {
              entries.push({ module: mod.name, claim });
            }
          }
          setSelectedCert(entries[0] ?? null);
        } catch {
          setCertDoc(null);
          setSelectedCert(null);
        }
      } else {
        setCertDoc(null);
        setSelectedCert(null);
      }
      notify(
        result.ok ? t("rea-cert/1 проверен независимо") : t("Независимая проверка не прошла"),
      );
    } catch (error) {
      notify(t("Ошибка certify: {error}", { error: String(error) }));
    } finally {
      setBusy(null);
    }
  }, [dirty, notify, saveCurrent, selectedPath, t]);

  const runAxiomAudit = useCallback(async () => {
    setAxiomBusy(true);
    setProofTab("tcb");
    try {
      const result = await invoke<AxiomAuditResult>("axiom_audit");
      setAxiomResult(result);
      notify(
        result.ok
          ? t("Аудит аксиом: sorryAx не найден")
          : t("Аудит аксиом не прошёл"),
      );
    } catch (error) {
      setAxiomResult({
        ok: false,
        exitCode: null,
        output: String(error),
        elapsedMs: 0,
      });
    } finally {
      setAxiomBusy(false);
    }
  }, [notify, t]);

  const runCertCheck = useCallback(async () => {
    if (!certCheckInput.trim()) return;
    setCertCheckBusy(true);
    setCertCheckResult(null);
    try {
      const result = await invoke<CheckCertResult>("check_certificate_json", {
        certificateJson: certCheckInput,
        cap: 20000,
        strict: certCheckStrict,
      });
      setCertCheckResult(result);
      notify(
        result.ok
          ? t("Независимый чекер подтвердил сертификат")
          : t("Независимый чекер отклонил сертификат"),
      );
    } catch (error) {
      setCertCheckResult({
        ok: false,
        exitCode: null,
        output: String(error),
        elapsedMs: 0,
        certificateJson: null,
      });
      notify(t("Независимый чекер отклонил сертификат"));
    } finally {
      setCertCheckBusy(false);
    }
  }, [certCheckInput, certCheckStrict, notify, t]);

  const exportArtifact = useCallback(
    async (fileName: string, content: string) => {
      try {
        const path = await invoke<string>("export_artifact", {
          fileName,
          content,
          destDir: null,
        });
        setExportPath(path);
        notify(t("Сохранено: {path}", { path }));
      } catch (error) {
        notify(t("Не удалось экспортировать: {error}", { error: String(error) }));
      }
    },
    [notify, t],
  );

  const goToLine = useCallback((line: number) => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!editor || !model) return;
    const target = Math.min(Math.max(1, line), model.getLineCount());
    editor.revealLineInCenter(target);
    editor.setPosition({ lineNumber: target, column: 1 });
    editor.focus();
  }, []);

  const insertTemplate = useCallback(
    (entry: ReferenceEntry) => {
      const editor = editorRef.current;
      const monaco = monacoRef.current;
      const model = editor?.getModel();
      if (!editor || !monaco || !model) {
        notify(t("Откройте модель, чтобы вставить шаблон"));
        return;
      }
      const text = entry.insertText ?? entry.example;
      if (!text) {
        notify(t("У этого справочного пункта нет шаблона"));
        return;
      }
      const lastLine = model.getLineCount();
      const lastColumn = model.getLineMaxColumn(lastLine);
      const prefix = model.getValue().length > 0 && !model.getValue().endsWith("\n") ? "\n" : "";
      editor.executeEdits("rea-help-insert", [
        {
          range: new monaco.Range(lastLine, lastColumn, lastLine, lastColumn),
          text: `${prefix}${text}\n`,
          forceMoveMarkers: true,
        },
      ]);
      editor.revealLineInCenter(model.getLineCount());
      editor.focus();
      notify(t("Шаблон «{title}» добавлен в конец файла", { title: entry.title }));
    },
    [notify, t],
  );

  const onMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      void handleSaveRef.current();
    });
  };

  const filteredHelp = useMemo(
    () => searchReference(helpQuery, helpCategory, lang),
    [helpCategory, helpQuery, lang],
  );
  const helpCategoryLabels = useMemo(() => categoryLabels(lang), [lang]);

  const modelGroups = useMemo(() => {
    const groups = new Map<string, { models: ModelFile[]; total: number }>();
    const query = modelQuery.trim().toLowerCase();
    for (const model of workspace?.models ?? []) {
      const entry = groups.get(model.group) ?? { models: [], total: 0 };
      entry.total += 1;
      if (
        !query ||
        model.name.toLowerCase().includes(query) ||
        model.path.toLowerCase().includes(query) ||
        model.group.toLowerCase().includes(query)
      ) {
        entry.models.push(model);
      }
      groups.set(model.group, entry);
    }
    return [...groups.entries()].map(([group, entry]) => ({
      group,
      models: entry.models,
      total: entry.total,
      collapsed: collapsedGroups.has(group),
    }));
  }, [collapsedGroups, modelQuery, workspace]);

  const toggleGroup = useCallback((group: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });
  }, []);

  const rates = useMemo(() => {
    const rows = (analysis?.reactions ?? []).map((rxn) => ({
      name: rxn.name,
      rate: rxn.rate ? Number(rxn.rate) : 1,
    }));
    const max = Math.max(1, ...rows.map((r) => r.rate));
    return rows.map((r) => ({ ...r, pct: Math.max(6, (r.rate / max) * 100) }));
  }, [analysis]);

  const timeSpecies = simulation?.species ?? analysis?.species ?? [];
  const safePhaseX = Math.min(phaseX, Math.max(0, timeSpecies.length - 1));
  const safePhaseY = Math.min(phaseY, Math.max(0, timeSpecies.length - 1));
  const safeEnsembleFocus = ensemble
    ? Math.min(ensembleFocus, Math.max(0, ensemble.species.length - 1))
    : 0;
  const ensembleMaxFinal = Math.max(
    1,
    ...(ensemble?.summaries ?? []).map((s) => s.finalMax),
  );
  const hasTimeChart =
    timeView === "ensemble"
      ? ensemble !== null
      : timeView === "phase"
        ? simulation !== null && timeSpecies.length >= 2
        : simulation !== null;
  const handlePhaseChange = (axis: "x" | "y", value: number) => {
    const otherIndex = timeSpecies.findIndex((_, idx) => idx !== value);
    if (axis === "x") {
      setPhaseX(value);
      if (value === safePhaseY) setPhaseY(otherIndex >= 0 ? otherIndex : 0);
    } else {
      setPhaseY(value);
      if (value === safePhaseX) setPhaseX(otherIndex >= 0 ? otherIndex : 0);
    }
  };
  const pathSegments = selectedPath.split("/");
  const selectedFileName = pathSegments.length > 0 ? pathSegments[pathSegments.length - 1] : "";
  const selectedGroupPath = pathSegments.slice(0, -1).join("/");
  const speciesCount = analysis?.species.length ?? 0;
  const reactionCount = analysis?.reactions.length ?? 0;
  const claimCount = analysis?.claims.length ?? 0;
  const diagnostics = analysis?.diagnostics ?? [];
  const hasErrors = diagnostics.some((d) => d.severity === "error");
  const selectedNode =
    space && selectedState !== null
      ? space.states.find((s) => s.id === selectedState) ?? null
      : null;
  const pathWitness = useMemo(() => {
    const empty = { nodes: [] as number[], edges: [] as number[] };
    if (!space || selectedState === null) return empty;
    if (selectedState === space.initial) return { nodes: [space.initial], edges: [] };
    const adj = new Map<number, { to: number; ei: number }[]>();
    space.edges.forEach((edge, ei) => {
      const list = adj.get(edge.source) ?? [];
      list.push({ to: edge.target, ei });
      adj.set(edge.source, list);
    });
    const parent = new Map<number, { prev: number; ei: number }>();
    const queue = [space.initial];
    const seen = new Set<number>([space.initial]);
    for (let head = 0; head < queue.length; head++) {
      const u = queue[head];
      if (u === selectedState) break;
      for (const { to, ei } of adj.get(u) ?? []) {
        if (!seen.has(to)) {
          seen.add(to);
          parent.set(to, { prev: u, ei });
          queue.push(to);
        }
      }
    }
    if (!parent.has(selectedState)) return empty;
    const nodes: number[] = [selectedState];
    const edges: number[] = [];
    let cur = selectedState;
    while (cur !== space.initial) {
      const p = parent.get(cur);
      if (!p) break;
      edges.push(p.ei);
      cur = p.prev;
      nodes.push(cur);
    }
    nodes.reverse();
    edges.reverse();
    return { nodes, edges };
  }, [space, selectedState]);
  const highlightNodes =
    highlightCycle && space?.cycle ? space.cycle.nodes : pathWitness.nodes;
  const highlightEdges =
    highlightCycle && space?.cycle ? space.cycle.edges : pathWitness.edges;
  const certEntries = useMemo<CertEntry[]>(() => {
    const out: CertEntry[] = [];
    for (const mod of certDoc?.modules ?? []) {
      for (const claim of mod.claims ?? []) {
        out.push({ module: mod.name, claim });
      }
    }
    return out;
  }, [certDoc]);
  const claimStatus: "stale" | "verified" | "failed" | "pending" = dirty
    ? "stale"
    : verify
      ? verify.ok
        ? "verified"
        : "failed"
      : "pending";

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
              {selectedGroupPath && (
                <>
                  <span className="crumb-group">{selectedGroupPath}</span>
                  <span className="crumb-sep">/</span>
                </>
              )}
              <span className="model-path">{selectedFileName}</span>
              {dirty && <span className="dirty-dot" title={t("Есть несохранённые изменения")} />}
            </>
          ) : (
            <span className="muted">{t("Открытие рабочего пространства…")}</span>
          )}
        </div>

        <div className="topbar-actions">
          <span
            className={`pill ${workspace?.leanAvailable ? "pill-ok" : "pill-warn"}`}
            title={workspace?.leanVersion ?? t("Lean toolchain не найден")}
          >
            <Circle size={8} fill="currentColor" strokeWidth={0} />
            {workspace?.leanAvailable ? t("Lean готов") : t("Lean недоступен")}
          </span>
          <button
            className="btn"
            onClick={() => void handleSave()}
            disabled={!selectedPath || !dirty || busy !== null}
            title={t("Сохранить (Ctrl/Cmd+S)")}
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
            title={t("Экспорт rea-cert/1 + независимый check-cert")}
          >
            {busy === "certify" ? <Loader2 size={14} className="spin" /> : <BadgeCheck size={14} />}
            Certify
          </button>
          <button
            className={`btn update-btn ${updateInfo?.updateAvailable ? "has-update" : ""}`}
            onClick={openUpdates}
            title={
              updateInfo?.updateAvailable
                ? t("Доступно обновление v{version}", { version: updateInfo.latestVersion })
                : t("Проверить обновления на GitHub")
            }
          >
            {updateBusy ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
            {updateInfo?.updateAvailable ? `Update v${updateInfo.latestVersion}` : "Updates"}
            {updateInfo?.updateAvailable && <span className="update-dot" />}
          </button>
          <button
            className={`btn help-btn ${helpOpen ? "active" : ""}`}
            onClick={toggleHelp}
            title={t("Rea Reference & Help (F1 или ?)")}
          >
            <HelpCircle size={14} /> Help
          </button>
          <button
            type="button"
            className="btn lang-btn"
            onClick={toggleLang}
            title={t("Сменить язык")}
            aria-label={t("Сменить язык")}
          >
            <Languages size={14} />
            <span>{lang === "ru" ? "RU" : "EN"}</span>
          </button>
        </div>
      </header>

      <div
        className="workspace"
        style={{
          // Caps keep the editor/visualization usable on narrow windows even
          // if the persisted sidebar/inspector widths are large.
          gridTemplateColumns: `clamp(180px, ${sidebarWidth}px, 24vw) 5px minmax(0, 1fr) 5px clamp(240px, ${inspectorWidth}px, 28vw)`,
        }}
      >
        <aside className="sidebar">
          <div className="sidebar-title">
            <span>{t("Workspace")}</span>
            <div className="sidebar-title-actions">
              <span className="count-badge">{workspace?.models.length ?? 0}</span>
              <button
                className="icon-mini"
                onClick={() => {
                  setHelpOpen(false);
                  setUpdateOpen(false);
                  setNewModelName("NewModel");
                  setNewModelTemplate("switch");
                  setNewModelError("");
                  setNewModelOpen(true);
                }}
                title={t("Новая модель из шаблона (Ctrl/Cmd+N)")}
              >
                <Plus size={13} />
              </button>
              <button
                className="icon-mini"
                onClick={() => void refreshWorkspace()}
                title={t("Обновить список моделей")}
              >
                <RefreshCw size={12} />
              </button>
            </div>
          </div>
          <div className="workspace-root" title={workspace?.root ?? ""}>
            <Boxes size={13} />
            <span>{workspace?.root ? workspace.root.split(/[\\/]/).slice(-2).join("/") : "rea-lab"}</span>
          </div>
          <div className="sidebar-search">
            <Search size={13} />
            <input
              ref={modelSearchRef}
              value={modelQuery}
              onChange={(e) => setModelQuery(e.target.value)}
              placeholder={t("Поиск моделей…")}
              title={t("Поиск по имени, пути и группе · Ctrl/Cmd+P")}
            />
            {modelQuery && (
              <button
                className="help-clear"
                onClick={() => setModelQuery("")}
                title={t("Очистить поиск")}
              >
                <X size={11} />
              </button>
            )}
          </div>

          <div className="sidebar-scroll">
            {modelGroups.length === 0 && (
              <div className="sidebar-empty">
                <Search size={15} />
                <span>{t("Ничего не найдено")}</span>
              </div>
            )}
            {modelGroups.map(({ group, models, total, collapsed }) => (
              <div className={`model-group group-${group}`} key={group}>
                <button
                  className="group-label group-toggle"
                  onClick={() => toggleGroup(group)}
                  title={collapsed ? t("Развернуть группу") : t("Свернуть группу")}
                >
                  {collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                  <span className="group-dot" />
                  <span className="group-name">{group}</span>
                  <span className="group-count">
                    {modelQuery.trim() ? `${models.length}/${total}` : total}
                  </span>
                </button>
                {!collapsed &&
                  (models.length === 0 ? (
                    <div className="group-empty">{t("нет совпадений")}</div>
                  ) : (
                    models.map((model) => (
                      <div
                        key={model.path}
                        className={`model-row ${
                          selectedPath === model.path ? "active" : ""
                        } ${fileMenu?.path === model.path ? "menu-open" : ""}`}
                        onContextMenu={(event) => openFileMenu(event, model)}
                      >
                        <button
                          className={`model-item ${selectedPath === model.path ? "active" : ""}`}
                          onClick={() => requestOpenModel(model.path)}
                          disabled={loadingModel}
                          title={`${model.path}\n${t("{species} видов · {reactions} реакций · {claims} утверждений", { species: model.species, reactions: model.reactions, claims: model.claims })}`}
                        >
                          <FileCode2 size={14} />
                          <span className="model-item-main">
                            <span className="model-item-name">{model.name}</span>
                            <span className="model-meta">
                              {model.species} sp · {model.reactions} rx · {model.claims} cl
                            </span>
                          </span>
                        </button>
                        <button
                          type="button"
                          className="model-more"
                          onClick={(event) => openFileMenu(event, model)}
                          title={t("Действия с файлом")}
                          aria-label={t("Действия с файлом")}
                        >
                          <Ellipsis size={14} />
                        </button>
                      </div>
                    ))
                  ))}
              </div>
            ))}
          </div>

          <div className="sidebar-footer">
            <div className="trust-title">
              <ShieldCheck size={13} /> {t("Trust boundary")}
            </div>
            <p>
              {t(
                "Анализ и симуляция недоверенные. Статус «доказано» ставится только после ядра Lean и независимого",
              )}{" "}
              <code>rea-cert/1</code>.
            </p>
          </div>
        </aside>

        <ResizeHandle
          orientation="vertical"
          onDrag={adjustSidebar}
          onDoubleClick={() => setSidebarWidth(232)}
          title={t("Ширина браузера · двойной клик — сбросить")}
        />

        <main className="center" ref={centerRef}>
          <div className="editor-shell" style={{ flexBasis: `${centerSplit}%` }}>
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
                  registerReaIntelligence(
                    monaco,
                    () => analysisRef.current,
                    () => langRef.current,
                  );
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

          <ResizeHandle
            orientation="horizontal"
            onDrag={(delta) => {
              const height = centerRef.current?.getBoundingClientRect().height ?? 600;
              adjustCenterSplit((delta / Math.max(1, height)) * 100);
            }}
            onDoubleClick={() => setCenterSplit(54)}
            title={t("Высота редактора / панели визуализации · двойной клик — сбросить")}
          />

          <section className="bottom-panel">
            <div className="panel-tabs">
              {(Object.keys(PANEL_META) as Panel[]).map((key) => {
                const meta = PANEL_META[key];
                const Icon = meta.icon;
                return (
                  <button
                    key={key}
                    className={`panel-tab ${panel === key ? "active" : ""}`}
                    onClick={() => {
                      setPanel(key);
                      if (
                        key === "state" &&
                        selectedPath &&
                        !spaceBusy &&
                        (space === null || spacePath !== selectedPath)
                      ) {
                        void runStateSpace();
                      }
                    }}
                  >
                    <Icon size={14} /> {t(meta.label)}
                  </button>
                );
              })}
              <div className="panel-spacer" />
              <span className="panel-hint">
                {speciesCount} species · {reactionCount} reactions · {claimCount} claims
              </span>
              <button
                className="btn tiny panel-max-btn"
                onClick={() => setCenterSplit(centerSplit <= 32 ? 52 : 25)}
                title={
                  centerSplit <= 32
                    ? t("Вернуть редактору место")
                    : t("Развернуть панель визуализации")
                }
              >
                {centerSplit <= 32 ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
              </button>
            </div>

            <div className="panel-body">
              {panel === "graph" && <ModelGraph analysis={analysis} />}

              {panel === "state" && (
                <div className="state-panel">
                  <div className="state-toolbar">
                    <div className="state-toolbar-left">
                      <button
                        className="btn primary"
                        onClick={() => void runStateSpace()}
                        disabled={!selectedPath || spaceBusy}
                      >
                        {spaceBusy ? <Loader2 size={14} className="spin" /> : <GitBranch size={14} />}
                        {space ? t("Перестроить граф") : t("Построить State Space")}
                      </button>
                      <label className="state-control">
                        cap
                        <input
                          type="number"
                          min={1}
                          max={20000}
                          value={spaceCap}
                          onChange={(e) =>
                            setSpaceCap(
                              Math.min(
                                20000,
                                Math.max(1, Math.trunc(Number(e.target.value)) || 1),
                              ),
                            )
                          }
                        />
                      </label>
                      {(analysis?.inits.length ?? 0) > 1 && (
                        <label className="state-control scenario-control">
                          {t("сценарий")}
                          <select
                            value={initIndex}
                            onChange={(e) => {
                              const idx = Number(e.target.value);
                              setInitIndex(idx);
                              void runStateSpace(spaceCap, idx);
                            }}
                          >
                            {(analysis?.inits ?? []).map((init, i) => (
                              <option key={`${init.line}-${i}`} value={i}>
                                #{i + 1} · {init.raw}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>
                    {space && (
                      <div className="state-chips">
                        <span className="stat-chip">{space.states.length} states</span>
                        <span className="stat-chip">{space.edges.length} edges</span>
                        <span className={`stat-chip ${space.deadlocks.length ? "warn" : ""}`}>
                          {space.deadlocks.length} deadlocks
                        </span>
                        <span className={`stat-chip ${space.hasCycle ? "cycle" : ""}`}>
                          {space.hasCycle ? "cycle" : "acyclic"}
                        </span>
                        {space.truncated && (
                          <span className="stat-chip danger">
                            <AlertTriangle size={11} /> cap reached
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {spaceError && (
                    <div className="state-error">
                      <AlertTriangle size={14} /> {spaceError}
                    </div>
                  )}

                  <div className="state-main">
                    {space ? (
                      <>
                        <StateGraph
                          space={space}
                          selected={selectedState}
                          onSelect={(id) => {
                            setSelectedState(id);
                            setHighlightCycle(false);
                          }}
                          highlightNodes={highlightNodes}
                          highlightEdges={highlightEdges}
                        />
                        <ResizeHandle
                          orientation="vertical"
                          onDrag={(delta) => adjustStateSide(-delta)}
                          onDoubleClick={() => setStateSideWidth(230)}
                          title={t("Ширина панели состояния · двойной клик — сбросить")}
                        />
                        <aside
                          className="state-side"
                          style={{ width: stateSideWidth, flexBasis: stateSideWidth }}
                        >
                          {selectedNode ? (
                            <>
                              <div className="state-side-title">
                                {t("Состояние #{id}", { id: selectedNode.id })}
                                {selectedNode.id === space.initial && (
                                  <span className="state-tag initial">initial</span>
                                )}
                                {selectedNode.deadlock && (
                                  <span className="state-tag deadlock">deadlock</span>
                                )}
                              </div>
                              <div className="state-values">
                                {space.species.map((name, idx) => (
                                  <div className="state-value" key={name}>
                                    <span>{name}</span>
                                    <b>{selectedNode.state[idx] ?? 0}</b>
                                  </div>
                                ))}
                              </div>
                              <div className="section-kicker">{t("Включённые реакции")}</div>
                              {selectedNode.enabled.length === 0 ? (
                                <div className="empty-note">{t("Тупик: реакций нет.")}</div>
                              ) : (
                                <div className="enabled-chips">
                                  {selectedNode.enabled.map((ri) => (
                                    <span className="enabled-chip" key={ri}>
                                      {space.reactionNames[ri] ?? `r${ri + 1}`}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </>
                          ) : (
                            <div className="empty-note">
                              {t(
                                "Кликните по состоянию в графе, чтобы увидеть концентрации и включённые реакции.",
                              )}
                            </div>
                          )}

                          {pathWitness.edges.length > 0 && (
                            <div className="witness-section">
                              <div className="section-kicker">
                                <GitBranch size={12} /> {t("Путь от initial")}
                                <span className="kicker-count">
                                  {t("{n} шагов", { n: pathWitness.edges.length })}
                                </span>
                              </div>
                              <div className="witness-path">
                                {pathWitness.nodes.map((nid, idx) => (
                                  <span className="path-step" key={`${nid}-${idx}`}>
                                    <button
                                      className="path-node-chip"
                                      onClick={() => {
                                        setSelectedState(nid);
                                        setHighlightCycle(false);
                                      }}
                                    >
                                      #{nid}
                                    </button>
                                    {idx < pathWitness.edges.length && (
                                      <span className="path-arrow">
                                        {space.edges[pathWitness.edges[idx]].reactionName} →
                                      </span>
                                    )}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}

                          {space.cycle && (
                            <div className="witness-section">
                              <div className="section-kicker">
                                <RefreshCw size={12} /> {t("Цикл")}
                                <span className="kicker-count">
                                  {t("{n} состояний", { n: space.cycle.nodes.length })}
                                </span>
                                <button
                                  className={`witness-toggle ${highlightCycle ? "active" : ""}`}
                                  onClick={() => setHighlightCycle((v) => !v)}
                                >
                                  {highlightCycle ? t("Скрыть") : t("Показать")}
                                </button>
                              </div>
                              <div className="witness-path">
                                {space.cycle.nodes.map((nid, idx) => (
                                  <span className="path-step" key={`cycle-${nid}-${idx}`}>
                                    <button
                                      className="path-node-chip"
                                      onClick={() => {
                                        setSelectedState(nid);
                                        setHighlightCycle(true);
                                      }}
                                    >
                                      #{nid}
                                    </button>
                                    {idx < space.cycle!.edges.length && (
                                      <span className="path-arrow cycle">
                                        {space.edges[space.cycle!.edges[idx]].reactionName} →
                                      </span>
                                    )}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}

                          {space.deadlocks.length > 0 && (
                            <div className="state-deadlocks">
                              <div className="section-kicker">
                                <AlertTriangle size={12} /> {t("Тупики")}
                              </div>
                              <div className="deadlock-list">
                                {space.deadlocks.slice(0, 12).map((id) => (
                                  <button
                                    key={id}
                                    className="deadlock-chip"
                                    onClick={() => {
                                      setSelectedState(id);
                                      setHighlightCycle(false);
                                    }}
                                  >
                                    #{id} · {space.states[id].state.join(",")}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          <div className="state-legend">
                            <span><i className="dot initial" /> initial</span>
                            <span><i className="dot normal" /> state</span>
                            <span><i className="dot dead" /> deadlock</span>
                          </div>
                          {space.truncated && (
                            <div className="state-truncated">
                              {t(
                                "Достигнут cap={cap}: показана часть достижимого пространства. Увеличьте cap и перестройте граф.",
                                { cap: spaceCap },
                              )}
                            </div>
                          )}
                        </aside>
                      </>
                    ) : (
                      <div className="state-empty">
                        {spaceBusy ? (
                          <>
                            <Loader2 size={18} className="spin" />
                            <p>{t("Строим достижимые состояния…")}</p>
                          </>
                        ) : (
                          <>
                            <GitBranch size={18} />
                            <p>
                              {t(
                                "Нажмите «Построить State Space», чтобы выполнить BFS в Rust-движке: вершины — состояния, рёбра — реакции, тупики и циклы подсвечиваются.",
                              )}
                            </p>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {panel === "proof" && (
                <div className="proof-panel">
                  <div className="proof-claims">
                    <div className="section-kicker">
                      <ShieldCheck size={13} /> {t("Утверждения модели")}
                    </div>
                    {(analysis?.claims ?? []).length === 0 && (
                      <div className="empty-note">{t("В модели нет `check`-утверждений.")}</div>
                    )}
                    {(analysis?.claims ?? []).map((claim) => (
                      <div className="claim-row" key={`${claim.kind}-${claim.name}`}>
                        <span className="kind-badge">{claim.kind}</span>
                        <span className="claim-name">{claim.name}</span>
                        <span className="claim-line">:{claim.line}</span>
                        <button
                          className="help-mini"
                          title={t("Справка: check {kind}", { kind: claim.kind })}
                          onClick={() => openHelp(claim.kind, "claim")}
                        >
                          <HelpCircle size={12} />
                        </button>
                        <span
                          className={`claim-status ${claimStatus}`}
                          title={
                            claimStatus === "verified"
                              ? t("Проверено ядром Lean")
                              : claimStatus === "failed"
                                ? t("Lean отклонил доказательство")
                                : claimStatus === "stale"
                                  ? t("Модель изменена — перепроверьте")
                                  : t("Ещё не проверялось")
                          }
                        >
                          {claimStatus === "verified" ? (
                            <CheckCircle2 size={13} />
                          ) : claimStatus === "failed" ? (
                            <XCircle size={13} />
                          ) : claimStatus === "stale" ? (
                            <AlertTriangle size={13} />
                          ) : (
                            <Circle size={9} fill="currentColor" strokeWidth={0} />
                          )}
                        </span>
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

                    <div className="proof-tabs">
                      <button
                        className={`proof-tab ${proofTab === "result" ? "active" : ""}`}
                        onClick={() => setProofTab("result")}
                      >
                        <Terminal size={13} /> {t("Результат")}
                      </button>
                      <button
                        className={`proof-tab ${proofTab === "certs" ? "active" : ""}`}
                        onClick={() => setProofTab("certs")}
                      >
                        <BadgeCheck size={13} /> {t("Сертификаты")}
                        {certDoc && <span className="count-badge">{certEntries.length}</span>}
                      </button>
                      <button
                        className={`proof-tab ${proofTab === "checker" ? "active" : ""}`}
                        onClick={() => setProofTab("checker")}
                      >
                        <FileCheck2 size={13} /> {t("Проверка JSON")}
                      </button>
                      <button
                        className={`proof-tab ${proofTab === "tcb" ? "active" : ""}`}
                        onClick={() => setProofTab("tcb")}
                      >
                        <ShieldCheck size={13} /> {t("TCB / Доверие")}
                      </button>
                    </div>

                    {proofTab === "result" && (
                      <>
                        {!verify && (
                          <div className="empty-result">
                            <Sparkles size={18} />
                            <p>
                              {t("Запусти")} <b>Lean build</b>
                              {t(", чтобы сгенерировать и проверить доказательства, или")}{" "}
                              <b>Certify</b>
                              {t(", чтобы экспортировать JSON и прогнать независимый чекер.")}
                            </p>
                          </div>
                        )}
                        {verify && (
                          <div className={`result-card ${verify.ok ? "ok" : "fail"}`}>
                            <div className="result-head">
                              {verify.ok ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
                              <b>
                                {verify.ok
                                  ? t("Lean принял доказательства")
                                  : t("Lean отклонил")}
                              </b>
                              <span className="result-time">{verify.elapsedMs} ms</span>
                            </div>
                            {verify.moduleStatuses.length > 0 && (
                              <div className="module-status-list">
                                {verify.moduleStatuses.map((mod) => (
                                  <span
                                    className={`module-status ${mod.ok ? "ok" : "fail"}`}
                                    key={mod.name}
                                  >
                                    {mod.ok ? <CheckCircle2 size={11} /> : <XCircle size={11} />}
                                    {mod.name}
                                  </span>
                                ))}
                              </div>
                            )}
                            <pre>{verify.stdout}{verify.stderr}</pre>
                          </div>
                        )}
                      </>
                    )}

                    {proofTab === "certs" && (
                      <>
                        {certify && (
                          <div className={`result-card ${certify.ok ? "ok" : "fail"}`}>
                            <div className="result-head">
                              {certify.ok ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
                              <b>
                                {certify.ok
                                  ? t("rea-cert/1 проверен независимо")
                                  : t("Ошибка check-cert")}
                              </b>
                              <span className="result-time">{certify.elapsedMs} ms</span>
                            </div>
                            <pre>{certify.output}</pre>
                          </div>
                        )}
                        {!certify && (
                          <div className="empty-result">
                            <BadgeCheck size={18} />
                            <p>
                              {t("Нажми")} <b>Certify</b>
                              {t(": Studio экспортирует")} <code>rea-cert/1</code>
                              {t(", проверит его независимым")} <code>check-cert</code>{" "}
                              {t("и покажет payload и Lean-код каждого сертификата.")}
                            </p>
                          </div>
                        )}
                        {exportPath && (
                          <div className="export-note">
                            <CheckCircle2 size={13} />
                            <span>{t("Сохранено: {path}", { path: exportPath })}</span>
                          </div>
                        )}
                        {certDoc && (
                          <div className="cert-viewer">
                            <div className="cert-list">
                              {certEntries.map((entry, idx) => (
                                <button
                                  key={`${entry.module}-${entry.claim.theorem}-${idx}`}
                                  className={`cert-item ${
                                    selectedCert?.module === entry.module &&
                                    selectedCert?.claim.theorem === entry.claim.theorem
                                      ? "active"
                                      : ""
                                  }`}
                                  onClick={() => setSelectedCert(entry)}
                                >
                                  <span className="kind-badge">{entry.claim.kind}</span>
                                  <span className="cert-item-main">
                                    <b>{entry.claim.name}</b>
                                    <small>{entry.claim.theorem}</small>
                                  </span>
                                </button>
                              ))}
                            </div>
                            {selectedCert && (
                              <div className="cert-detail">
                                <div className="cert-detail-head">
                                  <span className="kind-badge">{selectedCert.claim.kind}</span>
                                  <b>{selectedCert.claim.name}</b>
                                  <code>{selectedCert.claim.theorem}</code>
                                </div>
                                <div className="cert-desc">{selectedCert.claim.description}</div>
                                <div className="cert-detail-actions">
                                  <button
                                    type="button"
                                    className="btn tiny"
                                    onClick={() =>
                                      void exportArtifact(
                                        `${certDoc?.network ?? "rea"}_rea-cert.json`,
                                        JSON.stringify(certDoc, null, 2),
                                      )
                                    }
                                    title={t(
                                      "Экспортированные файлы складываются в папку Downloads/ReaStudio-exports.",
                                    )}
                                  >
                                    <Download size={12} /> {t("Экспорт JSON")}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn tiny"
                                    onClick={() =>
                                      void exportArtifact(
                                        `${selectedCert.module}_${selectedCert.claim.name}.lean`,
                                        selectedCert.claim.lean,
                                      )
                                    }
                                    title={t(
                                      "Экспортированные файлы складываются в папку Downloads/ReaStudio-exports.",
                                    )}
                                  >
                                    <Download size={12} /> {t("Экспорт Lean")}
                                  </button>
                                  <span className="cert-export-hint">
                                    {t(
                                      "Экспортированные файлы складываются в папку Downloads/ReaStudio-exports.",
                                    )}
                                  </span>
                                </div>
                                <div className="section-kicker">Payload</div>
                                <pre>{JSON.stringify(selectedCert.claim.payload, null, 2)}</pre>
                                <div className="section-kicker">Lean</div>
                                <pre>{selectedCert.claim.lean}</pre>
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    )}

                    {proofTab === "checker" && (
                      <div className="cert-checker">
                        <div className="checker-head">
                          <FileCheck2 size={17} />
                          <div>
                            <b>{t("Проверка JSON-сертификата")}</b>
                            <p>
                              {t(
                                "Вставьте JSON сертификата rea-cert/1 или подставьте результат Certify. Проверка идёт отдельной реализацией check-cert, не импортирующей генератор.",
                              )}
                            </p>
                          </div>
                        </div>
                        <label className="checker-strict">
                          <input
                            type="checkbox"
                            checked={certCheckStrict}
                            onChange={(e) => setCertCheckStrict(e.target.checked)}
                          />
                          <span>{t("Строгий режим (запретить kernel-only)")}</span>
                        </label>
                        <textarea
                          className="checker-input"
                          spellCheck={false}
                          value={certCheckInput}
                          onChange={(e) => setCertCheckInput(e.target.value)}
                          placeholder='{"schema": "rea-cert/1", "network": "...", ...}'
                        />
                        <div className="checker-actions">
                          <button
                            type="button"
                            className="btn primary"
                            onClick={() => void runCertCheck()}
                            disabled={certCheckBusy || !certCheckInput.trim()}
                          >
                            {certCheckBusy ? (
                              <Loader2 size={14} className="spin" />
                            ) : (
                              <FileCheck2 size={14} />
                            )}
                            {t("Проверить (check-cert)")}
                          </button>
                          {certDoc && (
                            <button
                              type="button"
                              className="btn"
                              onClick={() => setCertCheckInput(JSON.stringify(certDoc, null, 2))}
                            >
                              <BadgeCheck size={14} /> {t("Подставить сертификат Certify")}
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn"
                            onClick={() => {
                              setCertCheckInput("");
                              setCertCheckResult(null);
                            }}
                            disabled={!certCheckInput && !certCheckResult}
                          >
                            <X size={14} /> {t("Очистить")}
                          </button>
                        </div>
                        {certCheckResult && (
                          <div
                            ref={certCheckResultRef}
                            className={`result-card ${certCheckResult.ok ? "ok" : "fail"}`}
                          >
                            <div className="result-head">
                              {certCheckResult.ok ? (
                                <CheckCircle2 size={16} />
                              ) : (
                                <XCircle size={16} />
                              )}
                              <b>
                                {certCheckResult.ok
                                  ? t("Независимый чекер подтвердил сертификат")
                                  : t("Независимый чекер отклонил сертификат")}
                              </b>
                              <span className="result-time">{certCheckResult.elapsedMs} ms</span>
                            </div>
                            <pre>{certCheckResult.output}</pre>
                          </div>
                        )}
                        <div className="checker-note">
                          {t(
                            "Независимый check-cert не заменяет Lean: символические always вне перебора помечаются kernel-only и запрещаются в строгом режиме.",
                          )}
                        </div>
                      </div>
                    )}

                    {proofTab === "tcb" && (
                      <div className="tcb-panel">
                        <div className="tcb-grid">
                          <div className="tcb-card">
                            <div className="update-label">Lean toolchain</div>
                            <b>{workspace?.leanVersion ?? t("не найден")}</b>
                          </div>
                          <div className="tcb-card">
                            <div className="update-label">Trusted base</div>
                            <span>
                              {t("Lean kernel + Rea/Semantics.lean + стандартные аксиомы")}
                            </span>
                          </div>
                          <div className="tcb-card">
                            <div className="update-label">{t("Последний Verify")}</div>
                            <b>
                              {verify
                                ? verify.ok
                                  ? `OK · ${verify.elapsedMs} ms`
                                  : "FAIL"
                                : t("не запускался")}
                            </b>
                          </div>
                          <div className="tcb-card">
                            <div className="update-label">rea-cert/1 check-cert</div>
                            <b>
                              {certify
                                ? certify.ok
                                  ? `OK · ${certify.elapsedMs} ms`
                                  : "FAIL"
                                : t("не запускался")}
                            </b>
                          </div>
                        </div>
                        <div className="tcb-actions">
                          <button
                            className="btn"
                            onClick={() => void runAxiomAudit()}
                            disabled={axiomBusy}
                          >
                            {axiomBusy ? (
                              <Loader2 size={14} className="spin" />
                            ) : (
                              <ShieldCheck size={14} />
                            )}
                            {t("Проверить аксиомы (sorryAx)")}
                          </button>
                        </div>
                        {axiomResult && (
                          <div className={`result-card ${axiomResult.ok ? "ok" : "fail"}`}>
                            <div className="result-head">
                              {axiomResult.ok ? (
                                <CheckCircle2 size={16} />
                              ) : (
                                <XCircle size={16} />
                              )}
                              <b>
                                {axiomResult.ok
                                  ? t("Аудит аксиом пройден")
                                  : t("Аудит аксиом не прошёл")}
                              </b>
                              <span className="result-time">{axiomResult.elapsedMs} ms</span>
                            </div>
                            <pre>{axiomResult.output}</pre>
                          </div>
                        )}
                        <div className="tcb-note">
                          {t(
                            "Доказанной считается только теорема, принятая ядром Lean. Парсер, Rust-движок, симуляция и UI недоверенные; независимый",
                          )}{" "}
                          <code>check-cert</code>{" "}
                          {t("— дополнительный контроль генератора, а не замена Lean.")}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {panel === "time" && (
                <div className="time-panel">
                  <div className="time-toolbar">
                    <div className="time-toolbar-head">
                      <div className="time-toolbar-title">
                        <Microscope size={15} /> Time Lab
                      </div>
                      <div
                        className="time-view-tabs"
                        role="tablist"
                        aria-label={t("Режим Time Lab")}
                      >
                        <button
                          type="button"
                          role="tab"
                          aria-selected={timeView === "trajectories"}
                          className={`time-view-tab ${timeView === "trajectories" ? "active" : ""}`}
                          onClick={() => setTimeView("trajectories")}
                          title={t("Гиллеспи и ODE-траектории во времени")}
                        >
                          <ChartLine size={13} /> {t("Траектории")}
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={timeView === "ensemble"}
                          className={`time-view-tab ${timeView === "ensemble" ? "active" : ""}`}
                          onClick={() => setTimeView("ensemble")}
                          title={t("Ансамбль независимых Gillespie-прогонов: средние и p10–p90")}
                        >
                          <Layers size={13} /> {t("Ансамбль")}
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={timeView === "phase"}
                          className={`time-view-tab ${timeView === "phase" ? "active" : ""}`}
                          onClick={() => setTimeView("phase")}
                          title={t(
                            "Фазовый портрет: концентрации двух видов друг против друга",
                          )}
                        >
                          <ChartScatter size={13} /> {t("Фазовый портрет")}
                        </button>
                      </div>
                      <div className="time-toolbar-spacer" />
                      {simulation && (
                        <div className="state-chips">
                          <span className="stat-chip">{simulation.trace.length - 1} events</span>
                          <span className="stat-chip">t = {simulation.totalTime.toFixed(2)}</span>
                          <span
                            className={`stat-chip ${simulation.deadlocked ? "warn" : ""}`}
                          >
                            {simulation.deadlocked ? "deadlock" : "steps limit"}
                          </span>
                          <span className="stat-chip">seed {simulation.seed}</span>
                          {timeView === "ensemble" && ensemble && (
                            <span className="stat-chip cycle">
                              {t("{n} прогонов", { n: ensemble.runs })}
                            </span>
                          )}
                          {timeView !== "ensemble" && ode && (
                            <span className="stat-chip cycle">ODE {ode.method}</span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="time-toolbar-controls">
                      <div className="sim-controls">
                        <label>
                          {t("Шагов")}
                          <input
                            type="number"
                            min={1}
                            max={5000}
                            step={1}
                            value={simSteps}
                            onChange={(e) =>
                              setSimSteps(
                                Math.min(
                                  5000,
                                  Math.max(1, Math.trunc(Number(e.target.value)) || 1),
                                ),
                              )
                            }
                          />
                        </label>
                        <label>
                          Seed
                          <input
                            type="number"
                            min={0}
                            step={1}
                            value={simSeed}
                            onChange={(e) =>
                              setSimSeed(
                                Math.min(
                                  2147483647,
                                  Math.max(0, Math.trunc(Number(e.target.value)) || 0),
                                ),
                              )
                            }
                          />
                        </label>
                        {timeView === "ensemble" && (
                          <label title={t("Число независимых Gillespie-прогонов")}>
                            {t("Прогонов")}
                            <input
                              type="number"
                              min={1}
                              max={200}
                              step={1}
                              value={simRuns}
                              onChange={(e) =>
                                setSimRuns(
                                  Math.min(
                                    200,
                                    Math.max(1, Math.trunc(Number(e.target.value)) || 1),
                                  ),
                                )
                              }
                            />
                          </label>
                        )}
                        <button
                          className="btn primary"
                          onClick={() => void runSimulation()}
                          disabled={!selectedPath || simBusy}
                        >
                          {simBusy ? (
                            <Loader2 size={14} className="spin" />
                          ) : (
                            <Play size={14} />
                          )}
                          {t("Запустить")}
                        </button>
                        {timeView !== "ensemble" && (ode || simulation) && (
                          <label
                            className="ode-toggle"
                            title={t("Показать детерминированную траекторию (RK4)")}
                          >
                            <input
                              type="checkbox"
                              checked={showOde}
                              onChange={(e) => setShowOde(e.target.checked)}
                            />
                            ODE
                          </label>
                        )}
                      </div>

                      {timeView === "phase" && (
                        <div className="phase-selectors">
                          {timeSpecies.length < 2 ? (
                            <span className="phase-hint">
                              {t("Для фазового портрета нужно минимум 2 вида")}
                            </span>
                          ) : (
                            <>
                              <label className="time-select">
                                X
                                <select
                                  value={safePhaseX}
                                  onChange={(e) => handlePhaseChange("x", Number(e.target.value))}
                                >
                                  {timeSpecies.map((name, idx) => (
                                    <option key={name} value={idx}>
                                      {name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <span className="phase-vs">×</span>
                              <label className="time-select">
                                Y
                                <select
                                  value={safePhaseY}
                                  onChange={(e) => handlePhaseChange("y", Number(e.target.value))}
                                >
                                  {timeSpecies.map((name, idx) => (
                                    <option key={name} value={idx}>
                                      {name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            </>
                          )}
                        </div>
                      )}

                      {timeView === "ensemble" && ensemble && (
                        <div className="phase-selectors">
                          <label
                            className="time-select"
                            title={t("Вид, для которого рисуется полоса p10–p90")}
                          >
                            {t("Полоса p10–p90")}
                            <select
                              value={safeEnsembleFocus}
                              onChange={(e) => setEnsembleFocus(Number(e.target.value))}
                            >
                              {ensemble.species.map((name, idx) => (
                                <option key={name} value={idx}>
                                  {name}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      )}
                    </div>
                  </div>

                  {simError && (
                    <div className="state-error">
                      <AlertTriangle size={14} /> {simError}
                    </div>
                  )}

                  <div className="time-main">
                    <div className="time-chart-card">
                      {timeView === "ensemble" ? (
                        ensemble ? (
                          <EnsembleChart
                            ensemble={ensemble}
                            focus={safeEnsembleFocus}
                            controllerRef={chartControllerRef}
                            onZoomChange={setChartZoom}
                          />
                        ) : (
                          <div className="time-chart-empty">
                            <Layers size={22} />
                            <p>
                              {t("Нажми «Запустить», чтобы получить ансамбль из")}{" "}
                              <b>{simRuns}</b>{" "}
                              {t(
                                "независимых Gillespie-прогонов: средние траектории всех видов и полосу p10–p90 для выбранного вида.",
                              )}
                            </p>
                          </div>
                        )
                      ) : timeView === "phase" ? (
                        simulation && timeSpecies.length >= 2 ? (
                          <PhasePortrait
                            simulation={simulation}
                            ode={ode}
                            showOde={showOde}
                            xIndex={safePhaseX}
                            yIndex={safePhaseY}
                            controllerRef={chartControllerRef}
                            onZoomChange={setChartZoom}
                          />
                        ) : (
                          <div className="time-chart-empty">
                            <ChartScatter size={22} />
                            <p>
                              {simulation
                                ? t("Для фазового портрета нужно минимум два вида.")
                                : t(
                                    "Нажми «Запустить», чтобы построить фазовый портрет: концентрации двух видов друг против друга, траектория Гиллеспи и ODE-кривая.",
                                  )}
                            </p>
                          </div>
                        )
                      ) : simulation ? (
                        <SimulationChart
                          simulation={simulation}
                          ode={ode}
                          showOde={showOde}
                          controllerRef={chartControllerRef}
                          onZoomChange={setChartZoom}
                        />
                      ) : (
                        <div className="time-chart-empty">
                          <Microscope size={22} />
                          <p>
                            {t(
                              "Нажми «Запустить», чтобы получить Gillespie-трассу, ODE-траекторию RK4 и график концентраций видов во времени. Скорости берутся из",
                            )}{" "}
                            <code>rate = r</code> {t("реакций.")}
                          </p>
                        </div>
                      )}
                      {hasTimeChart && (
                        <ZoomPanel
                          zoomPercent={chartZoom}
                          onZoomIn={() => chartControllerRef.current?.zoomIn()}
                          onZoomOut={() => chartControllerRef.current?.zoomOut()}
                          onReset={() => chartControllerRef.current?.resetZoom()}
                          onFit={() => chartControllerRef.current?.resetZoom()}
                          ariaLabel={t("Масштаб графика")}
                          hint={t(
                            "Колесо мыши — масштаб, перетаскивание — панорама, клик по проценту — сбросить",
                          )}
                          fitTitle={t("Сбросить масштаб графика")}
                        />
                      )}
                    </div>

                    <ResizeHandle
                      orientation="vertical"
                      onDrag={(delta) => adjustTimeSide(-delta)}
                      onDoubleClick={() => setTimeSideWidth(248)}
                      title={t("Ширина панели Time Lab · двойной клик — сбросить")}
                    />

                    <aside
                      className="time-side"
                      style={{ width: timeSideWidth, flexBasis: timeSideWidth }}
                    >
                      {timeView === "ensemble" ? (
                        ensemble ? (
                          <>
                            <div className="section-kicker">
                              <Layers size={12} /> {t("Ансамбль")}
                              <span className="kicker-count">
                                {t("{n} прогонов", { n: ensemble.runs })}
                              </span>
                            </div>
                            <div className="ensemble-stats">
                              <div className="ensemble-stat">
                                <span>Deadlock</span>
                                <b className={ensemble.deadlockRuns > 0 ? "warn" : ""}>
                                  {ensemble.deadlockRuns}/{ensemble.runs}
                                </b>
                              </div>
                              <div className="ensemble-stat">
                                <span>{t("Событий (ср.)")}</span>
                                <b>{ensemble.meanEvents.toFixed(1)}</b>
                              </div>
                              <div className="ensemble-stat">
                                <span>{t("Время (ср.)")}</span>
                                <b>{ensemble.meanTotalTime.toFixed(2)}</b>
                              </div>
                              <div className="ensemble-stat">
                                <span>{t("Горизонт")}</span>
                                <b>{ensemble.horizon.toFixed(2)}</b>
                              </div>
                            </div>
                            <div className="section-kicker sim-events-kicker">
                              {t("Финал: среднее ± σ")}
                            </div>
                            <div className="ensemble-species-list">
                              {ensemble.summaries.map((s, idx) => {
                                const left = (s.finalMin / ensembleMaxFinal) * 100;
                                const width = Math.max(
                                  2,
                                  ((s.finalMax - s.finalMin) / ensembleMaxFinal) * 100,
                                );
                                const dot = (s.finalMean / ensembleMaxFinal) * 100;
                                return (
                                  <button
                                    type="button"
                                    key={s.name}
                                    className={`ensemble-species-row ${
                                      safeEnsembleFocus === idx ? "active" : ""
                                    }`}
                                    onClick={() => setEnsembleFocus(idx)}
                                    title={t("Показать полосу p10–p90 для этого вида")}
                                  >
                                    <span className="ensemble-species-head">
                                      <span className="ensemble-species-name">
                                        <i style={{ background: speciesColor(idx) }} />
                                        {s.name}
                                      </span>
                                      <span className="ensemble-species-value">
                                        {s.finalMean.toFixed(2)}{" "}
                                        <small>± {s.finalStd.toFixed(2)}</small>
                                      </span>
                                    </span>
                                    <span className="ensemble-range-track">
                                      <span
                                        className="ensemble-range-fill"
                                        style={{
                                          left: `${left}%`,
                                          width: `${Math.min(100 - left, width)}%`,
                                          background: speciesColor(idx),
                                        }}
                                      />
                                      <span
                                        className="ensemble-range-dot"
                                        style={{
                                          left: `${Math.min(100, Math.max(0, dot))}%`,
                                          background: speciesColor(idx),
                                        }}
                                      />
                                    </span>
                                    <span className="ensemble-species-sub">
                                      min {s.finalMin.toFixed(0)} · max {s.finalMax.toFixed(0)}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                            <div className="ensemble-hint">
                              {t(
                                "Клик по виду выбирает полосу p10–p90 на графике. Средние всех видов показаны линиями.",
                              )}
                            </div>
                          </>
                        ) : (
                          <div className="empty-note">
                            {t(
                              "Запусти симуляцию, чтобы построить ансамбль: средние траектории и разброс p10–p90 по {runs} прогонам.",
                              { runs: simRuns },
                            )}
                          </div>
                        )
                      ) : (
                        <>
                          <div className="section-kicker">
                            <FlaskConical size={12} /> {t("Скорости")}
                          </div>
                          {rates.length === 0 ? (
                            <div className="empty-note">{t("Открой модель с реакциями.")}</div>
                          ) : (
                            <div className="rate-list">
                              {rates.map((r) => (
                                <div className="rate-row compact" key={r.name}>
                                  <span className="rate-name">{r.name}</span>
                                  <div className="rate-track">
                                    <div
                                      className="rate-fill"
                                      style={{ width: `${r.pct}%` }}
                                    />
                                  </div>
                                  <span className="rate-value">{r.rate}</span>
                                </div>
                              ))}
                            </div>
                          )}
                          {simulation && (
                            <>
                              <div className="section-kicker sim-events-kicker">
                                <Play size={12} /> {t("События")}
                                <span className="kicker-count">
                                  {simulation.trace.length - 1}
                                </span>
                              </div>
                              <div className="sim-events">
                                {simulation.trace.slice(1).map((step, idx) => (
                                  <div className="sim-event" key={`${step.step}-${idx}`}>
                                    <span className="sim-event-step">#{step.step}</span>
                                    <b>{step.reactionName ?? "—"}</b>
                                    <code>{step.state.join(",")}</code>
                                    <span className="sim-event-time">
                                      {step.time.toFixed(2)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </>
                          )}
                        </>
                      )}
                    </aside>
                  </div>
                </div>
              )}

            </div>
          </section>
        </main>

        <ResizeHandle
          orientation="vertical"
          onDrag={(delta) => adjustInspector(-delta)}
          onDoubleClick={() => setInspectorWidth(306)}
          title={t("Ширина инспектора · двойной клик — сбросить")}
        />

        <aside className="inspector">
          <div className="inspector-title">
            <span>{t("Inspector")}</span>
            <span className="inspector-net">{analysis?.network ?? "—"}</span>
          </div>

          <div className="inspector-scroll">
            {diagnostics.length > 0 && (
              <section className="inspect-section diagnostics">
                <div className="section-kicker">
                  <AlertTriangle size={13} /> {t("Diagnostics")}
                </div>
                {diagnostics.map((d, i) => (
                  <button
                    className={`diag-row ${d.severity}`}
                    key={`${d.line}-${i}`}
                    onClick={() => goToLine(d.line)}
                    title={t("Перейти к строке")}
                  >
                    <span className="diag-line">:{d.line}</span>
                    <span>{d.message}</span>
                  </button>
                ))}
              </section>
            )}

            <section className="inspect-section">
              <div className="section-kicker">
                <FlaskConical size={13} /> {t("Species")}{" "}
                <span className="kicker-count">{speciesCount}</span>
              </div>
              <div className="chips">
                {(analysis?.species ?? []).map((s) => (
                  <span className="chip species-chip" key={s}>{s}</span>
                ))}
              </div>
            </section>

            <section className="inspect-section">
              <div className="section-kicker">
                <Workflow size={13} /> {t("Reactions")}{" "}
                <span className="kicker-count">{reactionCount}</span>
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
                <BookOpen size={13} /> {t("Claims")}{" "}
                <span className="kicker-count">{claimCount}</span>
              </div>
              {(analysis?.claims ?? []).map((claim) => (
                <div className="claim-inspector-row" key={`${claim.kind}-${claim.name}`}>
                  <button
                    className="claim-inspector-main"
                    onClick={() => setPanel("proof")}
                    title={t("Открыть Proof Inspector")}
                  >
                    <span className="kind-badge">{claim.kind}</span>
                    <span className="claim-name">{claim.name}</span>
                    <Terminal size={12} className="claim-open" />
                  </button>
                  <button
                    className="help-mini"
                    title={t("Справка: check {kind}", { kind: claim.kind })}
                    onClick={() => openHelp(claim.kind, "claim")}
                  >
                    <HelpCircle size={12} />
                  </button>
                </div>
              ))}
            </section>
          </div>
        </aside>
      </div>

      {fileMenu && (
        <>
          <div
            className="file-menu-backdrop"
            onClick={() => setFileMenu(null)}
            onContextMenu={(event) => {
              event.preventDefault();
              setFileMenu(null);
            }}
          />
          <div
            className="file-menu"
            style={{ left: fileMenu.x, top: fileMenu.y }}
            role="menu"
          >
            <div className="file-menu-head">
              <div className="file-menu-name">{fileMenu.name}.rea</div>
              <div className="file-menu-path">
                {fileMenu.group}/{fileMenu.name}.rea
              </div>
            </div>
            <button
              type="button"
              className="file-menu-item"
              role="menuitem"
              onClick={() => {
                const path = fileMenu.path;
                setFileMenu(null);
                requestOpenModel(path);
              }}
            >
              <FileCode2 size={13} /> {t("Открыть")}
            </button>
            <button
              type="button"
              className="file-menu-item"
              role="menuitem"
              onClick={() => void duplicateModelAction(fileMenu.path)}
            >
              <Copy size={13} /> {t("Дублировать в solutions")}
            </button>
            {fileMenu.group === "solutions" ? (
              <>
                <div className="file-menu-sep" />
                <button
                  type="button"
                  className="file-menu-item"
                  role="menuitem"
                  onClick={() => beginRename(fileMenu)}
                >
                  <Pencil size={13} /> {t("Переименовать")}
                </button>
                <button
                  type="button"
                  className="file-menu-item danger"
                  role="menuitem"
                  onClick={() => beginDelete(fileMenu)}
                >
                  <Trash2 size={13} /> {t("Удалить")}
                </button>
              </>
            ) : (
              <div className="file-menu-note">{t("Оригинал только для чтения")}</div>
            )}
          </div>
        </>
      )}

      {pendingOpenPath && (
        <div className="modal-overlay" onClick={() => setPendingOpenPath(null)}>
          <div
            className="new-model-modal file-modal"
            role="dialog"
            aria-modal="true"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="new-model-head">
              <div>
                <div className="help-title">
                  <AlertTriangle size={17} /> {t("Несохранённые изменения")}
                </div>
              </div>
              <button
                type="button"
                className="btn icon-btn"
                onClick={() => setPendingOpenPath(null)}
                title={t("Закрыть")}
              >
                <X size={15} />
              </button>
            </div>
            <div className="new-model-body">
              <p className="file-modal-text">
                {t(
                  "В файле {current} есть несохранённые изменения. Что сделать перед открытием {next}?",
                  {
                    current: selectedFileName,
                    next: pendingOpenPath.split("/").pop() ?? pendingOpenPath,
                  },
                )}
              </p>
              <div className="new-model-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={() => setPendingOpenPath(null)}
                >
                  {t("Отмена")}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const path = pendingOpenPath;
                    setPendingOpenPath(null);
                    void openModel(path);
                  }}
                >
                  {t("Не сохранять")}
                </button>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => void continuePendingOpen(true)}
                >
                  <Save size={14} /> {t("Сохранить и открыть")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {renameTarget && (
        <div
          className="modal-overlay"
          onClick={() => {
            if (!renameBusy) setRenameTarget(null);
          }}
        >
          <div
            className="new-model-modal file-modal"
            role="dialog"
            aria-modal="true"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="new-model-head">
              <div>
                <div className="help-title">
                  <Pencil size={16} /> {t("Переименовать модель")}
                </div>
                <div className="help-sub">
                  {renameTarget.group}/{renameTarget.name}.rea
                </div>
              </div>
              <button
                type="button"
                className="btn icon-btn"
                onClick={() => !renameBusy && setRenameTarget(null)}
                title={t("Закрыть")}
              >
                <X size={15} />
              </button>
            </div>
            <div className="new-model-body">
              <label className="new-model-field">
                <span>{t("Новое имя файла")}</span>
                <input
                  autoFocus
                  value={renameValue}
                  onChange={(event) => setRenameValue(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void submitRename();
                  }}
                  placeholder={t("имя_модели")}
                />
                <small>
                  {t("Латиница/цифры/_, не начинается с цифры. Файл останется в solutions/.")}
                </small>
              </label>
              {renameError && (
                <div className="update-error">
                  <AlertTriangle size={14} /> {renameError}
                </div>
              )}
              <div className="new-model-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={() => setRenameTarget(null)}
                  disabled={renameBusy}
                >
                  {t("Отмена")}
                </button>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => void submitRename()}
                  disabled={
                    renameBusy ||
                    !renameValue.trim() ||
                    renameValue.trim() === renameTarget.name
                  }
                >
                  {renameBusy ? (
                    <Loader2 size={14} className="spin" />
                  ) : (
                    <Pencil size={14} />
                  )}
                  {t("Переименовать")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div
          className="modal-overlay"
          onClick={() => {
            if (!deleteBusy) setDeleteTarget(null);
          }}
        >
          <div
            className="new-model-modal file-modal"
            role="dialog"
            aria-modal="true"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="new-model-head">
              <div>
                <div className="help-title">
                  <Trash2 size={16} /> {t("Удалить модель?")}
                </div>
              </div>
              <button
                type="button"
                className="btn icon-btn"
                onClick={() => !deleteBusy && setDeleteTarget(null)}
                title={t("Закрыть")}
              >
                <X size={15} />
              </button>
            </div>
            <div className="new-model-body">
              <p className="file-modal-text">
                {t("Файл {path} будет удалён безвозвратно.", {
                  path: deleteTarget.path,
                })}
              </p>
              <div className="new-model-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={() => setDeleteTarget(null)}
                  disabled={deleteBusy}
                >
                  {t("Отмена")}
                </button>
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => void confirmDelete()}
                  disabled={deleteBusy}
                >
                  {deleteBusy ? (
                    <Loader2 size={14} className="spin" />
                  ) : (
                    <Trash2 size={14} />
                  )}
                  {t("Удалить")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {newModelOpen && (
        <div className="modal-overlay" onClick={() => setNewModelOpen(false)}>
          <div className="new-model-modal" onClick={(e) => e.stopPropagation()}>
            <div className="new-model-head">
              <div>
                <div className="help-title">
                  <FileCode2 size={17} /> {t("Новая модель")}
                </div>
                <div className="help-sub">
                  {t("Шаблон создаётся в")} <code>solutions/</code>{" "}
                  {t("и сразу открывается в редакторе")}
                </div>
              </div>
              <button
                className="btn icon-btn"
                onClick={() => setNewModelOpen(false)}
                title={t("Закрыть")}
              >
                <X size={15} />
              </button>
            </div>
            <div className="new-model-body">
              <label className="new-model-field">
                <span>{t("Имя модели")}</span>
                <input
                  autoFocus
                  value={newModelName}
                  onChange={(e) => setNewModelName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void createNewModel();
                  }}
                  placeholder={t("например MySwitch")}
                />
                <small>
                  {t("Латиница/цифры/_, не начинается с цифры. Задаёт имя Lean-модуля.")}
                </small>
              </label>
              <div className="new-model-field">
                <span>{t("Шаблон")}</span>
                <div className="template-grid">
                  {NEW_MODEL_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      className={`template-card ${newModelTemplate === tpl.id ? "active" : ""}`}
                      onClick={() => setNewModelTemplate(tpl.id)}
                    >
                      <b>{t(tpl.label)}</b>
                      <small>{t(tpl.description)}</small>
                    </button>
                  ))}
                </div>
              </div>
              {newModelError && (
                <div className="update-error">
                  <AlertTriangle size={14} /> {newModelError}
                </div>
              )}
              <div className="new-model-actions">
                <button className="btn" onClick={() => setNewModelOpen(false)}>
                  {t("Отмена")}
                </button>
                <button
                  className="btn primary"
                  onClick={() => void createNewModel()}
                  disabled={newModelBusy || !newModelName.trim()}
                >
                  {newModelBusy ? <Loader2 size={14} className="spin" /> : <Plus size={14} />}
                  {t("Создать и открыть")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {updateOpen && (
        <div className="help-overlay update-overlay" onClick={() => setUpdateOpen(false)}>
          <aside className="help-drawer update-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="help-head">
              <div>
                <div className="help-title">
                  <RefreshCw size={17} /> {t("Центр обновлений")}
                </div>
                <div className="help-sub">
                  {t("GitHub Releases · установлена версия {version}", { version: appVersion })}
                </div>
              </div>
              <button
                className="btn icon-btn"
                onClick={() => setUpdateOpen(false)}
                title={t("Закрыть")}
              >
                <X size={15} />
              </button>
            </div>

            <div className="update-body">
              <div className="update-status-card">
                <div className="update-version-row">
                  <div>
                    <div className="update-label">{t("Установлено")}</div>
                    <div className="update-version">v{appVersion}</div>
                  </div>
                  <div className="update-arrow">→</div>
                  <div>
                    <div className="update-label">{t("Последний релиз")}</div>
                    <div className="update-version">
                      {updateInfo ? `v${updateInfo.latestVersion}` : "—"}
                    </div>
                  </div>
                  <div className="update-spacer" />
                  {updateBusy ? (
                    <span className="update-badge checking">
                      <Loader2 size={12} className="spin" /> {t("Проверка…")}
                    </span>
                  ) : updateInfo?.updateAvailable ? (
                    <span className="update-badge available">
                      <Download size={12} /> {t("Доступно обновление")}
                    </span>
                  ) : updateInfo ? (
                    <span className="update-badge latest">
                      <CheckCircle2 size={12} /> {t("Последняя версия")}
                    </span>
                  ) : null}
                </div>
                {updateError && (
                  <div className="update-error">
                    <AlertTriangle size={14} /> {updateError}
                  </div>
                )}
              </div>

              {installingNow && (
                <div className="update-installing">
                  <Loader2 size={20} className="spin" />
                  <div>
                    <b>{t("Установка обновления…")}</b>
                    <p>
                      {installMessage || t("Приложение закроется и перезапустится автоматически.")}
                    </p>
                  </div>
                </div>
              )}

              {updateInfo?.updateAvailable &&
                updateInfo.recommendedAsset &&
                (updateInfo.recommendedAsset.kind === "nsis" ||
                  updateInfo.recommendedAsset.kind === "msi") && (
                  <button
                    className="btn primary update-now-btn"
                    onClick={() => void installUpdateNow(updateInfo.recommendedAsset!)}
                    disabled={downloadingUrl !== null || installingNow}
                  >
                    {downloadingUrl === updateInfo.recommendedAsset.url ? (
                      <Loader2 size={16} className="spin" />
                    ) : (
                      <Rocket size={16} />
                    )}
                    {downloadingUrl === updateInfo.recommendedAsset.url
                      ? t("Скачиваем и устанавливаем…")
                      : t("Обновить сейчас — скачать, установить и перезапустить")}
                  </button>
                )}

              <div className="update-actions">
                <button
                  className="btn"
                  onClick={() => void checkUpdates(false)}
                  disabled={updateBusy || installingNow}
                >
                  {updateBusy ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
                  {t("Проверить обновления")}
                </button>
                {updateInfo && (
                  <button
                    className="btn"
                    onClick={() => {
                      void openUrl(updateInfo.releaseUrl).catch((e) =>
                        notify(t("Не удалось открыть ссылку: {error}", { error: String(e) })),
                      );
                    }}
                  >
                    <ExternalLink size={14} /> {t("Открыть релиз на GitHub")}
                  </button>
                )}
              </div>

              {updateInfo && (
                <>
                  <div className="update-section">
                    <div className="section-kicker">
                      <Sparkles size={13} /> {updateInfo.releaseName || "Release notes"}
                    </div>
                    <pre className="update-notes">
                      {updateInfo.body || t("Описание релиза отсутствует.")}
                    </pre>
                  </div>

                  <div className="update-section">
                    <div className="section-kicker">
                      <Download size={13} /> {t("Артефакты релиза")}
                      <span className="kicker-count">{updateInfo.assets.length}</span>
                    </div>
                    {updateInfo.assets.length === 0 ? (
                      <div className="empty-note">{t("В релизе нет загруженных файлов.")}</div>
                    ) : (
                      <div className="asset-list">
                        {updateInfo.assets.map((asset) => {
                          const recommended = updateInfo.recommendedAsset?.name === asset.name;
                          return (
                            <div
                              className={`asset-row ${recommended ? "recommended" : ""}`}
                              key={asset.name}
                            >
                              <div className="asset-info">
                                <div className="asset-name">
                                  {asset.name}
                                  {recommended && (
                                    <span className="asset-badge">{t("рекомендуется")}</span>
                                  )}
                                </div>
                                <div className="asset-meta">
                                  {asset.kind.toUpperCase()} · {formatBytes(asset.size)}
                                </div>
                              </div>
                              <button
                                className="btn"
                                onClick={() => void downloadAsset(asset)}
                                disabled={downloadingUrl !== null || installingNow}
                              >
                                {downloadingUrl === asset.url ? (
                                  <Loader2 size={14} className="spin" />
                                ) : (
                                  <Download size={14} />
                                )}
                                {t("Скачать вручную")}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              )}

              {downloaded && (
                <div className="downloaded-card">
                  <div className="downloaded-title">
                    <CheckCircle2 size={15} /> {t("Обновление скачано")}
                  </div>
                  <code>{downloaded.path}</code>
                  <div className="downloaded-meta">{formatBytes(downloaded.bytes)}</div>
                  <button className="btn primary" onClick={() => void launchInstaller()}>
                    <Play size={14} /> {t("Запустить установщик")}
                  </button>
                  {installMessage && <div className="install-message">{installMessage}</div>}
                </div>
              )}
            </div>

            <div className="help-foot">
              <span>{t("Проверка выполняется автоматически при запуске Studio")}</span>
              <span>{t("Файл скачивается в папку Downloads")}</span>
            </div>
          </aside>
        </div>
      )}

      {helpOpen && (
        <div className="help-overlay" onClick={() => setHelpOpen(false)}>
          <aside className="help-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="help-head">
              <div>
                <div className="help-title">
                  <HelpCircle size={17} /> {t("Rea Reference & Help")}
                </div>
                <div className="help-sub">
                  {t(
                    "руководство по Studio, синтаксис Rea, формулы, все check-виды и рабочие приёмы",
                  )}
                </div>
              </div>
              <button
                className="btn icon-btn"
                onClick={() => setHelpOpen(false)}
                title={t("Закрыть (Esc)")}
              >
                <X size={15} />
              </button>
            </div>

            <div className="help-search">
              <Search size={14} />
              <input
                autoFocus
                value={helpQuery}
                onChange={(e) => setHelpQuery(e.target.value)}
                placeholder={t(
                  "Поиск: руководство, синтаксис, State Space, invariant, check-cert…",
                )}
              />
              {helpQuery && (
                <button
                  className="help-clear"
                  onClick={() => setHelpQuery("")}
                  title={t("Очистить")}
                >
                  <X size={12} />
                </button>
              )}
            </div>

            <div className="help-categories">
              {HELP_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  className={`help-cat-chip ${helpCategory === cat ? "active" : ""}`}
                  onClick={() => setHelpCategory(cat)}
                >
                  {cat === "all" ? t("Все") : helpCategoryLabels[cat]}
                </button>
              ))}
            </div>

            <div className="help-list">
              {filteredHelp.length === 0 && (
                <div className="help-empty">
                  <Search size={18} />
                  <p>
                    {t("Ничего не найдено. Попробуйте другое слово или выберите «Все».")}
                  </p>
                </div>
              )}
              {filteredHelp.map((entry) => (
                <article
                  className={`help-entry ${entry.category === "guide" ? "guide-entry" : ""}`}
                  key={entry.id}
                >
                  <div className="help-entry-head">
                    <span className={`help-cat-tag cat-${entry.category}`}>
                      {helpCategoryLabels[entry.category]}
                    </span>
                    <h3>{entry.title}</h3>
                    {(entry.insertText || entry.example) && (
                      <button
                        className="btn tiny"
                        onClick={() => insertTemplate(entry)}
                        title={t("Добавить шаблон в конец текущего файла")}
                      >
                        {t("Вставить")}
                      </button>
                    )}
                  </div>
                  {entry.syntax && <code className="help-syntax">{entry.syntax}</code>}
                  <p>{entry.summary}</p>
                  {entry.example && <pre className="help-example">{entry.example}</pre>}
                </article>
              ))}
            </div>

            <div className="help-foot">
              <span><kbd>F1</kbd> / <kbd>?</kbd> {t("— открыть справку")}</span>
              <span><kbd>Esc</kbd> {t("— закрыть")}</span>
              <span><kbd>Ctrl/Cmd+S</kbd> {t("— сохранить")}</span>
            </div>
          </aside>
        </div>
      )}

      {toast && (
        <div className="toast" key={toast} role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
