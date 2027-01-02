import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type Lang = "ru" | "en";

const STORAGE_KEY = "rea.lang";

/**
 * English dictionary.  Keys are the canonical Russian UI strings (also used
 * verbatim in Russian mode); values are the English translations.  Keeping the
 * Russian text as the key makes missing translations obvious in code review
 * and lets `t()` fall back to readable Russian text.
 */
export const EN = {
  // ---------------------------------------------------------------- shell/topbar
  "Lean готов": "Lean ready",
  "Lean недоступен": "Lean offline",
  "Lean toolchain не найден": "Lean toolchain not found",
  "Сохранить (Ctrl/Cmd+S)": "Save (Ctrl/Cmd+S)",
  "Экспорт rea-cert/1 + независимый check-cert": "Export rea-cert/1 + independent check-cert",
  "Доступно обновление v{version}": "Update v{version} is available",
  "Проверить обновления на GitHub": "Check GitHub for updates",
  "Rea Reference & Help (F1 или ?)": "Rea Reference & Help (F1 or ?)",
  "Сменить язык": "Switch language",
  "Есть несохранённые изменения": "Unsaved changes",
  "Открытие рабочего пространства…": "Opening workspace…",
  "Workspace": "Workspace",
  "Новая модель из шаблона (Ctrl/Cmd+N)": "New model from template (Ctrl/Cmd+N)",
  "Обновить список моделей": "Refresh model list",
  "Поиск моделей…": "Search models…",
  "Поиск по имени, пути и группе · Ctrl/Cmd+P": "Search by name, path and group · Ctrl/Cmd+P",
  "Очистить поиск": "Clear search",
  "Ничего не найдено": "Nothing found",
  "Развернуть группу": "Expand group",
  "Свернуть группу": "Collapse group",
  "нет совпадений": "no matches",
  "{species} видов · {reactions} реакций · {claims} утверждений":
    "{species} species · {reactions} reactions · {claims} claims",
  "Анализ и симуляция недоверенные. Статус «доказано» ставится только после ядра Lean и независимого":
    "Analysis and simulation are untrusted. “Proven” status is assigned only after the Lean kernel and the independent",
  "Ширина браузера · двойной клик — сбросить": "Browser width · double-click to reset",
  "Высота редактора / панели визуализации · двойной клик — сбросить":
    "Editor / visualization panel height · double-click to reset",
  "Вернуть редактору место": "Give space back to the editor",
  "Развернуть панель визуализации": "Maximize visualization panel",
  "model parsed": "model parsed",
  "diagnostics": "diagnostics",
  "Ширина инспектора · двойной клик — сбросить": "Inspector width · double-click to reset",
  "Перейти к строке": "Go to line",
  "Открыть Proof Inspector": "Open Proof Inspector",
  "Inspector": "Inspector",
  "Species": "Species",
  "Reactions": "Reactions",
  "Claims": "Claims",
  "Diagnostics": "Diagnostics",
  "Trust boundary": "Trust boundary",

  // --------------------------------------------------------------- toasts/errors
  "Скачано: {path}": "Downloaded: {path}",
  "Ошибка скачивания: {error}": "Download error: {error}",
  "Установщик запущен": "Installer launched",
  "Ошибка установки: {error}": "Installation error: {error}",
  "Ошибка открытия: {error}": "Open error: {error}",
  "Backend недоступен: {error}": "Backend unavailable: {error}",
  "Укажите имя модели": "Enter a model name",
  "Создана модель {path}": "Created model {path}",
  "Список моделей обновлён: {count}": "Model list refreshed: {count}",
  "Не удалось обновить список: {error}": "Failed to refresh list: {error}",
  "Не удалось сохранить: {error}": "Failed to save: {error}",
  "Сохранено": "Saved",
  "Lean принял доказательства": "Lean accepted the proofs",
  "Проверка Lean не прошла": "Lean verification failed",
  "Ошибка verify: {error}": "Verify error: {error}",
  "rea-cert/1 проверен независимо": "rea-cert/1 independently verified",
  "Независимая проверка не прошла": "Independent check failed",
  "Ошибка certify: {error}": "Certify error: {error}",
  "Аудит аксиом: sorryAx не найден": "Axiom audit: sorryAx not found",
  "Аудит аксиом не прошёл": "Axiom audit failed",
  "Откройте модель, чтобы вставить шаблон": "Open a model to insert a template",
  "У этого справочного пункта нет шаблона": "This reference entry has no template",
  "Шаблон «{title}» добавлен в конец файла": "Template “{title}” appended to the end of the file",
  "Не удалось открыть ссылку: {error}": "Failed to open link: {error}",
  "Пассивная установка запущена (UAC подтверждён). Rea Studio сейчас закроется и перезапустится автоматически.":
    "Passive installation started (UAC confirmed). Rea Studio will now close and restart automatically.",
  "MSI-установка запущена в пассивном режиме. После завершения откройте Rea Studio заново.":
    "MSI installation started in passive mode. Reopen Rea Studio after it completes.",
  "Установщик запущен (UAC). Завершите установку и перезапустите Rea Studio.":
    "Installer launched (UAC). Finish the installation and restart Rea Studio.",

  // ------------------------------------------------------------------ templates
  "Switch — переключатель A ↔ B": "Switch — toggle A ↔ B",
  "Компактный синтаксис: model { }, ;, @ rate, инвариант суммы, deadlock-free, cycle, explore.":
    "Compact syntax: model { }, ;, @ rate, sum invariant, deadlock-free, cycle, explore.",
  "Threshold — пороговый ингибитор": "Threshold — guarded inhibitor",
  "unless C >= 2, ранжирование, acyclic, converge, always.":
    "unless C >= 2, ranking, acyclic, converge, always.",
  "Inhibitor — unless I": "Inhibitor — unless I",
  "Ветвление A -> B / A -> I, инвариант, ranking, reachable-if.":
    "Branching A -> B / A -> I, invariant, ranking, reachable-if.",
  "Blank — минимальная модель": "Blank — minimal model",
  "Компактный синтаксис: model { }, два вида, одна реакция, explore states.":
    "Compact syntax: model { }, two species, one reaction, explore states.",

  // ----------------------------------------------------------------- state space
  "Построить State Space": "Build State Space",
  "Перестроить граф": "Rebuild graph",
  "сценарий": "scenario",
  "Ширина панели состояния · двойной клик — сбросить":
    "State panel width · double-click to reset",
  "Состояние #{id}": "State #{id}",
  "Включённые реакции": "Enabled reactions",
  "Тупик: реакций нет.": "Deadlock: no enabled reactions.",
  "Кликните по состоянию в графе, чтобы увидеть концентрации и включённые реакции.":
    "Click a state in the graph to see concentrations and enabled reactions.",
  "Путь от initial": "Path from initial",
  "{n} шагов": "{n} steps",
  "Цикл": "Cycle",
  "{n} состояний": "{n} states",
  "Скрыть": "Hide",
  "Показать": "Show",
  "Тупики": "Deadlocks",
  "Достигнут cap={cap}: показана часть достижимого пространства. Увеличьте cap и перестройте граф.":
    "Cap {cap} reached: only part of the reachable space is shown. Increase cap and rebuild the graph.",
  "Строим достижимые состояния…": "Building reachable states…",
  "Нажмите «Построить State Space», чтобы выполнить BFS в Rust-движке: вершины — состояния, рёбра — реакции, тупики и циклы подсвечиваются.":
    "Click “Build State Space” to run BFS in the Rust engine: vertices are states, edges are reactions, deadlocks and cycles are highlighted.",
  "Приблизить": "Zoom in",
  "Отдалить": "Zoom out",
  "Вписать граф в панель": "Fit graph to panel",
  "Сбросить масштаб (100%)": "Reset zoom (100%)",
  "Центрировать выбранное состояние": "Center selected state",
  "Масштаб графа состояний": "State graph zoom",
  "Масштаб графа модели": "Model graph zoom",
  "Колесо мыши — масштаб, перетаскивание — панорама, двойной клик по фону — вписать":
    "Mouse wheel zooms, drag pans, double-click background to fit",
  "Двойной клик по состоянию — центрировать": "Double-click a state to center it",
  "Масштаб графика": "Chart zoom",
  "Колесо мыши — масштаб, перетаскивание — панорама, клик по проценту — сбросить":
    "Wheel zooms, drag pans, click the percentage to reset",
  "Сбросить масштаб графика": "Reset chart zoom",
  "Откройте Rea-модель, чтобы построить граф species–reaction":
    "Open a Rea model to build the species–reaction hypergraph",

  // ---------------------------------------------------------------------- proof
  "Утверждения модели": "Model claims",
  "В модели нет `check`-утверждений.": "The model has no `check` claims.",
  "Справка: check {kind}": "Help: check {kind}",
  "Проверено ядром Lean": "Verified by the Lean kernel",
  "Lean отклонил доказательство": "Lean rejected the proof",
  "Модель изменена — перепроверьте": "Model changed — re-verify",
  "Ещё не проверялось": "Not verified yet",
  "Результат": "Result",
  "Сертификаты": "Certificates",
  "Проверка JSON": "Verify JSON",
  "TCB / Доверие": "TCB / Trust",
  "Запусти": "Run",
  ", чтобы сгенерировать и проверить доказательства, или":
    " to generate and check proofs, or",
  ", чтобы экспортировать JSON и прогнать независимый чекер.":
    " to export JSON and run the independent checker.",
  "Lean принял доказательства ": "Lean accepted the proofs",
  "Lean отклонил": "Lean rejected",
  "rea-cert/1 проверен независимо ": "rea-cert/1 independently verified",
  "Ошибка check-cert": "check-cert error",
  "Нажми": "Click",
  ": Studio экспортирует": ": Studio exports",
  ", проверит его независимым": " and verifies it with the independent",
  "и покажет payload и Lean-код каждого сертификата.":
    "and shows the payload and Lean code of every certificate.",
  "не найден": "not found",
  "Lean kernel + Rea/Semantics.lean + стандартные аксиомы":
    "Lean kernel + Rea/Semantics.lean + standard axioms",
  "Последний Verify": "Last Verify",
  "не запускался": "not run",
  "Проверить аксиомы (sorryAx)": "Audit axioms (sorryAx)",
  "Аудит аксиом пройден": "Axiom audit passed",
  "Доказанной считается только теорема, принятая ядром Lean. Парсер, Rust-движок, симуляция и UI недоверенные; независимый":
    "Only a theorem accepted by the Lean kernel counts as proven. The parser, Rust engine, simulation and UI are untrusted; the independent",
  "— дополнительный контроль генератора, а не замена Lean.":
    "is an additional generator check, not a replacement for Lean.",
  "Проверка JSON-сертификата": "Verify JSON certificate",
  "Вставьте JSON сертификата rea-cert/1 или подставьте результат Certify. Проверка идёт отдельной реализацией check-cert, не импортирующей генератор.":
    "Paste a rea-cert/1 certificate JSON or load the Certify result. The check runs the independent check-cert implementation, which does not import the generator.",
  "Строгий режим (запретить kernel-only)": "Strict mode (forbid kernel-only)",
  "Проверить (check-cert)": "Verify (check-cert)",
  "Подставить сертификат Certify": "Use Certify certificate",
  "Очистить": "Clear",
  "Независимый чекер подтвердил сертификат": "Independent checker accepted the certificate",
  "Независимый чекер отклонил сертификат": "Independent checker rejected the certificate",
  "Независимый check-cert не заменяет Lean: символические always вне перебора помечаются kernel-only и запрещаются в строгом режиме.":
    "Independent check-cert does not replace Lean: symbolic always claims outside enumeration are marked kernel-only and forbidden in strict mode.",
  "Экспорт JSON": "Export JSON",
  "Экспорт Lean": "Export Lean",
  "Сохранено: {path}": "Saved: {path}",
  "Не удалось экспортировать: {error}": "Export failed: {error}",
  "Экспортированные файлы складываются в папку Downloads/ReaStudio-exports.":
    "Exported files are saved to Downloads/ReaStudio-exports.",
  "Проверено утверждений: {checked}": "Checked claims: {checked}",
  "Только Lean (kernel-only): {count}": "Lean-only (kernel-only): {count}",
  "ошибок": "failed",
  "проверено": "verified",
  "не проверено": "not verified",
  "устарело": "stale",

  // ------------------------------------------------------------------- time lab
  "Режим Time Lab": "Time Lab mode",
  "Гиллеспи и ODE-траектории во времени": "Gillespie and ODE trajectories over time",
  "Траектории": "Trajectories",
  "Ансамбль независимых Gillespie-прогонов: средние и p10–p90":
    "Ensemble of independent Gillespie runs: mean and p10–p90",
  "Ансамбль": "Ensemble",
  "Фазовый портрет: концентрации двух видов друг против друга":
    "Phase portrait: concentrations of two species against each other",
  "Фазовый портрет": "Phase portrait",
  "{n} прогонов": "{n} runs",
  "Шагов": "Steps",
  "Прогонов": "Runs",
  "Число независимых Gillespie-прогонов": "Number of independent Gillespie runs",
  "Запустить": "Run",
  "Показать детерминированную траекторию (RK4)": "Show deterministic trajectory (RK4)",
  "Для фазового портрета нужно минимум 2 вида": "Phase portrait requires at least 2 species",
  "Полоса p10–p90": "p10–p90 band",
  "Вид, для которого рисуется полоса p10–p90":
    "Species whose p10–p90 band is highlighted",
  "Нажми «Запустить», чтобы получить ансамбль из":
    "Click “Run” to build an ensemble of",
  "независимых Gillespie-прогонов: средние траектории всех видов и полосу p10–p90 для выбранного вида.":
    "independent Gillespie runs: mean trajectories of all species and a p10–p90 band for the selected species.",
  "Для фазового портрета нужно минимум два вида.":
    "Phase portrait requires at least two species.",
  "Нажми «Запустить», чтобы построить фазовый портрет: концентрации двух видов друг против друга, траектория Гиллеспи и ODE-кривая.":
    "Click “Run” to build a phase portrait: concentrations of two species against each other, the Gillespie path and the ODE curve.",
  "Нажми «Запустить», чтобы получить Gillespie-трассу, ODE-траекторию RK4 и график концентраций видов во времени. Скорости берутся из":
    "Click “Run” to get a Gillespie trace, an RK4 ODE trajectory and a chart of species concentrations over time. Rates come from",
  "реакций.": "reactions.",
  "Ширина панели Time Lab · двойной клик — сбросить":
    "Time Lab sidebar width · double-click to reset",
  "Событий (ср.)": "Events (avg)",
  "Время (ср.)": "Time (avg)",
  "Горизонт": "Horizon",
  "Финал: среднее ± σ": "Final: mean ± σ",
  "Показать полосу p10–p90 для этого вида": "Show p10–p90 band for this species",
  "Клик по виду выбирает полосу p10–p90 на графике. Средние всех видов показаны линиями.":
    "Click a species to select its p10–p90 band on the chart. Means of all species are drawn as lines.",
  "Запусти симуляцию, чтобы построить ансамбль: средние траектории и разброс p10–p90 по {runs} прогонам.":
    "Run a simulation to build an ensemble: mean trajectories and p10–p90 spread across {runs} runs.",
  "Скорости": "Rates",
  "Открой модель с реакциями.": "Open a model with reactions.",
  "События": "Events",

  // ------------------------------------------------------------------ new model
  "Новая модель": "New model",
  "Шаблон создаётся в": "Template is created in",
  "и сразу открывается в редакторе": "and opened in the editor immediately",
  "Закрыть": "Close",
  "Имя модели": "Model name",
  "например MySwitch": "e.g. MySwitch",
  "Латиница/цифры/_, не начинается с цифры. Задаёт имя Lean-модуля.":
    "Latin letters/digits/_; must not start with a digit. Sets the Lean module name.",
  "Шаблон": "Template",
  "Отмена": "Cancel",
  "Создать и открыть": "Create and open",

  // --------------------------------------------------------------- update center
  "Центр обновлений": "Update Center",
  "GitHub Releases · установлена версия {version}":
    "GitHub Releases · installed version {version}",
  "Установлено": "Installed",
  "Последний релиз": "Latest release",
  "Проверка…": "Checking…",
  "Доступно обновление": "Update available",
  "Последняя версия": "Up to date",
  "Установка обновления…": "Installing update…",
  "Приложение закроется и перезапустится автоматически.":
    "The app will close and restart automatically.",
  "Скачиваем и устанавливаем…": "Downloading and installing…",
  "Обновить сейчас — скачать, установить и перезапустить":
    "Update now — download, install and restart",
  "Проверить обновления": "Check for updates",
  "Открыть релиз на GitHub": "Open release on GitHub",
  "Описание релиза отсутствует.": "No release notes.",
  "Артефакты релиза": "Release assets",
  "В релизе нет загруженных файлов.": "This release has no uploaded assets.",
  "рекомендуется": "recommended",
  "Скачать вручную": "Download manually",
  "Обновление скачано": "Update downloaded",
  "Запустить установщик": "Launch installer",
  "Проверка выполняется автоматически при запуске Studio":
    "Update check runs automatically on Studio startup",
  "Файл скачивается в папку Downloads": "File is saved to the Downloads folder",
  "Сменить язык интерфейса": "Switch interface language",

  // ----------------------------------------------------------------------- help
  "Rea Reference & Help": "Rea Reference & Help",
  "руководство по Studio, синтаксис Rea, формулы, все check-виды и рабочие приёмы":
    "Studio guide, Rea syntax, formulas, all check kinds and workflows",
  "Закрыть (Esc)": "Close (Esc)",
  "Поиск: руководство, синтаксис, State Space, invariant, check-cert…":
    "Search: guide, syntax, State Space, invariant, check-cert…",
  "Все": "All",
  "Ничего не найдено. Попробуйте другое слово или выберите «Все».":
    "Nothing found. Try another query or select “All”.",
  "Добавить шаблон в конец текущего файла":
    "Append template to the end of the current file",
  "Вставить": "Insert",
  "— открыть справку": "— open help",
  "— закрыть": "— close",
  "— сохранить": "— save",
  "Model Graph": "Model Graph",
  "State Space": "State Space",
  "Proof Inspector": "Proof Inspector",
  "Time Lab": "Time Lab",

  // ------------------------------------------------------------- file browser
  "Не удалось сохранить текущую модель — создание отменено.":
    "Could not save the current model — creation cancelled.",
  "Действия с файлом": "File actions",
  "Открыть": "Open",
  "Дублировать в solutions": "Duplicate to solutions",
  "Переименовать": "Rename",
  "Удалить": "Delete",
  "Оригинал только для чтения": "Curated original — read-only",
  "Несохранённые изменения": "Unsaved changes",
  "В файле {current} есть несохранённые изменения. Что сделать перед открытием {next}?":
    "The file {current} has unsaved changes. What should be done before opening {next}?",
  "Не сохранять": "Discard",
  "Сохранить и открыть": "Save and open",
  "Переименовать модель": "Rename model",
  "Новое имя файла": "New file name",
  "имя_модели": "model_name",
  "Латиница/цифры/_, не начинается с цифры. Файл останется в solutions/.":
    "Latin letters/digits/_; must not start with a digit. The file stays in solutions/.",
  "Не удалось сохранить текущую модель — переименование отменено.":
    "Could not save the current model — rename cancelled.",
  "Файл переименован: {path}": "File renamed: {path}",
  "Удалить модель?": "Delete model?",
  "Файл {path} будет удалён безвозвратно.": "File {path} will be permanently deleted.",
  "Файл удалён: {path}": "File deleted: {path}",
  "Не удалось удалить: {error}": "Delete failed: {error}",
  "Создана копия: {path}": "Copy created: {path}",
  "Не удалось создать копию: {error}": "Duplicate failed: {error}",
} as const;

export type MessageKey = keyof typeof EN;

function format(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = vars[key];
    return value === undefined ? match : String(value);
  });
}

interface I18nValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

function readInitialLang(): Lang {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "en" || stored === "ru") return stored;
  } catch {
    // localStorage may be unavailable in some webviews.
  }
  return "ru";
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(readInitialLang);

  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      window.localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // Ignore storage restrictions.
    }
  }, [lang]);

  const setLang = useCallback((next: Lang) => setLangState(next), []);
  const toggleLang = useCallback(
    () => setLangState((prev) => (prev === "ru" ? "en" : "ru")),
    [],
  );
  const t = useCallback(
    (key: MessageKey, vars?: Record<string, string | number>) => {
      const template: string = lang === "en" ? (EN[key] ?? key) : key;
      return format(template, vars);
    },
    [lang],
  );

  const value = useMemo<I18nValue>(
    () => ({ lang, setLang, toggleLang, t }),
    [lang, setLang, toggleLang, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside <I18nProvider>");
  return ctx;
}
