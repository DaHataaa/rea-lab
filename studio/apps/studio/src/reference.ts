/**
 * Built-in Rea reference and helpers.
 *
 * Single source of truth for the Studio Help drawer, claim-kind tooltips,
 * Monaco completions and hover cards.  Every entry carries a short human
 * explanation and, where useful, a ready-to-insert template.
 */

import type { Lang } from "./i18n";
import { REFERENCE_EN } from "./referenceEn";

export type ReferenceCategory =
  | "language"
  | "formula"
  | "claim"
  | "workflow"
  | "shortcut"
  | "trust";

export interface ReferenceEntry {
  id: string;
  category: ReferenceCategory;
  title: string;
  syntax?: string;
  summary: string;
  example?: string;
  insertText?: string;
  keywords?: string[];
}

export const CATEGORY_LABELS: Record<ReferenceCategory, string> = {
  language: "Язык",
  formula: "Формулы",
  claim: "Проверки",
  workflow: "Рабочий процесс",
  shortcut: "Горячие клавиши",
  trust: "Доверие / TCB",
};

const CLAIM_ENTRIES: Array<{
  kind: string;
  syntax: string;
  summary: string;
  example: string;
  keywords?: string[];
}> = [
  {
    kind: "invariant",
    syntax: "check invariant имя: выражение = const",
    summary:
      "Линейный P-инвариант: y·x постоянно на всех достижимых состояниях. Дополнительно генерируется ode_drift_* — нулевой CTMC/ODE-дрейф.",
    example: "check invariant total: A + B + C = 2",
  },
  {
    kind: "bound",
    syntax: "check bound имя: выражение",
    summary:
      "Граница из неотрицательного инварианта: если вес вида ≥ 1, его концентрация не превосходит значения в начале.",
    example: "check bound total_bound: A + B + C",
  },
  {
    kind: "siphon",
    syntax: "check siphon имя: A, B",
    summary:
      "Сифон, пустой в начале, остаётся пустым: эти виды никогда не появятся; полезно для недостижимости.",
    example: "check siphon contaminant: C",
  },
  {
    kind: "trap",
    syntax: "check trap имя: A, B",
    summary:
      "Ловушка, отмеченная в начале, всегда содержит хотя бы одну молекулу из множества.",
    example: "check trap token: Free, C1, C2",
  },
  {
    kind: "ranking",
    syntax: "check ranking имя: выражение  |  check ranking имя: auto",
    summary:
      "Линейное ранжирование с неотрицательными весами: убывает минимум на 1 на каждой реакции ⇒ бесконечных исполнений нет.",
    example: "check ranking steps: 2 A + B",
  },
  {
    kind: "lyapunov",
    syntax: "check lyapunov имя: выражение",
    summary:
      "Линейная Lyapunov-функция: не возрастает на переходах; при неотрицательных скоростях CTMC-дрейф и ODE-производная ≤ 0.",
    example: "check lyapunov energy: 2 A + B",
  },
  {
    kind: "converge",
    syntax: "check converge имя: <ранжирование|auto> -> <состояние|формула>",
    summary:
      "Каждое максимальное исполнение конечно и заканчивается в цели; auto строит табличное ранжирование для конечного ациклического графа.",
    example: "check converge finish: auto -> 1, 0",
  },
  {
    kind: "inevitable",
    syntax: "check inevitable имя: <ранжирование вне цели|auto> -> <формула>",
    summary:
      "Каждое бесконечное исполнение посещает цель, и все достижимые тупики ей удовлетворяют.",
    example: "check inevitable final: auto -> A = 0 and B = 2",
  },
  {
    kind: "fair",
    syntax: "check fair имя: <реакция|auto> -> <формула>",
    summary:
      "Слабая справедливость: выбранная реакция включена во всех состояниях вне цели и строго уменьшает табличное ранжирование; остальные реакции ранг не увеличивают.",
    example: "check fair fair_exit: exit -> C = 1",
  },
  {
    kind: "strong-fair",
    syntax: "check strong-fair имя: <реакция|auto> -> <формула>",
    summary:
      "Сильная справедливость: реакция может быть выключена в части состояний; обходное ранжирование доказывает, что вечно избегать её включения нельзя.",
    example: "check strong-fair sf_exit: exit -> C = 1",
  },
  {
    kind: "always",
    syntax: "check always имя: <формула>",
    summary:
      "Формула истинна во всех достижимых состояниях. Для бесконечного пространства может доказываться символьно из линейных инвариантов.",
    example: "check always safe: C <= 2",
  },
  {
    kind: "ef",
    syntax: "check ef имя: <формула>",
    summary:
      "CTL EF: из каждого достижимого состояния существует путь в состояние, где формула истинна (таблица трасс-свидетелей).",
    example: "check ef reach_b: B = 1",
  },
  {
    kind: "eg",
    syntax: "check eg имя: <формула>",
    summary:
      "CTL EG: существует бесконечное исполнение, всё время остающееся в P-подграфе; формула может быть ложна в других достижимых состояниях.",
    example: "check eg keep_loop: A + B = 1",
  },
  {
    kind: "until",
    syntax: "check until имя: <P> until <Q>",
    summary:
      "LTL Until: в каждом достижимом состоянии P или Q, и каждое исполнение достигает Q; вне Q — табличное/линейное ранжирование.",
    example: "check until safe_until_b: A = 1 or B = 1 until B = 1",
  },
  {
    kind: "release",
    syntax: "check release имя: <P> release <Q>",
    summary:
      "LTL Release P R Q: Q выполняется до первого P включительно; если P не наступает — Q всегда. После первого P ограничений на Q нет.",
    example: "check release hold_until_b: B = 1 release A + B = 1",
  },
  {
    kind: "reachable-if",
    syntax: "check reachable-if имя: <формула>",
    summary:
      "Существует достижимое состояние, где формула истинна; генерируется явная трасса-свидетель.",
    example: "check reachable-if b_possible: B >= 1",
  },
  {
    kind: "unreachable-if",
    syntax: "check unreachable-if имя: <формула>",
    summary: "Ни одно достижимое состояние не удовлетворяет формуле.",
    example: "check unreachable-if impossible: B >= 2 and I >= 1",
  },
  {
    kind: "reachable",
    syntax: "check reachable имя: n1, ..., nn",
    summary: "Указанное состояние достижимо; генерируется явная трасса-свидетель.",
    example: "check reachable other: 0, 1",
  },
  {
    kind: "unreachable",
    syntax: "check unreachable имя: n1, ..., nn",
    summary:
      "Указанное состояние недостижимо; сертификат автоматически ищется через инвариант, сифон или замкнутое множество.",
    example: "check unreachable nowhere: 0, 0",
  },
  {
    kind: "deadlock-free",
    syntax: "check deadlock-free [имя]",
    summary: "В каждом достижимом состоянии есть хотя бы одна включённая реакция.",
    example: "check deadlock-free",
  },
  {
    kind: "unique-deadlock",
    syntax: "check unique-deadlock имя: n1, ..., nn",
    summary: "Любой достижимый тупик равен указанному состоянию.",
    example: "check unique-deadlock finish: 0, 2",
  },
  {
    kind: "acyclic",
    syntax: "check acyclic [имя]",
    summary:
      "Граф достижимых состояний ацикличен; строится явное табличное ранжирование, линейное ранжирование не требуется.",
    example: "check acyclic",
  },
  {
    kind: "cycle",
    syntax: "check cycle [имя]",
    summary:
      "Доказать существование бесконечного исполнения: предъявляется достижимый цикл состояний.",
    example: "check cycle endless",
  },
  {
    kind: "exact",
    syntax: "check exact [имя]",
    summary:
      "Полная характеристика Reachable x0 x ↔ x ∈ C: для каждого состояния из C генерируется трасса-доказательство.",
    example: "check exact states_exact",
  },
  {
    kind: "reversible",
    syntax: "check reversible [имя]",
    summary:
      "Обратимость: из каждого достижимого состояния достижимо начальное x0 (обратные трассы-свидетели).",
    example: "check reversible back_home",
  },
  {
    kind: "can-fire",
    syntax: "check can-fire имя: <реакция>",
    summary: "Существует достижимое состояние, в котором реакция включена.",
    example: "check can-fire fire_r: r1",
  },
  {
    kind: "dead-reaction",
    syntax: "check dead-reaction имя: <реакция>",
    summary: "Реакция никогда не включена ни в одном достижимом состоянии.",
    example: "check dead-reaction dead_r: r2",
  },
  {
    kind: "leads-to",
    syntax: "check leads-to имя: <P> -> <Q>",
    summary:
      "Из каждого достижимого состояния с P существует путь в состояние с Q (возможность, а не неизбежность).",
    example: "check leads-to advance: A > 0 -> B >= 1",
  },
  {
    kind: "explore",
    syntax: "check explore [имя]",
    summary: "Все достижимые состояния лежат в явном конечном замкнутом списке.",
    example: "check explore states",
  },
];

const LANGUAGE_ENTRIES: ReferenceEntry[] = [
  {
    id: "lang-network",
    category: "language",
    title: "network / model — имя модели",
    syntax: "network Имя   # или model Имя { ... }",
    summary:
      "Первая инструкция файла. `network` можно заменить на `model`; необязательные { } задают блок модели. Имя задаёт Lean-модуль Rea.Generated.Имя; используйте латиницу/цифры/_.",
    example: "network Switch",
    keywords: ["network", "model", "имя", "блок", "braces"],
  },
  {
    id: "lang-species",
    category: "language",
    title: "species — объявление видов",
    syntax: "species A, B, C   # или species A B C",
    summary:
      "Фиксирует порядок видов — он же порядок чисел в состояниях (n1, n2, ...). Виды объявляются до init/reaction/check.",
    example: "species A, B, C",
    insertText: "species A, B, C",
    keywords: ["species", "виды", "species A B"],
  },
  {
    id: "lang-init",
    category: "language",
    title: "init / scenario — начальное состояние и сценарии",
    syntax: "init A = 2, B = 0   # или scenario high: A = 2",
    summary:
      "Не указанные виды равны 0. Несколько init/scenario задают сценарии (модули <Name>_s1, _s2, ...); имя scenario видно в Studio. Sweep: init A = k, B = 0 for k in 1..5 step 2.",
    example: "scenario high: A = 2, B = 0",
    insertText: "init A = 1",
    keywords: ["init", "scenario", "сценарий", "sweep", "for", "step"],
  },
  {
    id: "lang-reaction",
    category: "language",
    title: "reaction — реакция",
    syntax: "reaction [имя] [rate = r]: 2 A + B -> C [unless ...] [when ...]",
    summary:
      "Стрелка -> или →. Ключевое слово reaction необязательно: `toB: A -> B @ 0.5`. unless C — ингибирование при C=0/пороге; when L <= R, ... — линейные guard-условия. rate задаётся в [rate = r] или суффиксом @ r.",
    example: "toB: A -> B @ 0.5 unless C >= 2",
    insertText: "toB: A -> B @ 1",
    keywords: ["reaction", "реакция", "rate", "unless", "when", "guard", "@"],
  },
  {
    id: "lang-candidate",
    category: "language",
    title: "candidate — реакция для синтеза",
    syntax: "candidate имя: ...",
    summary:
      "Как reaction, но попадает в пул кандидатов proof-carrying синтеза; `rea synthesize` перебирает подмножества и проверяет все утверждения.",
    example: "candidate c1: 2 A -> A + B",
    keywords: ["candidate", "синтез", "synthesize"],
  },
  {
    id: "lang-comments",
    category: "language",
    title: "Комментарии и Unicode-читаемость",
    syntax: "# ...   // ...   /* ... */",
    summary:
      "Строковые комментарии # и //, блочный /* ... */ без вложенности. Unicode-алиасы → ≤ ≥ ≠ ∧ ∨ ¬ ⇒ × · нормализуются к ASCII.",
    example: "reaction r: A → B   // стрелка Unicode\ncheck always safe: ¬ (C ≥ 1) ∨ A ≤ 2",
    insertText: "// комментарий",
    keywords: ["comment", "комментарий", "unicode", "читаемость"],
  },
];

const FORMULA_ENTRIES: ReferenceEntry[] = [
  {
    id: "formula-logic",
    category: "formula",
    title: "Булевы формулы",
    syntax: "not | and | or | => | ( ... ) | true | false",
    summary:
      "Приоритет: => (импликация) ниже or, ниже and, ниже not. В формулах используются сравнения линейных выражений над видами.",
    example: "I = 2 => A = 0 and B = 0",
    keywords: ["formula", "and", "or", "not", "=>", "импликация"],
  },
  {
    id: "formula-compare",
    category: "formula",
    title: "Сравнения и линейные выражения",
    syntax: "выражение (<= | >= | < | > | = | !=) выражение",
    summary:
      "Выражения — целочисленные линейные комбинации видов: +, -, целые коэффициенты, *, константы. В when поддержаны только конъюнктивные сравнения (без !=).",
    example: "A + B >= 2 and C != 1",
    keywords: ["cmp", "сравнение", "linear", "выражение"],
  },
  {
    id: "formula-unicode",
    category: "formula",
    title: "Unicode-алиасы и операторы",
    syntax: "→ ⇒ ≤ ≥ ≠ ∧ ∨ ¬ × ·   && || !",
    summary:
      "Можно писать математические символы и привычные операторы: парсер нормализует их к ->, =>, <=, >=, !=, and, or, not, *. `!` не ломает `!=`.",
    example: "!(A ∧ B ≤ 2) || C >= 1   ≡   not (A and B <= 2) or C >= 1",
    keywords: ["≤", "≥", "→", "unicode", "&&", "||", "!"],
  },
];

const COMPACT_ENTRIES: ReferenceEntry[] = [
  {
    id: "lang-model-block",
    category: "language",
    title: "Rea 2: model, скобки и ;",
    syntax: "model Имя { ... ; }",
    summary:
      "`network` можно заменить на `model`. Инструкции разделяются `;` или переводом строки, необязательные { } задают блок модели; несколько инструкций можно писать в одной строке.",
    example:
      "model Switch {\n  species A, B;\n  init A = 1;\n  toB: A -> B @ 0.5;\n  invariant total: A + B = 1;\n  deadlock-free;\n}",
    insertText:
      "model NewModel {\n    species A, B;\n    init A = 1;\n    toB: A -> B @ 1;\n    toA: B -> A @ 1;\n    invariant total: A + B = 1;\n    deadlock-free;\n    explore states;\n}",
    keywords: ["model", "блок", "скобки", "semicolon", ";", "Rea 2"],
  },
  {
    id: "lang-shorthand",
    category: "language",
    title: "Сокращённые реакции и утверждения",
    syntax: "toB: A -> B @ r;   invariant total: A + B = 1;   deadlock-free",
    summary:
      "Внутри модели можно опустить `reaction` и `check`: строка с `->` (и необязательным `имя:`) становится реакцией, а строка, начинающаяся с вида check, — утверждением. Явные ключевые слова всегда имеют приоритет.",
    example:
      "toB: A -> B @ 0.5;\nalways safe: A + B <= 1 && !(A > 1);\nreachable other: B = 1;",
    keywords: ["shorthand", "сокращение", "reaction", "check", "top-level"],
  },
  {
    id: "lang-line-continuation",
    category: "language",
    title: "Перенос строк и && || !",
    syntax: "выражение \\",
    summary:
      "Длинную реакцию или формулу можно перенести: символ `\\` в конце строки склеивает её со следующей. В формулах работают `&&`, `||`, `!` (не путать с `!=`) наряду с `and/or/not` и Unicode.",
    example:
      "always bound: A + B <= 4 \\\n  && A >= 0;",
    keywords: ["continuation", "перенос", "\\\\", "&&", "||", "!"],
  },
  {
    id: "lang-named-state",
    category: "language",
    title: "Именованные состояния",
    syntax: "A = 0, B = 1",
    summary:
      "В reachable, unreachable, unique-deadlock и converge состояние можно задавать по именам видов: порядок не важен, не указанные виды равны 0. В converge одиночное `A = 1` без скобок остаётся формулой; несколько присваиваний или `(A = 1)` — состояние.",
    example:
      "reachable product: A = 1, C = 1;\nunreachable too_much: C = 3;\nunique-deadlock finish: A = 1, C = 1;",
    keywords: ["state", "состояние", "named", "именованное", "reachable", "unique-deadlock"],
  },
  {
    id: "lang-scenario",
    category: "language",
    title: "Сценарии и sweep с шагом",
    syntax: "scenario high: A = 3   |   init A = k, B = 0 for k in 1..5 step 2",
    summary:
      "`scenario имя: ...` — то же, что `init ...`; имя отображается в Studio при выборе сценария. После init можно ставить двоеточие, а sweep поддерживает `step s` (по умолчанию 1).",
    example:
      "scenario low: A = k, B = 0 for k in 1..5 step 2;\nscenario high: A = 5;",
    keywords: ["scenario", "сценарий", "sweep", "step", "for", "init"],
  },
];

const WORKFLOW_ENTRIES: ReferenceEntry[] = [
  {
    id: "workflow-create",
    category: "workflow",
    title: "Минимальная модель",
    syntax: "network → species → init → reaction → check",
    summary:
      "Начните с network, объявите виды, начальное состояние и реакции, затем добавляйте check-утверждения. Справа инспектор сразу покажет виды/реакции/ошибки.",
    example:
      "network Switch\nspecies A, B\ninit A = 1, B = 0\nreaction toB: A -> B\nreaction toA: B -> A\ncheck invariant total: A + B = 1\ncheck explore states",
    keywords: ["start", "пример", "шаблон", "модель"],
  },
  {
    id: "workflow-commands",
    category: "workflow",
    title: "CLI-команды Rea",
    syntax: "python -m rea_lang <command>",
    summary:
      "discover — кандидаты; sim — Gillespie-разведка; build — Lean-доказательства; certify — JSON rea-cert/1; check-cert — независимый чекер; synthesize — proof-carrying синтез.",
    example:
      "python -m rea_lang build examples/switch.rea\npython -m rea_lang certify examples/switch.rea -o switch.cert.json\npython -m rea_lang check-cert switch.cert.json",
    keywords: ["cli", "build", "certify", "check-cert", "synthesize", "discover", "sim"],
  },
  {
    id: "workflow-verify",
    category: "workflow",
    title: "Verify и Certify в Studio",
    syntax: "панель Proof Inspector / верхние кнопки",
    summary:
      "Verify сохраняет файл и запускает Lean-сборку; Certify экспортирует rea-cert/1 и запускает независимый check-cert. Статус в UI — только после ядра Lean/чекера.",
    example: "Нажмите Verify → откроется Proof Inspector с таймингом, stdout и stderr.",
    keywords: ["verify", "certify", "lean", "proof", "проверка"],
  },
  {
    id: "workflow-lsp",
    category: "workflow",
    title: "Language Server (rea-lsp)",
    syntax: "cargo run -p rea-lsp",
    summary:
      "LSP-сервер на Rust: full-sync документов, диагностика, hover-сводки. В планах — completion, semantic tokens и VS Code extension поверх того же сервера.",
    example: "stdio LSP; в будущем подключается в настройках VS Code/Neovim.",
    keywords: ["lsp", "language server", "редактор"],
  },
];

const SHORTCUT_ENTRIES: ReferenceEntry[] = [
  {
    id: "shortcut-save",
    category: "shortcut",
    title: "Сохранить модель",
    syntax: "Ctrl+S / Cmd+S",
    summary: "Сохраняет текущий .rea-файл в рабочее пространство; жёлтая точка у файла показывает несохранённые изменения.",
    keywords: ["save", "сохранить", "ctrl+s"],
  },
  {
    id: "shortcut-help",
    category: "shortcut",
    title: "Открыть справку",
    syntax: "F1 или ?",
    summary: "Открывает/закрывает правую панель Rea Reference & Help. Поиск по всем разделам; Escape закрывает панель.",
    keywords: ["help", "справка", "f1"],
  },
  {
    id: "shortcut-diagnostics",
    category: "shortcut",
    title: "Перейти к диагностике",
    syntax: "клик по строке в Diagnostics",
    summary: "Редактор прокручивается к указанной строке; маркеры диагностики также отображаются прямо в Monaco.",
    keywords: ["diagnostic", "ошибка", "переход"],
  },
  {
    id: "shortcut-claim-help",
    category: "shortcut",
    title: "Справка по виду check",
    syntax: "кнопка ? у утверждения / клик по badge",
    summary: "Открывает справку по конкретному виду проверки (invariant, fair, release, ...) с синтаксисом, смыслом и примером.",
    keywords: ["claim", "check", "справка"],
  },
];

const TRUST_ENTRIES: ReferenceEntry[] = [
  {
    id: "trust-tcb",
    category: "trust",
    title: "Граница доверия",
    syntax: "Lean kernel ⊂ TCB; Python/Rust/JS — нет",
    summary:
      "Парсер, анализ, симуляция и UI недоверенные. Формальная гарантия — только сгенерированная Lean-теорема, проверенная ядром Lean; независимый check-cert — дополнительный контроль.",
    keywords: ["tcb", "trust", "lean", "kernel", "доверие"],
  },
  {
    id: "trust-axioms",
    category: "trust",
    title: "Аксиомы и sorryAx",
    syntax: "python scripts/check_axioms.py",
    summary:
      "Аудит всех сгенерированных теорем: допустимы стандартные аксиомы Lean (propext, Classical.choice, Quot.sound); sorryAx запрещён.",
    keywords: ["axioms", "sorryAx", "аудит"],
  },
  {
    id: "trust-cert",
    category: "trust",
    title: "rea-cert/1 и независимый чекер",
    syntax: "python -m rea_lang certify ... && check-cert ...",
    summary:
      "JSON-сертификаты можно проверить отдельной реализацией (rea_lang/checker.py), не импортирующей генератор. Символические always вне перебора помечаются kernel-only.",
    keywords: ["cert", "checker", "rea-cert/1", "json"],
  },
];

export const CLAIM_REFERENCE: Record<string, ReferenceEntry> = Object.fromEntries(
  CLAIM_ENTRIES.map((c) => [
    c.kind,
    {
      id: `claim-${c.kind}`,
      category: "claim" as const,
      title: `check ${c.kind}`,
      syntax: c.syntax,
      summary: c.summary,
      example: c.example,
      insertText: c.example,
      keywords: [c.kind, "claim", "check", ...(c.keywords ?? [])],
    },
  ]),
);

export const CLAIM_SNIPPETS = CLAIM_ENTRIES.map((c) => ({
  kind: c.kind,
  example: c.example,
}));

export const REFERENCE_ENTRIES: ReferenceEntry[] = [
  ...LANGUAGE_ENTRIES,
  ...COMPACT_ENTRIES,
  ...FORMULA_ENTRIES,
  ...CLAIM_ENTRIES.map((c) => CLAIM_REFERENCE[c.kind]),
  ...WORKFLOW_ENTRIES.map((e) => ({
    ...e,
    // "Минимальная модель" uses a complete starter template; remove placeholder.
    insertText:
      e.id === "workflow-create"
        ? "network NewModel\nspecies A, B\ninit A = 1, B = 0\nreaction r1: A -> B\nreaction r2: B -> A\ncheck invariant total: A + B = 1\ncheck explore states"
        : e.insertText,
  })),
  ...SHORTCUT_ENTRIES,
  ...TRUST_ENTRIES,
];

const CATEGORY_LABELS_EN: Record<ReferenceCategory, string> = {
  language: "Language",
  formula: "Formulas",
  claim: "Checks",
  workflow: "Workflow",
  shortcut: "Shortcuts",
  trust: "Trust / TCB",
};

export function categoryLabels(lang: Lang): Record<ReferenceCategory, string> {
  return lang === "en" ? CATEGORY_LABELS_EN : CATEGORY_LABELS;
}

export function localizeReferenceEntry(entry: ReferenceEntry, lang: Lang): ReferenceEntry {
  if (lang === "ru") return entry;
  const override = REFERENCE_EN[entry.id];
  return override ? { ...entry, ...override } : entry;
}

export function getReferenceEntries(lang: Lang): ReferenceEntry[] {
  return REFERENCE_ENTRIES.map((entry) => localizeReferenceEntry(entry, lang));
}

export function getClaimReference(lang: Lang): Record<string, ReferenceEntry> {
  if (lang === "ru") return CLAIM_REFERENCE;
  return Object.fromEntries(
    REFERENCE_ENTRIES.filter((entry) => entry.category === "claim").map((entry) => {
      const localized = localizeReferenceEntry(entry, lang);
      return [localized.id.replace(/^claim-/, ""), localized];
    }),
  );
}

export function searchReference(
  query: string,
  category: ReferenceCategory | "all",
  lang: Lang = "ru",
): ReferenceEntry[] {
  const q = query.trim().toLowerCase();
  return getReferenceEntries(lang).filter((entry) => {
    if (category !== "all" && entry.category !== category) return false;
    if (!q) return true;
    const haystack = [
      entry.title,
      entry.syntax ?? "",
      entry.summary,
      entry.example ?? "",
      ...(entry.keywords ?? []),
      entry.id,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });
}
