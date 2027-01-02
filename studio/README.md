# Rea Studio

**Rea Studio** — визуальная proof-carrying CRN-лаборатория вокруг языка Rea и Lean 4.
Этот каталог — рабочий костяк продукта: Tauri 2 + Rust + React/TypeScript + Monaco +
Cytoscape, с реальным разбором `.rea`, графом модели, инспектором и запуском
верификации через существующий Lean/Python-пайплайн.

## Что уже работает

- **Workspace Explorer** читает реальные модели из `../examples`, `../corpus`,
  `../solutions` (42 сети): поиск (`Ctrl/Cmd+P`), сворачиваемые группы со
  счётчиками, метаданные `species · reactions · claims`, кнопка обновления
  списка, цветовые маркеры групп. Меню файла (`⋯` при наведении/выборе или
  правый клик): «Открыть», «Дублировать в solutions», для `solutions/` —
  «Переименовать» и «Удалить»; `examples/` и `corpus/` защищены от изменения.
  Несохранённые изменения не теряются: при переходе к другому файлу Studio
  спрашивает «Сохранить и открыть / Не сохранять / Отмена», а создание новой
  модели сначала сохраняет текущую.
- **Resizable layout**: перетаскиваемые разделители для браузера, инспектора,
  границы редактор/визуализация, панели состояния и боковой панели Time Lab;
  размеры сохраняются в `localStorage`, двойной клик сбрасывает, кнопка maximize
  разворачивает панель визуализации (редактор занимает 25%). На узких окнах
  ширины адаптивно ограничиваются (`24vw`/`28vw`), а панели состояния и Time Lab
  сжимаются относительно центра (`38cqw`/`40cqw`), чтобы графики не пропадали.
- **Визуальные состояния**: единые hover / active / focus-visible для кнопок,
  вкладок, карточек, полей и селектов; тёмная цветовая схема нативных контролов;
  hover/pressed-подсветка узлов Cytoscape; тосты отображаются поверх drawer’ов,
  а Help / Update Center / новая модель взаимоисключающи.
- **Breadcrumbs** в верхней панели (`group / file`) и адаптивный topbar.
- **Двуязычный интерфейс RU / EN**: кнопка `RU`/`EN` в topbar (выбор сохраняется
  в `localStorage`); переведены все панели, тосты, подсказки, модалки, графики,
  справочник (49 статей с английскими override’ами), Monaco hover/completion и
  контекстная справка. Словарь — `src/i18n.tsx`, английская справка —
  `src/referenceEn.ts`.
- **Monaco Editor** с подсветкой языка Rea, комментариями `#`/`//`/`/* */`,
  Unicode-алиасами (`→ ≤ ≥ ∧ ∨ ¬`), компактным синтаксисом (`model`, `scenario`,
  `@`, `&& || !`, `\`-переносы) и сохранением по `Ctrl/Cmd+S` (работает и вне
  редактора).
- **Компактный синтаксис Rea** (это всё тот же язык Rea): `model Name { ... ; }`,
  реакции без `reaction` и с `@ rate`, утверждения без `check`, именованные
  состояния, `scenario имя: ...`, `for ... step`, переносы строк. Python-парсер
  и оба Rust-парсера (`analyze_source`, `parse_model`) синхронизированы; старые
  42 модели работают без изменений. Шаблоны новых моделей создаются уже в
  компактной записи. В Model Graph и State Space колесо мыши зумит быстро
  (`wheelSensitivity 4.5`, ≈+23% за щелчок), кнопки `+ / −` меняют масштаб на
  30% за шаг. Маленькие графы состояний (≤ 8 вершин) не сжимаются авто-fit’ом
  ниже 100%, у узлов 28 px и подписи 10 px; на сильном отдалении мелкие подписи
  скрываются через `min-zoomed-font-size`.
- **Rust `rea-engine`**: лёгкий парсер/модель-саммари (network, species, init,
  reactions/candidates, claims, diagnostics) — основа для LSP и визуализаций.
- **Model Graph**: интерактивный species–reaction гиперграф на Cytoscape
  (виды, реакции, candidate-реакции, reactant/product-связи); единая панель зума
  `+ / % / − / fit` (readout, сброс к 100% кликом по проценту), авто-resize,
  double-click fit и ограничение автозума для маленьких графов.
- **Inspector**: виды, реакции, условия `unless`/`when`, ставки, утверждения и
  диагностики в реальном времени; кликабельные диагностики переводят редактор
  к нужной строке.
- **Rea Reference & Help (`F1` / `?` / кнопка Help)**: встроенное руководство
  (категория **«Руководство»**: быстрый старт, полная шпаргалка по синтаксису,
  редактор и диагностика, Model Graph, State Space, Time Lab, доказательства,
  частые проблемы) + поисковая справка по языку, формулам, всем 29 видам `check`,
  workflow, горячим клавишам и TCB (RU/EN); у каждого шаблона есть кнопка
  «Вставить». Контекстная справка `?` открывается у каждого утверждения.
- **Monaco Intelligence**: автодополнение keywords/check-шаблонов/видов/реакций,
  hover-карточки по claim-видам и символам модели, inline-маркеры диагностики.
- **Proof Inspector 2.1**: кнопка **Verify** запускает Lean и возвращает
  структурированный отчёт (целевые модули, статусы модулей, время); кнопка
  **Certify** экспортирует `rea-cert/1`, прогоняет независимый `check-cert` и
  разбирает JSON. У каждого утверждения есть статус (verified / failed / stale /
  pending) и контекстный `?`; вкладки **Результат / Сертификаты / Проверка JSON /
  TCB**:
  - **Сертификаты** — список сертификатов, theorem, description, payload JSON,
    сгенерированный Lean-код и кнопки **Экспорт JSON / Экспорт Lean**
    (`Downloads/ReaStudio-exports`);
  - **Проверка JSON** — вставьте произвольный `rea-cert/1`, включите строгий режим
    (запрет `kernel-only`) и проверьте независимым `check-cert`; результат
    автоматически прокручивается в видимую область;
  - **TCB / Доверие** — версия Lean, результаты Verify/check-cert, кнопка аудита
    аксиом (`scripts/check_axioms.py`) и объяснение границы доверия.
- **Центр обновлений**: при запуске Studio автоматически проверяет
  `GitHub Releases` (`DaHataaa/rea-lab`), показывает badge `Update vX.Y.Z`,
  заметки релиза и ассеты. Кнопка **«Обновить сейчас»** скачивает и запускает
  установщик на лету: NSIS — `/P /UPDATE /R` (пассивная установка +
  автоперезапуск после выхода Studio), MSI — `/passive /norestart`. Ручное
  скачивание в `Downloads` осталось запасным вариантом.
- **Новая модель из шаблона**: кнопка `+` в браузере или `Ctrl/Cmd+N` —
  выбор имени и шаблона (`switch`, `threshold`, `inhibitor`, `blank`), файл
  создаётся в `solutions/` и сразу открывается.
- **Time Lab 4.0**: три визуальных режима на ECharts (модульные импорты,
  Line + Scatter + Canvas):
  - **Траектории** — Gillespie (комбинаторные propensity, `rate`,
    `unless`/`when`, seed, метки времени) + детерминированный mass-action ODE
    (RK4), переключатель ODE, панель событий, dataZoom колесом;
  - **Ансамбль** — до 200 независимых прогонов в Rust (`simulate_ensemble`):
    средние линии всех видов, полоса **p10–p90** для выбранного вида,
    статистика `среднее ± σ`, `min–max`, deadlock-доля, средние события/время,
    горизонт; выбор вида кликом в боковой панели или селектором;
  - **Фазовый портрет** — концентрации двух видов друг друга: путь
    Гиллеспи, ODE-кривая, маркеры `initial`/`final`, выбор осей X/Y.
  Во всех трёх режимах поверх графика доступна панель зума `+ / % / − / fit`:
  колесо мыши — масштаб, перетаскивание — панорама, клик по проценту или двойной
  клик по графику — сброс; фазовый портрет зумится по обеим осям.
  Боковая панель (скорости/события/статистика) resizable и сохраняет ширину.
- **State Space Explorer**: Rust-движок `rea-engine` полностью разбирает модель
  (виды, несколько `init`, sweep, `reaction`, `unless`, `when`) и выполняет BFS;
  вкладка показывает интерактивный граф состояний (Cytoscape), выбранное
  состояние с концентрациями и включёнными реакциями, список тупиков, наличие
  циклов, флаг достижения `cap` и выбор сценария. При выборе состояния
  подсвечивается кратчайший путь от `initial` с последовательностью реакций;
  для цикла движок возвращает явный `StateCycle { nodes, edges }`, который можно
  показать/подсветить на графе. **Зум**: единая панель `+ / % / − / fit / focus`
  (как в Model Graph и Time Lab), сброс к 100% кликом по проценту, колесо 0.32,
  пределы 0.08–4×, двойной клик по фону — fit, по состоянию — центрировать и
  приблизить. Все 42 модели проекта проверяются Rust-интеграционным тестом.
- **`rea-lsp`**: минимальный LSP-сервер на Rust (`tower-lsp`) с диагностикой,
  hover-сводками и full-sync; общий язык для Studio и будущего VS Code extension.
- **`rea-lean-bridge`**: мост к Lean/lake и Python-эталону с фиксацией времени,
  stdout/stderr и стабильными относительными путями в сгенерированных Lean-файлах.
- **State Space Explorer** (BFS, witness-пути/циклы, zoom/fit) и **Time Lab**
  (Gillespie + ODE RK4, ансамбль p10–p90, фазовый портрет) уже работают;
  следующие итерации добавят CTMC, heatmap sweep’ов, SCC-разбиение и
  сохранение экспериментов.

## Структура

```text
studio/
├── Cargo.toml                 # Rust workspace
├── pnpm-workspace.yaml
├── crates/
│   ├── rea-engine/            # парсер/модель-саммари (база для LSP/анализа)
│   ├── rea-lean-bridge/       # Lean/Python verification bridge
│   ├── rea-lsp/               # Language Server (tower-lsp)
│   └── rea-updater/           # GitHub Releases check / download / installer
├── packages/
│   └── protocol/              # общие TypeScript-типы протокола
├── apps/
│   └── studio/
│       ├── src/               # React + TypeScript + Monaco + Cytoscape
│       └── src-tauri/         # Tauri 2 команды и окно приложения
├── scripts/env.ps1            # окружение инструментов для текущей сессии
└── README.md
```

## Установленные инструменты (эта машина)

Всё установлено в постоянные ASCII-пути, чтобы GNU-линкеры не ломались на
кириллице в пути проекта:

| Инструмент | Путь / версия |
|---|---|
| Rust (rustup, GNU target) | `D:\rea-tools\rustup`, `D:\rea-tools\cargo` — rustc 1.100.1 |
| MinGW GCC | `D:\rea-tools\w64devkit` — GCC 16.2.0 (добавлен `libgcc_eh.a` для Rust) |
| LLVM lld / llvm-windres | `D:\rea-tools\llvm-mingw`; `D:\rea-tools\rc-bin\windres.exe` |
| Node.js / pnpm | `D:\rea-tools\node` — Node v22.24.0, pnpm 12.30.1 |
| elan / Lean 4.37.1 | `D:\rea-tools\elan` |
| Python | системный Python 3.13.16 |

Пользовательские переменные окружения (сохраняются между сессиями):
`RUSTUP_HOME=D:\rea-tools\rustup`, `CARGO_HOME=D:\rea-tools\cargo`,
`CARGO_TARGET_DIR=D:\rea-target`, `ELAN_HOME=D:\rea-tools\elan`, а также
`PATH` с `rc-bin`, `w64devkit`, `llvm-mingw`, `cargo`, `node`, `elan`.

Если текущий терминал был открыт до установки, выполните:

```powershell
cd studio
. .\scripts\env.ps1
```

Причина локального workaround: путь репозитория содержит кириллицу; GNU `ld`
и `windres` из w64devkit не любят не-ASCII пути. Поэтому:
- Rust-цель `x86_64-pc-windows-gnu` + `rustflags = ["-C", "link-arg=-fuse-ld=lld"]`
  в `studio/.cargo/config.toml`;
- `windres` берётся из `D:\rea-tools\rc-bin` (LLVM-совместимый, UTF-8);
- `CARGO_TARGET_DIR=D:\rea-target` (ASCII);
- на обычной Windows с MSVC Build Tools всё это не требуется — стандартный
  `rustup` MSVC-профиль и `pnpm tauri dev` работают из коробки.

## Команды

```powershell
cd studio
. .\scripts\env.ps1

pnpm install
pnpm build                    # TypeScript + Vite production build
pnpm tauri dev                # запуск desktop-приложения (Vite + Rust)
pnpm tauri build --debug --no-bundle   # собрать exe без установщика
pnpm tauri build              # release + установщик (MSI/NSIS на Windows)

# горячие клавиши в приложении:
#   Ctrl/Cmd+S — сохранить модель
#   Ctrl/Cmd+P — фокус в поиск моделей слева
#   Ctrl/Cmd+N — новая модель из шаблона
#   F1 или ?   — Rea Reference & Help (поиск, шаблоны, контекстная справка)
#   Esc        — закрыть справку/обновления
#   перетаскивание разделителей — менять ширину/высоту панелей,
#   двойной клик по разделителю — сбросить размер

cargo check --workspace
cargo test --workspace        # engine + bridge + LSP + Tauri bridge tests
cargo run -p rea-lsp          # LSP-сервер (stdio)
```

Проверенный результат на этой машине:

- `pnpm build` — успешно, `dist/` собирается;
- `cargo test --workspace` - 41 тест Rust (engine unit + 42-модельный integration,
  парсеры Python/Rust, Gillespie + ODE RK4 + ансамбль, bridge, LSP, updater,
  включая UAC-запуск через `ShellExecuteExW`/`runas` и квотирование
  Windows-аргументов, Tauri-команды, реальный Lean build, `certify_model`,
  `check_certificate_json`, `export_artifact`, `explore_state_space`,
  `simulate_trace`, `simulate_ensemble`, `simulate_ode`, file-browser команды
  `rename_model`/`delete_model`/`duplicate_model` и шаблоны новых моделей;
  1 сетевой тест ignored);
- UI-аудит: RU/EN-скриншоты всех панелей, Proof Inspector (4 вкладки), Help,
  Update Center, модалки новой модели на 1500×900 и 1100×700 (headless Chrome);
- `pnpm tauri build --debug --no-bundle` — собран `D:\rea-target\debug\studio.exe`;
- приложение запускается и остаётся работать (проверено запуском на 6 секунд);
- `rea-updater` живой тест GitHub Releases API - `latest_version=0.8.0`,
  рекомендованный ассет - NSIS setup `.exe`;
- `cargo test --workspace` покрывает engine, bridge, LSP, updater и Tauri-команды
  (включая `verify_model("examples/switch.rea")` и `run_simulation_preview`).

## Релиз 0.20.0

Актуальный упакованный релиз опубликован на GitHub:
**https://github.com/DaHataaa/rea-lab/releases/tag/v0.20.0**

Артефакты Windows x64:

- `ReaStudio_0.20.0_x64_en-US.msi` — MSI-установщик (system-wide);
- `ReaStudio_0.20.0_x64-setup.exe` — NSIS `perMachine` (установка в `Program Files`, требует UAC/администратора; используется для обновления в один клик);
- `ReaStudio_0.20.0_windows_x64_portable.zip` — portable `ReaStudio.exe` + README.

> Установщики `perMachine` ставят приложение в `Program Files`; при установке и
> одно-кликовом обновлении Windows запросит права администратора (UAC).
> Начиная с 0.14.1 запуск установщика из Studio идёт через `ShellExecuteExW` с
> verb `runas`, поэтому UAC-запрос появляется корректно. Пользователям 0.14.0
> нужно один раз вручную установить 0.14.1+.

В приложении работает **Центр обновлений**: автопроверка GitHub Releases при
запуске, badge `Update vX.Y.Z`, скачивание установщика в `Downloads` и запуск
установщика из Studio без ручного скачивания с GitHub.

## Следующие шаги

1. **`rea-lsp`**: полноценные span-диагностики, completion, semantic tokens,
   format, go-to-definition; подключение в Studio вместо локального `analyze_model`.
2. **`rea-engine`**: портировать BFS/SCC/циклы/тупики/замкнутые множества и
   симуляцию Gillespie; отдавать события в UI.
3. **State Space и Time Lab**: SCC-разбиение и метрики графа, CTMC-траектории,
   heatmap sweep’ов и сохранение экспериментов/прогонов.
4. **Proof Inspector++**: разбор вывода Lean по утверждениям, кэш и очередь
   верификации, импорт сертификатов из файла, история проверок.
5. **Synthesis / sweep lab** и ноутбуки; подключение `rea-lsp` к редактору.
