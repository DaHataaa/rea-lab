# Changelog

## 0.20.0 — 2027-01-02

- **File browser как в редакторе**:
  - у каждой модели появилось меню действий (`⋯` при наведении/выборе или
    правый клик): «Открыть», «Дублировать в solutions», «Переименовать»,
    «Удалить»; `examples/` и `corpus/` защищены от изменения (только чтение),
    пользовательские модели в `solutions/` можно переименовывать и удалять;
  - дубликат любой модели создаётся в `solutions/` с уникальным именем
    (`<имя>_copy.rea`, `_copy_2`, …);
  - **защита несохранённых изменений**: при открытии другого файла поверх
    несохранённого появляется диалог «Сохранить и открыть / Не сохранять /
    Отмена»; создание новой модели сначала сохраняет текущую;
  - переименование активной несохранённой модели сначала сохраняет её; после
    удаления активной модели автоматически открывается следующая;
  - новые Tauri-команды `rename_model`, `delete_model`, `duplicate_model` с
    защитой от path traversal и тестами (rename/duplicate/delete, отказ для
    `examples/`, недопустимые имена).
- **Читаемость схем и графиков**:
  - State Space для небольших графов (≤ 8 состояний) больше не уменьшается
    авто-fit’ом ниже 100% — узлы 28 px, подписи 10 px читаются сразу;
  - для Model Graph и State Space включён `min-zoomed-font-size`: на сильном
    отдалении мелкие подписи скрываются вместо нагромождения, при приближении
    возвращаются;
  - подписи осей ECharts увеличены с 9 до 10 px.
- Проверка: 41 Rust-тест (14 studio + 17 engine + 3 integration + bridge/LSP/
  updater), Python 71 passed + 1 skipped; file menu, rename/delete/duplicate,
  unsaved guard и зум проверены в headless Chrome.
- Version bump 0.20.0, docs, packaged release.

## 0.19.0 — 2027-01-02

- **Быстрый зум схем**: в **Model Graph** и **State Space** чувствительность
  колеса мыши увеличена до **4.5** (≈+23% за один щелчок колеса вместо ≈+3.7%;
  Cytoscape ограничивает delta одного события), кнопки `+ / −` меняют масштаб на
  30% за шаг; пределы 0.08–4× и плавный fit сохранены.
- **Полноценное встроенное руководство** (`Help`, `F1` / `?`):
  - новая первая категория **«Руководство» / «Guide»** с 8 статьями (RU/EN):
    быстрый старт «от модели до доказательства», полная шпаргалка по синтаксису
    Rea, редактор/диагностика/горячие клавиши, Model Graph и инспектор,
    State Space, Time Lab (Gillespie/ODE/ансамбль/фазовый портрет),
    доказательства (Verify/Certify/JSON/TCB) и частые проблемы;
  - статьи руководства визуально выделены, доступны из общего поиска и
    фильтра категорий; примеры можно вставлять в редактор одной кнопкой;
  - обновлены подзаголовок и placeholder поиска справки.
- **Один язык Rea**: убрано название «Rea 2» из интерфейса, справки, шаблонов,
  документации и релизных заметок — компактная запись (`model { } ;`, `@ rate`,
  сокращённые реакции/утверждения и т. д.) описана как синтаксис того же языка Rea.
- Проверка: Python — 71 passed, 1 skipped, 256 subtests; Rust — 40 passed
  (+1 сетевой ignored); `pnpm build`, release-сборка и smoke-тест exe успешны;
  колесо мыши и справка проверены в headless Chrome.
- Version bump 0.19.0, docs, packaged release.

## 0.18.1 — 2027-01-02

- **Аудит визуальных состояний (hover / active / focus)**:
  - единые плавные подсветки, «нажатое» состояние (`scale`/`brightness`) и
    focus-visible кольца для кнопок, вкладок, карточек, чипов, ссылок-кнопок,
    поиска, селектов, числовых полей и чекбоксов;
  - `color-scheme: dark` — нативные select-меню, спиннеры чисел, чекбоксы и
    скроллбары больше не светятся светлой темой; добавлен цвет выделения текста;
  - узлы **Model Graph** и **State Space** получили hover/pressed-подсветку
    (overlay + рамка), курсор `grab`/`pointer`/`grabbing`; пустой холст больше не
    показывает «хватающий» курсор.
- **Исправлены визуальные баги**:
  - тост больше не прячется под открытой справкой/центром обновлений
    (`z-index: 200`, анимация появления, `role=status`) — например, «Шаблон
    добавлен…» при открытом Help теперь виден;
  - Help / Update Center / модалка новой модели стали взаимоисключающими:
    открытие одного закрывает другое, `F1`/`?` корректно переключают справку;
  - при широких сохранённых боковых панелях и узком окне 1100 px центр больше не
    сжимается: ширина браузера ограничена `24vw`, инспектора — `28vw`;
  - боковые панели State Space и Time Lab ограничены относительно ширины центра
    (`38cqw` / `40cqw`) — графики остаются читаемыми даже при узком центре;
  - легенды ECharts траекторий и ансамбля сдвинуты правее подписи оси Y, чтобы
    не пересекаться с ней; зум-панель не перекрывает легенду.
- Проверка: headless Chrome, реальные hover/mousedown/click через CDP на
  1500×900 и 1100×700 (RU/EN, все панели, drawer’ы, модалки, широкие панели).
- Version bump 0.18.1, docs, packaged release.

## 0.18.0 — 2027-01-02

- **Компактный синтаксис Rea для скорости письма** (100% обратная
  совместимость; все 42 существующие модели не менялись; это всё тот же язык Rea):
  - `model Имя { ... }` как синоним `network`; необязательные `{ }` и `;`
    позволяют писать блок в C/Rust-стиле или всю модель в одну строку;
  - **сокращённые реакции**: `toB: A -> B @ 0.5;` без слова `reaction`;
    суффикс `@ r` задаёт rate (наряду с `[rate = r]`);
  - **сокращённые утверждения**: `invariant total: ...;`, `always safe: ...;`,
    `reachable other: ...;`, `deadlock-free;` и все остальные 29 видов `check`
    без слова `check`;
  - **именованные состояния** в `reachable` / `unreachable` / `unique-deadlock` /
    `converge`: `A = 1, C = 1` (порядок не важен, пропущенные виды = 0; в
    `converge` одиночное `A = 1` без скобок остаётся формулой, `(A = 1)` или
    несколько присваиваний — состояние);
  - **`scenario имя: ...`** — именованный `init` (имя показывается в Studio),
    `init:` с двоеточием и sweep `for k in a..b step s`;
  - **перенос строк** `\` в конце строки для длинных реакций/формул;
  - **программистские операторы** `&&`, `||`, `!` (не ломая `!=`), длинные
    стрелки `⟶`, `⟹`; висячие запятые в списках;
  - **синхронные парсеры**: Python-эталон (`rea_lang/parser.py`), сводный
    анализатор и полный модельный парсер Rust (`rea-engine`) понимают новый
    синтаксис; AST/Lean/сертификаты не изменились (сахар разворачивается в тот
    же AST, проверено сравнением AST и `certify` + `check-cert`).
- **Studio**:
  - Monaco подсвечивает `model`, `scenario`, `@`, `&&`, `||`, `!`, `\`-переносы
    и скобки; автодополнение ключевых слов обновлено;
  - в Rea Reference & Help добавлены 5 новых статей (RU/EN) по компактному
    синтаксису: `model`-блок, сокращения, переносы, именованные состояния,
    сценарии;
  - все шаблоны новых моделей (`switch`, `threshold`, `inhibitor`, `blank`)
    переведены на компактную запись Rea и проверяются Rust-парсером.
- **Тесты**: Python — 71 passed, 1 skipped, 256 subtests; Rust — 40 passed
  (+1 сетевой ignored), включая новые тесты парсеров Python/Rust на компактный
  синтаксис.
- Version bump 0.18.0, docs, packaged release.

## 0.17.0 — 2027-01-02

- **Единый зум для всех окон визуализации**:
  - общий компонент `ZoomPanel` (`+` / процент / `−` / fit / focus) используется в
    **Model Graph**, **State Space** и **Time Lab**;
  - **Model Graph**: readout масштаба (`135%`, `162%`, …), сброс к 100% кликом по
    проценту, fit, синхронизация с колесом, resize и double-click fit;
  - **Time Lab**: панель зума поверх графика для всех трёх режимов — траектории,
    ансамбль и фазовый портрет; `+`/`−`/сброс/fit, колесо мыши, перетаскивание
    для панорамы, двойной клик по графику — сброс;
  - фазовый портрет масштабируется по **обеим осям** одновременно; графики
    траекторий/ансамбля — по оси времени; readout показывает `100%`, `135%`,
    `182%` и т. д.;
  - легенды ECharts получили отступ справа под панель зума и слева под подпись
    оси Y, поэтому больше не перекрывают её.
- Исправлен расчёт процента зума ECharts (деление на 100) и проверены
  `+ / − / reset` для всех трёх графиков через headless Chrome.
- Version bump 0.17.0, docs, packaged release.

## 0.16.0 — 2027-01-01

- **Двуязычный интерфейс (RU / EN)**:
  - переключатель языка в topbar (`RU`/`EN`), выбор сохраняется в `localStorage`;
  - переведены все окна Studio: topbar, Workspace Explorer, Inspector, Model Graph,
    State Space, Proof Inspector (включая новые вкладки), Time Lab (все три режима),
    Центр обновлений, Rea Reference & Help, модалка новой модели, тосты, подсказки,
    оси и tooltip’ы ECharts-графиков;
  - английские версии всех 49 справочных статей (`referenceEn.ts`), категории,
    поиск, Monaco hover/completion и контекстная справка по `check`-видам;
  - `i18n.tsx` с контекстом, интерполяцией `{vars}` и русским fallback для
    отсутствующих ключей.
- **Улучшенный зум State Space**:
  - вертикальная панель масштаба: `+`, процент (`78%`, `135%`, …), `−`,
    сброс к 100%, fit и центрирование выбранного состояния;
  - более отзывчивое колесо (`wheelSensitivity: 0.32`), ограничения
    `minZoom=0.08` / `maxZoom=4`;
  - двойной клик по фону — вписать граф, двойной клик по состоянию — центрировать
    и приблизить; для Model Graph также добавлен double-click fit;
  - readout масштаба синхронизируется с колесом, кнопками и resize.
- **Средства доказательства**:
  - новая вкладка **«Проверка JSON»** в Proof Inspector: вставьте произвольный
    `rea-cert/1` (или подставьте результат Certify), выберите строгий режим
    (запрет `kernel-only`) и запустите независимый `check-cert`;
  - **экспорт сертификатов**: кнопки «Экспорт JSON» и «Экспорт Lean» сохраняют
    артефакты в `Downloads/ReaStudio-exports` с безопасными уникальными именами;
  - новые Tauri-команды `check_certificate_json` и `export_artifact`; Rust-тесты
    на принятие выданного сертификата, отклонение битого JSON, санитизацию имён
    и дедупликацию файлов.
- **Аудит всех окон и исправления**:
  - карточка результата `check-cert` больше не сжимается flex-контейнером до 2 px
    и автоматически прокручивается в видимую область;
  - Proof Inspector адаптируется к узкому окну: вкладки переносятся, список
    сертификатов становится горизонтальным, детали — на всю ширину;
  - на ширине 1100 px topbar вмещает переключатель языка (статус-pill скрывается
    заранее), вкладки нижней панели не переносятся, подсказка скрывается;
  - проверены RU/EN-состояния всех панелей, модалок и drawer’ов на 1500×900 и
    1100×700 (headless Chrome E2E-скриншоты).
- Rust-тесты: 36 passed (+1 сетевой ignored); Python: 65 passed, 1 skipped,
  256 subtests.
- Version bump 0.16.0, docs, packaged release.

## 0.15.0 — 2026-12-24

- **Time Lab 4.0 — три режима визуализации**:
  - **Траектории** — Gillespie step-lines + пунктирные ODE RK4, переключатель ODE,
    события, масштабирование колесом (dataZoom);
  - **Ансамбль** — до 200 независимых Gillespie-прогонов в Rust
    (`simulate_ensemble`): средние траектории всех видов, полоса **p10–p90** для
    выбранного вида, статистика финала `среднее ± σ`, `min–max`, deadlock-доля,
    среднее число событий/время и горизонт;
  - **Фазовый портрет** — концентрации двух выбранных видов друг против друга:
    путь Гиллеспи, ODE-кривая, точки `initial`/`final`.
- **Новый Rust API**: `EnsembleResult` / `EnsemblePoint` /
  `EnsembleSpeciesSummary`, `simulate_ensemble(source, steps, runs, seed)`,
  Tauri-команда `simulate_ensemble`, детерминированные seed’ы `seed+i`.
- **Дизайн и визуальные исправления**:
  - кнопка maximize панели теперь действительно **разворачивает** панель
    визуализации (раньше она увеличивала редактор и сжимала график);
  - Cytoscape-графы Model Graph и State Space получили `ResizeObserver`,
    пересчёт `fit` при изменении размеров и кнопки **+ / − / fit**; крошечные
    графы больше не растягиваются на 300% (cap масштаба);
  - панель Time Lab (скорости/события/статистика) стала resizable с сохранением
    ширины; добавлены подвкладки режимов и селекторы видов;
  - исправлен размер checkbox ODE (раньше наследовал ширину числового input);
  - вкладки нижней панели больше не переносятся на две строки; подсказка
    `species · reactions · claims` скрывается на узких окнах;
  - ECharts переведён на модульные импорты (`echarts/core` + Line/Scatter +
    Canvas): JS-бандл уменьшился с ~1.88 МБ до ~1.34 МБ;
  - исправлен `Ctrl/Cmd+S`: команда Monaco больше не замыкается на пустое
    начальное состояние (сохранение работает и в редакторе, и вне него);
  - числовые поля шагов/seed/прогонов приводятся к целым с ограничениями;
  - `Esc` закрывает модалку новой модели; версия в Центре обновлений больше не
    показывает устаревшее `0.6.0` до ответа backend.
- Rust-тесты: ансамбль сохраняет массу, детерминирован, сообщает deadlock-доли и
  финальную статистику; Tauri-команда `simulate_ensemble`.
- Version bump 0.15.0, docs, packaged release.

## 0.14.1 — 2026-12-24

- **Исправлен запуск установщика при обновлении из приложения** (os error 740):
  `rea-updater` теперь запускает NSIS setup и `msiexec` с повышением прав через
  `ShellExecuteExW` с verb `runas` (стандартный запрос UAC Windows) вместо
  обычного `CreateProcess`, который падал с `ERROR_ELEVATION_REQUIRED` для
  `perMachine`-установщика в `Program Files`.
- Отмена UAC возвращает понятное сообщение «Запрос прав администратора (UAC)
  отменён…» (код 1223) вместо системной ошибки 740.
- Корректное квотирование аргументов Windows для путей с пробелами и Unicode
  (MSI `/i "…\Rea Studio.msi" /passive /norestart`), тесты на квотирование.
- Одно-кликовое обновление `install_update_now` и ручной запуск скачанного
  установщика `launch_update_installer` теперь используют единый UAC-безопасный
  запуск.
- Version bump 0.14.1, docs, packaged release.

> Пользователям версии 0.14.0 нужно один раз вручную запустить
> `ReaStudio_0.14.1_x64-setup.exe` (или MSI): в 0.14.0 встроенный запуск
> установщика ещё не умеет запрашивать UAC. Начиная с 0.14.1 кнопка
> «Обновить сейчас» работает без ручного скачивания.

## 0.14.0 — 2026-12-24

- **ODE + Gillespie comparison в Time Lab**: Rust-движок `rea-engine` получил
  детерминированный mass-action ODE-интегратор (RK4) с учётом `rate`,
  `unless`/`when`, структурированный `OdeResult`/`OdePoint` и Tauri-команду
  `simulate_ode`.
- В Time Lab при запуске симуляции автоматически считается ODE-траектория на
  горизонте `max(2, 1.15·t_Gillespie)` и рисуется пунктиром поверх
  стохастических step-lines; добавлен переключатель **ODE**, badge `ODE RK4`,
  подсказки и масштабирование.
- Rust-тесты: сохранение массы в ODE, детерминированность, распад
  необратимой реакции, Tauri-команда `simulate_ode`.
- Version bump 0.14.0, docs, packaged release.

## 0.13.0 — 2026-12-24

- **Time Lab 2.0 — наглядная визуализация**: Rust-движок `rea-engine` теперь
  сам запускает Gillespie-симуляцию (комбинаторные propensity, ставки `rate`,
  `unless`/`when`, явные временные метки, seed) и возвращает структурированную
  трассу `SimulationResult`.
- В Studio: интерактивный график концентраций видов во времени на **ECharts**
  (step-lines, tooltip, legend, авто-resize), панель событий (шаг, реакция,
  состояние, время), badges `events / t / deadlock|steps limit / seed`,
  сохранение скорости и deadlock-статуса.
- Rust-парсер модели теперь читает `[rate = r]`; добавлены тесты
  детерминированной симуляции и достижения guard-deadlock.
- Version bump 0.13.0, docs, packaged release.

## 0.12.0 — 2026-12-24

- **State Space witnesses**: при выборе состояния Studio строит кратчайший путь
  от `initial` (BFS по рёбрам), подсвечивает его на Cytoscape и показывает
  последовательность реакций. Rust-движок возвращает явный цикл
  (`StateCycle { nodes, edges }`), Studio показывает его и умеет подсвечивать на
  графе кнопкой «Показать цикл».
- **Program Files installer**: NSIS-сетап переведён в `perMachine`
  (`bundle.windows.nsis.installMode`), установка идёт в `Program Files` и требует
  прав администратора/UAC; MSI также ставится system-wide. Для одно-кликового
  обновления из приложения UAC-запрос ожидаем.
- Version bump 0.12.0, docs, packaged release.

## 0.11.0 — 2026-12-24

- **One-click update on the fly**: кнопка «Обновить сейчас — скачать, установить и
  перезапустить» в центре обновлений. NSIS-установщик запускается в режиме
  `/P /UPDATE /R` (пассивная установка + автоперезапуск), приложение само
  закрывается через 1.8 с; для MSI — `/passive /norestart`. Ручное скачивание
  осталось как запасной вариант.
- **Новая модель из шаблона** (`+` в браузере или `Ctrl/Cmd+N`): выбор имени и
  шаблона (`switch`, `threshold`, `inhibitor`, `blank`), создание в
  `solutions/<Name>.rea`, автоматическое обновление workspace и открытие файла;
  Rust-валидация имени и тесты парсинга всех шаблонов.
- Version bump 0.11.0, docs, packaged release.

## 0.10.0 — 2026-12-24

- **Resizable workspace**: drag handles for the left browser, right inspector,
  editor/graph split and State Space side panel; sizes persist in
  `localStorage`; double-click resets, maximize button expands/collapses the
  graph/visualization panel.
- **Browser слева**: поиск моделей (`Ctrl/Cmd+P`), сворачиваемые группы с
  количеством, метаданные моделей (`species · reactions · claims`), кнопка
  обновления workspace, цветовые маркеры групп, пустые состояния.
- Topbar breadcrumbs (`group / file`), compact responsive topbar, improved
  panel chrome and hover/resize feedback.
- Rust `ModelFile` now carries parsed species/reaction/claim counters; test
  validates metadata of `examples/switch.rea`.
- Version bump 0.10.0, docs, packaged release.

## 0.9.0 — 2026-12-24

- **Proof Inspector 2.0**: per-claim status icons (verified / failed / stale /
  pending), parsed Lean module status list (`targetModules`, `moduleStatuses`),
  tabs **Результат / Сертификаты / TCB**.
- **Certificate Viewer**: Studio parses `rea-cert/1` from Certify, lists every
  claim certificate, shows kind/name/theorem/description, JSON payload and
  generated Lean code; independent `check-cert` status attached.
- **TCB / Trust panel**: Lean toolchain version, last Verify and check-cert
  results, axiom audit button (`scripts/check_axioms.py`) with output, and TCB
  explanation.
- Bridge exposes `certificateJson` and `axiom_audit`; tests cover structured
  verify report and certificate JSON round-trip.
- Version bump 0.9.0, docs, packaged release.

## 0.8.0 — 2026-12-24

- **State Space Explorer**: Rust `rea-engine` now parses full CRN models
  (species, multiple init scenarios, `init` sweeps, reactions, `unless`
  thresholds, `when` linear guards) and performs bounded BFS returning state
  graph, enabled reactions, deadlocks, cycles and truncation flag.
- Studio **State Space** tab: interactive Cytoscape state graph, state
  selection with concentrations/enabled reactions, deadlock list, cycle/cap
  badges, scenario selector and configurable cap.
- Validated Rust parser/BFS against all **42 project models** (examples,
  corpus, solutions) in integration tests.
- Version bump 0.8.0, docs, packaged release.

## 0.7.0 — 2026-12-24

- **In-app update center**: automatic GitHub Releases check on Studio startup,
  topbar "Updates" badge, release notes, asset list, one-click download into
  `Downloads`, and "Запустить установщик" (NSIS `.exe` / MSI via `msiexec`).
- New Rust crate `rea-updater` (semver comparison, asset classification and
  recommendation, safe file download, installer launch; tested against live
  GitHub Releases API).
- **Time Lab**: quick Gillespie preview via existing `rea_lang sim` with step
  count and seed controls, output trace panel.
- Version bump 0.7.0, updated docs, new packaged release.

## 0.6.0 — 2026-12-24

- **Rea Reference & Help** drawer in Studio (`F1` / `?` / кнопка Help):
  поиск по языку, формулам, всем 29 видам `check`, workflow, shortcuts и TCB;
  шаблоны вставляются в конец файла одной кнопкой.
- **Monaco intelligence**: контекстные автодополнения (keywords, check-шаблоны,
  species, реакции), hover-карточки по claim-видам и символам модели,
  inline-маркеры диагностики из `rea-engine`.
- Кликабельные диагностики в Inspector (переход к строке), контекстная справка
  по каждому утверждению из Proof Inspector и Inspector.
- First packaged GitHub release: Windows build Rea Studio + docs.

## 0.5.0 — 2026-12-24

- **Rea Studio skeleton** in `studio/`: Tauri 2 + Rust workspace + React/TypeScript +
  Monaco + Cytoscape desktop app reading real `.rea` models, live diagnostics/model
  inspector, interactive species–reaction graph, Lean `Verify` and `rea-cert/1`
  `Certify` actions.
- Rust crates: `rea-engine` (line parser/model summary), `rea-lsp` (tower-lsp
  foundation with diagnostics/hover), `rea-lean-bridge` (Lean/lake/Python bridge).
- Toolchain installed persistently under `D:\rea-tools` (Rust GNU, w64devkit,
  llvm-mingw/llvm-windres, Node/pnpm, elan/Lean), user PATH/env persisted,
  `studio/scripts/env.ps1` helper; `.cargo/config.toml` lld workaround for the
  Cyrillic repository path.
- Verified: `pnpm build`, `cargo test --workspace` (8 Rust tests incl. real Lean
  build), `pnpm tauri build --debug --no-bundle`, app launch smoke test.

## 0.4.0 — 2026-12-24

- Language readability pass: `//` and `/* ... */` comments, Unicode math aliases
  (`→ ≤ ≥ ≠ ∧ ∨ ¬ ⇒ × ·`), and whitespace-separated species lists; new parser
  regression tests.
- `README.md` gains the **Rea Studio** product vision: desktop research
  environment on Tauri 2 + Rust engine/LSP + React/TypeScript + Monaco,
  visualizations (model graph, state space, proof/certificate inspector, Time
  Lab for Gillespie/CTMC/ODE, synthesis/sweep lab, research notebook), data
  formats, roadmap, risks and success criteria.
- 66 Python tests; language and proof counts unchanged (42 networks, 45 Lean
  modules, 530 claims, 1127 theorems).

## 0.3.1 — 2026-12-24

- Audit hardening of the independent `rea-cert/1` checker: malformed payloads
  raise a clean `CheckError` instead of leaking Python exceptions; EG checking
  accepts a cycle found within the cap without requiring a fully exhausted
  graph; added malformed-certificate regression test.
- Semantics header documents temporal, fairness and rate-theory certificates.
- Re-verified full build, 1127 Lean theorems, axiom audit, all 42 `certify` +
  `check-cert` flows, 65 Python tests and native benchmark.

## 0.3.0 — 2026-12-24

- New `check lyapunov` certificates: linear non-increasing functions with
  `lin_nonincreasing`, `lin_nonincreasing_reachable`, and non-positive
  CTMC drift / ODE derivative under nonnegative rate laws
  (`rateDrift_lin_nonpos`, `odeLinDeriv_nonpos`, `ode_drift_nonpos_*`).
- New example `examples/lyapunov.rea`.
- Independent `rea-cert/1` checker (`check-cert`) and tests for all project
  documents; version 0.3.0.
- 42 verified networks, 45 Lean modules, 530 claims, 1127 Lean theorems,
  65 Python tests.

## 0.2.0 — 2026-12-24

Major Pass 2/3 milestone: temporal and fairness certificates, formal
CTMC/ODE zero-drift core, independent `rea-cert/1` checker.

### Language and proof engines
- General linear guards `when` and threshold inhibitors `unless S >= k`.
- Multiple `init` scenarios and bounded `init ... for k in a..b` sweeps.
- `rea-cert/1` JSON export (`rea certify`).
- Proof-carrying synthesis from a `candidate` reaction pool
  (`rea synthesize ... --verify`); solution `solutions/SynthThreshold.rea`.
- Temporal certificates: CTL `EF`/`EG`, LTL `Until`, LTL `Release`.
- Fairness certificates: weak fairness (`check fair`) and strong fairness
  (`check strong-fair`), with main and avoidance table ranks.
- Formal CTMC drift and ODE derivative for linear functionals; every
  `check invariant` emits `ode_drift_<name>` proving zero drift under any
  integer rate law.
- Native C core `rea-core 0.5` with `unless` thresholds and `when` guards.

### Verification and tooling
- Independent Python reference checker for `rea-cert/1`
  (`rea check-cert FILE.json`); it imports nothing from the generator and
  re-checks certificate payloads from the JSON semantics.
- 41 verified networks (16 examples, 24 corpus networks, 1 synthesized),
  44 Lean modules, 526 claims, 1118 generated Lean theorems, 0 `sorryAx`.
- 64 Python tests (including native cross-validation and checker tests).
- CI workflow template `ci/ci.yml.example` covering Lean build, axiom audit,
  certificate checker and integration tests.

## 0.1.0
- Initial Rea workbench: CRN DSL, Lean semantics, invariants, siphons, traps,
  linear/table rankings, reachability/unreachability, bounded exploration,
  native C core and corpus.
