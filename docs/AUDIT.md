# itsnotes — Wave 0 Recon & Audit

**Дата:** 2027-01-02 · **Scope:** Recon & Audit (Wave 0) · **Статус:** ✅ завершён · **Ветка:** `main` (локальная)

Документ фиксирует снимок текущего состояния проекта и находки P0–P3. Читается **перед планированием** каждой волны (P0–P3, waves 1–5). Источник истины кодовой базы — `package.json`, `README.md`, `docs/IDEAS.md`, `docs/ROADMAP.md`.

---

## 1. Карта текущего состояния

**Стек:** Preact + TypeScript, esbuild, vitest (2529 тестов в 114 файлах, по README — 387 тестовых файлов по статистике, без `node_modules` сверить), Electron (Windows), Capacitor Android, один офлайн-HTML (`dist/itsnotes.html` ≈ 1,78 МБ), `.md` — источник истины. CI: typecheck + i18n-check + test + build + e2e.

**Модули (`src/`):**
- `core/` — ядро без DOM (~200 файлов): `blocks.ts`, `md.ts`, `render.ts`, `store.ts`, `dbModel.ts` (v2), `dbUi.ts` (адаптер), `db.ts` (legacy), `search.ts`/`searchWorker.ts`, `highlight.ts`/`highlightWorker.ts`, `sync.ts`/`syncMerge.ts`/`syncAdapter.ts`/`webdav.ts`/`threeWayMerge.ts`, `graph.ts`, `rag.ts`, `mcp.ts`/`mcpServer.ts`, `ai.ts`/`aiEdit.ts`, `pluginHost.ts`/`pluginSandbox.ts`/`pluginExtensions.ts`/`pluginLoader.ts`, `skills.ts` (test-only), `assistantChecks.ts` (test-only), `automationRules.ts` (test-only), `motion.ts`, `sketch.ts`, `importers.ts`/`exporters.ts`/`publish.ts`/`standalone.ts`, `i18nAuto.ts` (2 466 строк, **без тестов**), и др.
- `components/` — Preact (~50 файлов): `BlockEditor.tsx` (~4 287 строк, 0 тестов), `app.tsx` (~2 665 строк, 0 тестов), `SketchCanvas.tsx` (~2 383, 0 тестов), `DatabaseBlock.tsx` (~1 592, 0 тестов), `ToolsDialog.tsx`, `SettingsDialog.tsx`, `Sidebar.tsx`, `Dock.tsx`, `SearchDialog.tsx`, `CommandPalette.tsx`, `Modal.tsx` (shared), `usePresence.ts`, `Lazy.tsx` (4 диалога) и др.
- `styles/` — `app.css` (~10 582 строки, ~12 186 строк), `tokens.css` (203 строки).
- `electron/` (main.cjs ~800 строк, preload.cjs, security.cjs), `android/` (Capacitor + SAF), `scripts/check-i18n.mjs`, `e2e/` (Playwright: smoke + axe + visual opt-in), `.github/workflows/{ci,release}.yml`.

**Паттерны (текущие):** стор как `store.ts` + `idbLocalStore.ts` (IndexedDB с миграцией из localStorage); DI-\u00a0поверх API IPC (Electron); `Modal` как общий диалог (`core/modal.ts` modalTrapIndex — фактически не используется в `.tsx`); i18n через `tr()` + `AUTO_EN` (source-as-key, 2433+ строк RU/EN) + `i18n-keep` для данных.

### Действующие законы
- Офлайн-first, один HTML, `.md` — канонический. Лицензия MIT.
- `prefers-reduced-motion` — есть 13 блоков + catch-all в app.css; анимации через `transform`/`opacity`/`clip-path`.
- i18n checked локально `npm run i18n:check --max=0` — 0 находок.

---

## 2. Находки P0–P3

### P0 — действующие блокеры

| # | Находка | Файл:строки | Статус |
|---|---|---|---|
| P0-1 | **Три слоя БД**: `db.ts` (legacy) + `dbModel.ts` (v2) + `dbUi.ts` (адаптер) — дубли имён `addRow`/`updateCell` с разными сигнатурами; потребители импортируют всё одновременно (`BlockEditor.tsx:58-59`, `DatabaseBlock.tsx:4-5`, `render.ts:3`, `dbLinks.ts:1-2`) | `db.ts:442/451`, `dbUi.ts:1028/1038, 1741-1771` | ❌ не решено |
| P0-2 | **Release pipeline публиковался без артефактов** — Android `continue-on-error: true` + `download-artifact` с continue-on-error + `fail_on_unmatched_files: false` | `.github/workflows/release.yml:75,119,133` | ❌ не решено |
| P0-3 | **Ранние hand-rolled dialogs**: `ToolsDialog`, `GlobalReplaceDialog` — без shared-`useModal` (нет Escape/scroll-lock/inert), нарушая формат модальных слоёв | `ToolsDialog.tsx:163-214`, `GlobalReplaceDialog.tsx:104-160`, `Modal.tsx:166-357` | ❌ не решено |
| P0-4 | **Tablist-компоненты без клавиатурной навигации** (APG): SettingsDialog/TabsBar/Dock/DatabaseBlock/CommandPalette/SearchDialog/ContextMenu | `SettingsDialog.tsx:433-441`, `TabsBar.tsx:192-224`, `Dock.tsx:602-654`, `DatabaseBlock.tsx:1408-1418`, `CommandPalette.tsx:148-155`, `SearchDialog.tsx:412-425`, `ContextMenu.tsx:39-64` | ❌ не решено |

### P1 — крупный техдолг и риски

| # | Находка | Файл:строки | Статус |
|---|---|---|---|
| P1-1 | **Мёртвые подсистемы с зелёными тестами (~2 800 строк)**: `skills.ts`, `assistantChecks.ts`, `automationRules.ts` — импортируются только их `*.test.ts` | `src/core/skills.ts` (403), `assistantChecks.ts` (1199), `automationRules.ts` (1227) | ❌ не решено |
| P1-2 | **Покрытие**: компоненты и app.tsx — 0 тестов; `i18nAuto.ts` (2466 строк) — 0 тестов; 10 core-модулей без теста (`i18nAuto.ts`, `syncMerge.ts`, `types.ts`, `pageIcons.ts`, `recent.ts`, `modal.ts`, `dbLinks.ts`, `history.ts`, `tagColor.ts`, `ids.ts`); 7 orphan-тестов (`attachmentAssets`, `blockDelete`, `designTokens`, `links`, `roundtrip`, `tagsBlock`, `uiIntegration` — без counterpart-файла) | `src/components/*`, `src/core/*` | ❌ не решено |
| P1-3 | **Дублирующие синхронизации**: `sync.ts` (live WebDAV) vs `syncAdapter.ts` (pure abstraction) vs `syncMerge.ts` — одинаковые хэш-функции (djb2 `h=5381;h=((h*33)^c)>>>0`), дубли загрузки состояния, обратная зависимость `syncAdapter → sync.ts` | `sync.ts:96`, `syncAdapter.ts:20`, `sync.ts:77/88`, `syncMerge.ts:42/89/15` | ❌ не решено |
| P1-4 | **Electron симлинки/junction обход vault**: `resolveInsideRoot` — чисто лексический путь, без `realpath` → выход за пределы vault (симлинк/junction) | `electron/security.cjs:73-111` | ❌ не решено |
| P1-5 | **Android allowBackup** + **широкий FileProvider** + **JS-инъекция через строку** + **plaintext secrets fallback без события** | `AndroidManifest.xml:5`, `file_paths.xml:2-5`, `MainActivity.java:137-153`, `electron/main.cjs:58 line 580→main.cjs:589,636` | ❌ не решено |
| P1-6 | **`sw.js` генерируется build-ом, но нигде не регистрируется** — PWA-офлайн не работает; manifest содержит только `"sizes any"` без PNG 192/512 | `build.mjs:86`, `src/manifest.webmanifest`, `sw.js` (в dist) | ❌ не решено |
| P1-7 | **Release-джоба не гоняет тесты/typecheck/e2e**; **web-job e2e не гоняет i18n/typecheck**; `visual.e2e.ts` skip на ubuntu (только win32) | `release.yml:49-70`, `ci.yml:37-50` | ❌ не решено |
| P1-8 | **Release pipeline не проверяет Android артефакт**: `assembleDebug` не release, `|| true` на sdkmanager, debug APK не подписан | `release.yml:92,95-100` | ❌ не решено |
| P1-9 | **Монолитные файлы**: `app.tsx` (~2 365 строк `App()` + ~650 строк JSX хвоста), `BlockEditor.tsx` (~2 950 строк функции + ~1 145 строк return), `paletteCommands` (~197 строк), `blockMenuItems` (~242), `CodeBlock` (~240) | `app.tsx:315-2665`, `BlockEditor.tsx:1336-4287`, `app.tsx:1775-1971`, `BlockEditor.tsx:2836-3077` | ❌ не решено |

### P2 — улучшения и техдолг

| # | Находка | Файл:строки | Статус |
|---|---|---|---|
| P2-1 | **Дублирующие валидаторы/хелперы**: `isContentUri` (regex vs type guard), `parsePropertyFilters` vs `parsePropertyFilterInput`, `parseManifest` vs `normalizeSandboxManifest`, `plugins.ts` vs `pluginHost.ts` — двойная валидация | `platform.ts:105`, `safAdapter.ts:176`, `search.ts:63`, `searchUi.ts:97`, `pluginHost.ts:59`, `pluginSandbox.ts:322` | ❌ |
| P2-2 | **Нейминг**: 7 page-hit типов, 4 verbs для «найти страницу», 6 escape-хелперов, 7 date-formatters, 20+ `normalize*`, 10+ копий `try { JSON.parse(localStorage) } catch` | `search.ts`, `ranking.ts:63`, `wiki.ts:121`, `render.ts:23`, `diff.ts:149`, `findreplace.ts:47`, … | ❌ |
| P2-3 | **Конкурирующие copywriter-фазы**: `Основные` vs `Общие` (одна секция Settings, 2 названия), `страница` vs `заметка`, `Создать` vs `Добавить`, `Удалить` vs `Убрать`, «новый создать {0}» (битые ключи) — RU падает в EN | `SettingsDialog.tsx:64`, `i18nAuto.ts:201`, `settingsSearch.ts:57`, `i18nAuto.ts:2080`, `app.tsx:1439/1525/1796/1958-1959` | ❌ |
| P2-4 | **Motion-система**: `withViewTransition` в `app.tsx` вручную дублирует `startViewTransitionSafe` из `core/motion.ts`; tokens.css vs motion.ts (FLIP_DURATION_MS=180…) без единой точки правды; FLIP только в TabsBar; Presence только в Toasts; один ad-hoc keyframe (`AiPanel.tsx:200-234`) | `app.tsx:297-313, 1157,1210,1218,1232,2275,2285`, `motion.ts:599-705`, `app.tsx:297-313` | ❌ |
| P2-5 | **`app.css` raw px**: 714 строк raw spacing (padding 350, gap 275, margin 56) против 22 использований `var(--hn-sp-*)`; 46 `@media`, 13 блоков reduced-motion; 22 файла используют токены, 1700+ строк CSS — нет | `styles/app.css` (46 @media, 714 raw px), `ToolsDialog.tsx` (42 inline px), `standalone.ts` (35), `ai.ts` (31) | ❌ |
| P2-6 | **i18n-gaps**: `'Без названия'` хардкод вне i18n (`publish.ts:912`, `app.tsx:1439/1525/1958-1959`), MCP JSON-schema descriptions + ошибки как `i18n-keep` (19 мест в `mcpServer.ts`) | `i18nAuto.ts`, `publish.ts:912`, `mcpServer.ts` | ❌ |
| P2-7 | **Workers на каждый запрос**: search + highlight строят новый `Blob Worker` на каждую клавишу + ~2500 мс timeout → синхронный fallback в main; двойная имплементация токенизации | `searchWorker.ts:157-176`, `highlightWorker.ts:42-78` | ❌ |
| P2-8 | **Eager-компоненты**: `BlockEditor`, `SketchCanvas`, `DatabaseBlock`, `AiPanel`, `Dock` импортируются в главном бандле, `Lazy.tsx` — только для 4 диалогов; esbuild не делает splitting (один IIFE) | `Lazy.tsx`, `build.mjs:21-30`, `app.tsx:38-46/170` | ❌ |
| P2-9 | **Electron CSP**: `connect-src http: https:` + `img-src http: https:` + `frame-src http: https:` — широкие; нет `setPermissionRequestHandler` (camera/mic/clipboard) | `build.mjs:46-57`, `main.cjs:176-260` | ❌ |
| P2-10 | **Android `versionCode/versionName`** не синхронизированы с `package.json` (0.1.0) — `app/build.gradle:16-17` (versionCode 1, versionName "1.0") | `android/app/build.gradle` | ❌ |

### P3 — полировка

| # | Находка | Файл:строки | Статус |
|---|---|---|---|
| P3-1 | **Мёртвые экспорты** (~234 из ~670, 177 test-only): `dbModel.ts` `FORMULA_SUGGESTIONS`/`inferCsvColumnType`/`csvEscapeValue`, `db.ts` `DbGroup`, `store.ts` `createLocalStore`/`DEMO_TITLE`/`demoMarkdown`, `render.ts` `RenderPageOptions`, `updater.ts` все exports (`GITHUB_REPO`, …), `exporters.ts` `ExportFile`/… | `dbModel.ts:1383/1735/1831`, `db.ts`, `store.ts:169/174/176`, `render.ts`, `exporters.ts:275`, `updater.ts` | ❌ |
| P3-2 | **Три конкурирующих пути HTML-рендера**: `export.ts pageToHtml` (browser), `exporters.ts exportHtmlDocument` (vault/standalone/EPUB), `publish.ts` (static site), `standalone.ts exportStandaloneHtml` — без единой функции «страница → HTML» | `export.ts:39`, `exporters.ts:275`, `standalone.ts:117`, `publish.ts` | ❌ |
| P3-3 | **Паттерн именования** — исправлено: `canvas2.ts` → `canvasCore.ts`, `merge3.ts` → `threeWayMerge.ts`, `plugins2.ts` → `pluginHost.ts`, `db2.ts` → `dbModel.ts`, `db2ui.ts` → `dbUi.ts`; конвенции — `docs/NAMING.md` | `src/core/*`, `docs/NAMING.md` | ✅ |
| P3-4 | **Инструменты**: нет ESLint/Prettier; `tsconfig` не включает `electron/`/`scripts/`/`e2e/`; нет `engines` в package.json; `verify` не включает e2e; нет CI-visual-regression (win32 snapshots) | `tsconfig.json:14`, `package.json:22`, `.github/workflows/ci.yml:37-50` | ❌ |
| P3-5 | **`i18nAuto.ts` generated-файл** (2466 строк) живёт в `src/core` рядом с рукописными — лучше вынести в `src/generated/` + скрипт генерации | `src/core/i18nAuto.ts` | ❌ |

---

## 3. Топ-5 «больных мест» (макс. эффект при переработке)

1. **P0-4 — клавиатура в списках и табах** — 2–4 дня, видимый эффект для всех пользователей с клавиатурой/скринридерами, минимум кода.
2. **P0-1/P0-3/P0-2 — архитектурный контур**: (а) заменить hand-rolled диалоги на shared `useModal` (3–5 дней), (б) разрулить release-pipeline (1–2 дня), (в) унифицировать слоты БД (L, серия PR).
3. **P1-2 — покрытие**: тесты для `app.tsx`/`BlockEditor.tsx`/`SketchCanvas.tsx` (компоненты с 0 тестами) + `i18nAuto.ts` — 1–2 недели, дают фундамент под Wave 1.
4. **P1-4/P1-5 — безопасность Electron/Android**: `realpath` в `resolveInsideRoot`, `allowBackup=false`, `external-path` ограничение, `setPermissionRequestHandler` — 2–4 дня, закрывают риск утечки.
5. **P1-1 — мертвые подсистемы**: либо включить skills/assistantChecks/automationRules в UI, либо удалить вместе с тестами (M, 1–2 дня).

---

## 4. Критерии приёмки Wave 0 ✅

- [x] Прочитан `AGENTS.md` (отсутствует — в репо), `README.md`, `docs/IDEAS.md`, `docs/ROADMAP.md`, `package.json`, `ci.yml`, `release.yml`, `build.mjs`, `tsconfig.json`
- [x] Карта текущего состояния (модули/паттерны/долги) — раздел 1
- [x] Находки с приоритетами P0–P3 — раздел 2
- [x] Топ-5 болевых точек — раздел 3
- [x] Аудит выполнен четырьмя агентами (ядро, UI, сборка/платформы, референсы) + верификация Spot-check

**Ожидаемый результат Wave 1 (P0):** серия PR — клавиатура в tabs/menus; unified `useModal` для ToolsDialog/GlobalReplaceDialog; release-pipeline guard.

---

## 5. Что не проверено / ограничения

**Проведено 2027-01-02 (после `npm install` через `npm.cmd`):**

- [x] `tsc --noEmit` — чист (exit 0)
- [x] `node scripts/check-i18n.mjs --max=0` — 0 находок (165 файлов)
- [x] `vitest run` — **122 файла / 2607 тестов — все зелёные** (exit 0)
- [x] `node build.mjs` — сборка OK: `dist/itsnotes.html` ≈ 1896.8 КБ, `dist/mcp-server.mjs` ≈ 512.5 КБ (exit 0)

**Не проверено:**

- E2E/Playwright (`e2e/`) и visual-регрессия — не запускались (нужен Chromium/браузер и `VISUAL_REGRESSION=1`).
- tsc не покрывает `electron/`, `scripts/`, `e2e/` (`tsconfig.json:14` включает только `src`).
- Electron/Android-окружения и живой WebDAV/Яндекс.Диск — не проверялись.
- Визуальная проверка страниц/рендеринга и ручные WCAG-проверки — не проводились.
- Счётчик тестов в README/ROADMAP (2529) расходится с фактическими **2607** (122 файла) — проверить цифры в документации.

---

## 6. Статус после делегированных волн (2027-01-02)

Волны P0–P3 разложены на 6 независимых блоков по владению файлами и выполнены параллельными агентами; тим-лид-верификация: `tsc --noEmit` — exit 0, `check-i18n --max=0` — 0 находок, `vitest run` — **125 файлов / 2620 passed / 1 skipped**, `build.mjs` — exit 0 (`dist/itsnotes.html` ≈ 1913.8 КБ).

### Закрыто

| Находка | Что сделано | Файлы |
|---|---|---|
| P0-2 | Release-пайплайн больше не публикует релиз без артефактов: android обязателен, `continue-on-error` убран, `fail_on_unmatched_files: true`, шаг `Verify required release assets`; убраны `|| true` у sdkmanager | `.github/workflows/release.yml` |
| P0-3 | `ToolsDialog` и `GlobalReplaceDialog` переведены на общий `useModal` (role, aria-modal, focus-trap, Escape, scroll-lock, inert, возврат фокуса); inline-диалоги `graph-overlay` и `move-page` в `app.tsx` — тоже | `src/components/ToolsDialog.tsx`, `GlobalReplaceDialog.tsx`, `src/app.tsx` |
| P0-4 | Клавиатура APG: `rovingIndexForKey` в `a11y.ts` + стрелки/Home/End в SettingsDialog, TabsBar, Dock, DatabaseBlock; combobox/listbox с `aria-activedescendant` в CommandPalette и SearchDialog; меню ContextMenu с фокусом/Escape/возвратом | `src/core/a11y.ts`, компоненты |
| P1-1 | Единый `ConfirmDialog` (на `useModal`); переведены двухшаговые подтверждения 5 диалогов; добавлены подтверждения в HistoryDialog, Dock, BlockEditor, DatabaseBlock, SketchCanvas | `src/components/ConfirmDialog.tsx` + … |
| P1-2/P2-3 | `'Без названия'` → `tr()` (app.tsx, publish.ts); битый ключ «новый создать {0}» исправлен; разорванные JSX-фразы собраны в шаблоны с `{0}`; «Общие»→«Основные»; «Заметка»→«Страница» (ToolsDialog); «Поделились»→«Опубликовано»; AUTO_EN обновлён | `src/core/i18nAuto.ts`, `src/app.tsx`, `SearchDialog`, `TabsBar`, `settingsSearch`, `publish.ts` |
| P1-3 | Дубли синка убраны: общий `hashContent` (`hash.ts`), `jsonStorage.ts` для load/save состояния и баз; реэкспорты сохраняют старые имена | `src/core/hash.ts` (new), `sync.ts`, `syncAdapter.ts`, `syncMerge.ts` |
| P1-4 | `resolveInsideRoot` проверяет realpath (симлинк/junction наружу отклоняется, Windows case-insensitive, запись нового файла через realpath родителя) + тесты (symlink-тест — skip без прав) | `electron/security.cjs`, `electron/security.test.ts` |
| P1-5 | Android: `allowBackup=false` + `data_extraction_rules.xml` (запрет cloud/device-transfer); сужен `file_paths.xml`; `MainActivity.java` — безопасная сериализация JSON (JSONObject.quote + U+2028/2029), собрано javac. Electron: chmod 600 на secrets.json, warn при plaintext-fallback | `android/**`, `electron/main.cjs` |
| P1-6 | Service worker регистрируется в `main.tsx` (только http/https, после load, ошибки глушатся); manifest: `id`; apple-touch-icon в index.html. PNG-иконок 192/512/180 нет — отложено | `src/main.tsx`, `src/manifest.webmanifest`, `src/index.html` |
| P1-7 | release windows — `npm run verify`; web — verify; ci e2e — typecheck + i18n перед e2e | `.github/workflows/{ci,release}.yml` |
| P1-8 | Android в release задокументирован как debug (нужен keystore для release-подписи) | `.github/workflows/release.yml` |
| P2-1 (deps) | `@capacitor/*` → devDependencies, lock обновлён; `engines.node>=20`; `verify` включает i18n:check | `package.json`, `package-lock.json` |
| P2-2 | Канонические `escape.ts` (escapeHtml/escapeRegExp), `contentUri.ts`, `pluginManifest.ts`; platform/safAdapter/render/diff/findreplace/globalReplace/plugins2/pluginSandbox делегируют; добавлены тесты | `src/core/{escape,contentUri,pluginManifest,jsonStorage?}.ts` |
| P2-6 | `publish.ts:912` → `tr("Без названия")`; MCP i18n-keep-описания оставлены осознанно | `src/core/publish.ts` |
| P2-9 (CSP) | `img-src`/`media-src`/`frame-src` без `http:`; `connect-src 'self' https: http://localhost:* http://127.0.0.1:*`; `setPermissionRequestHandler` в Electron (deny all, кроме clipboard) | `build.mjs`, `electron/main.cjs` |
| P2-10 | `versionName` в android = 0.1.0 (versionCode 1) | `android/app/build.gradle` |
| P3-1 (частично) | Подтверждённо мёртвые экспорты: `store.ts` createLocalStore/DEMO_TITLE, `updater.ts` GITHUB_RELEASES_PAGE, `render.ts` RenderPageOptions, `dbModel.ts` csvEscapeValue; часть переведена в приватные | core файлы |
| P3-4 | `build.mjs`: детерминированный выбор outputFiles (find), fail-fast при отсутствии маркеров `index.html`; `engines`, `verify` ^ см. P2-1 | `build.mjs`, `package.json` |

### Отложено осознанно (не в этом прогоне)

- **P0-1** — реструктуризация 3 слоёв БД (`db.ts`/`dbModel.ts`/`dbUi.ts`): L-объём, нужен отдельный спринт с миграцией потребителей; правила не смешивать с другими изменениями.
- **P1-1 (аудит ядра)** — `skills.ts`/`assistantChecks.ts`/`automationRules.ts`: решение «включить в UI или удалить» — продуктовое, требует вашего согласования.
- **P1-2 (покрытие)** — тесты для `app.tsx`/`BlockEditor.tsx`/`SketchCanvas.tsx`/`i18nAuto.ts`, 7 orphan-тестов — отдельная волна.
- **P1-9** — декомпозиция монолитов `app.tsx`/`BlockEditor.tsx`.
- **P2-4** — `aria-labelledby`/`describedby` в диалогах (осознанно не делали без id-разметки).
- **P2-5** — нормализация 714 raw-px в `app.css`.
- **P2-7** — переиспользование Worker'ов (worker на запрос + fallback в main).
- **P2-8** — ленивая загрузка eager-компонентов (одно-IIFE splitting).
- **P3-2** — единая функция «страница → HTML» (три пути рендера).
- **P3-3** — глобальный нейминг (`X2/Xui`, page/note/doc).
- **PNG-иконки PWA** 192/512/180 — нужны ассеты (не выдумывали).
- `parsePropertyFilters` vs `parsePropertyFilterInput` (search.ts/searchUi.ts) — не входило в блоки.

### Где смотреть изменения

Ветка `main`, рабочее дерево: 52 файла изменено (+1057/−464), 12 новых файлов (включая `ConfirmDialog.tsx`, `docs/AUDIT.md`, `hash.ts`, `escape.ts`, `contentUri.ts`, `jsonStorage.ts`, `pluginManifest.ts`, 3 новых теста, `data_extraction_rules.xml`).

---

## 7. После приёмки: ветки, P0-1 и покрытие тестами (2027-01-02)

**Git-дисциплина.** Принятые изменения разбиты на 7 веток-коммитов и запушены в `origin`:
`docs/audit-wave-0`, `ci/release-build-hygiene`, `fix/android-hardening`, `fix/electron-vault-security`, `feat/pwa-service-worker`, `fix/ui-a11y-copy`, `refactor/core-dedupe`; собрана интеграционная ветка `feat/audit-waves-1-4`. `gh` не авторизован — PR через API не создавались (ветки готовы для PR из UI).

**P0-1 ✅ — единый фасад слоя БД.**
- `dbUi.ts` реэкспортирует публичную поверхность БД (`createDatabase`, `parseDatabase`, `serializeDatabase`, `Database`, `parseBaseEmbed`, `parseBaseFile`, `serializeBaseFile`, `DB_PROP_TYPES`, `DB2_VIEW_TYPES`, `BaseEmbed`, `BaseFileData`, `FormField` и др.).
- Потребители (`BlockEditor.tsx`, `DatabaseBlock.tsx`, `render.ts`, `dbLinks.ts`, `baseEmbed.ts`, `baseEmbed.test.ts`) импортируют только из `dbUi`; прямые импорты `db.ts`/`dbModel.ts` вне DB-слоя запрещены.
- Коллизии `addRow`/`updateCell` разрешены в пользу семантики `dbUi` (над `Db2UiModel`); legacy-версии остались внутренними для `db.ts`/`db.test.ts`.
- Страж `src/core/dbFacade.test.ts` (3 теста): падает при прямом импорте `./db`/`./dbModel` вне `src/core/db*.ts` и сверяет экспорты фасада.

**P1-2 (покрытие, часть) ✅ — +101 тест в 8 новых файлах:**
`i18nAuto.test.ts` (8), `syncMerge.test.ts` (24), `recent.test.ts` (20), `modal.test.ts` (13), `history.test.ts` (11), `pageIcons.test.ts` (10), `tagColor.test.ts` (9), `ids.test.ts` (6).
Попутно замечено (не исправлялось): `pushHistory` при `limit<=0` даёт `{stack: [], index: -1}`; `parsePageIcon('ico:')` возвращает глиф с пустым именем.

**Верификация:** `tsc --noEmit` — exit 0; `check-i18n --max=0` — 0; `vitest run` — **134 файла / 2724 passed / 1 skipped**; `build.mjs` — exit 0 (`dist/itsnotes.html` ≈ 1913.7 КБ).

**Остаётся отложенным:** P1-1 (решение по `skills.ts`/`assistantChecks.ts`/`automationRules.ts` — включить или удалить), компонентные тесты (нет jsdom), декомпозиция `app.tsx`/`BlockEditor.tsx`, `app.css` raw px, worker-per-request, lazy splitting, P3-2/P3-3, PNG-иконки PWA 192/512/180, `parsePropertyFilters` (search.ts/searchUi.ts).

---

## 8. Волна 5: производительность, CSS-токены, рендер, монолиты, PWA (2027-01-02)

Пять независимых блоков (G–K) на ветке `feat/audit-waves-1-4`; после правок верификация: `tsc --noEmit` exit 0, `check-i18n --max=0` — 0, `vitest run` — **137 файлов / 2765 passed / 1 skipped**, `build.mjs` exit 0 (`dist/itsnotes.html` ≈ 1931.1 КБ).

### Закрыто

| Блок | Находка | Что сделано |
|---|---|---|
| G — Workers | P2-7 | `searchWorker.ts` / `highlightWorker.ts`: ленивый singleton Worker на модуль (один Blob URL), протокол с request id + `Map` pending, пересоздание и синхронный fallback при таймауте/ошибке; `highlightWorker` исполняет то же ядро `createHighlightCore` из `highlight.ts`, что и синхронный `highlightCode` (двойная токенизация устранена). Тесты: переиспользование, параллельные запросы, таймаут/ошибка → fallback. Ошибки воркеров — ASCII |
| H — CSS | P2-5 | `app.css`: 924 raw-px значения → `var(--hn-sp-*)` (только точные совпадения, геометрия не изменилась): raw-декларации отступов 815 → 200, использования `var(--hn-sp-*)` 27 → 951; в `tokens.css` добавлены половинные шаги `--hn-sp-0-5: 2px`, `--hn-sp-1-5: 6px`, `--hn-sp-2-5: 10px` |
| I — Рендер/фильтры | P3-2, P2-2 | `exporters.ts`: каноническая `renderPageFragment(page, mode)` (`rich`/`print`), на неё переведены `exportHtmlDocument`, `buildEpub`, `pageToHtml` (`export.ts`) и `standalone.ts`; `publish.ts` использует общий `escapeHtml`; `search.ts`: канонический `scanPropertyFilterTokens`/`parsePropertyFilterTokens` для `parsePropertyFilters` и `parsePropertyFilterInput`. `publish.ts` сохранил собственный блочный рендерер (свой контракт: ссылки, `sec-N`, whitelist, manifest) — унифицирован безопасный минимум |
| J — Декомпозиция (шаг 1) | P1-9 | `app.tsx` 2675 → 2250 строк (−15.9%), `BlockEditor.tsx` 4338 → 2593 (−40.2%), суммарно −30.9%. Новые модули: `src/components/editor/*` (CodeBlock, EditableBlock, SlashMenu, blockViews, pickMenu, blockMenu, EditorBars, SelectionUi, editorDom, editorMenu, codeKeyEdit) и `src/components/app/*` (hotkeys, palette, prefs, Topbar, overlays, pageMenu); 3 новых тестовых файла |
| K — PWA-иконки | P1-6 (остаток) | `src/icons/icon-192.png`, `icon-512.png`, `apple-touch-icon.png` (180) из `favicon.svg` скриптом `scripts/make-icons.mjs` (Playwright Chromium); manifest: PNG `any maskable` + существующая SVG; `index.html`: apple-touch-icon PNG + `<link rel="icon" type="image/png">`; `build.mjs` копирует `src/icons/*.png` в `dist` и добавляет их в precache `sw.js` |

### Остаётся

- **P1-1** — решение по `skills.ts`/`assistantChecks.ts`/`automationRules.ts` (включить в UI или удалить) — ждёт продуктового решения.
- **P1-9 шаг 2** — дальнейшая декомпозиция `BlockEditor` (обработчики/строка блока) и `App` (хуки: плагины, синхронизация, файлы/vault).
- **P1-2 (компонентные тесты)** — нужен jsdom/testing-library (новые зависимости) — отдельное решение.
- **P2-8** — lazy-загрузка eager-компонентов (одно-IIFE split).
- **P3-3** — глобальный нейминг (`X2/Xui`, page/note/doc).
- **Документация** — дописать половинные шаги шкалы (`0.5/1.5/2.5`) в `docs/DESIGN_SYSTEM.md`.

---

## 9. Волна 6: P1-1, декомпозиция шаг 2, lazy-загрузка, нейминг (2027-01-02)

| Блок | Находка | Что сделано |
|---|---|---|
| P1-1 | мёртвые подсистемы | Удалены `skills.ts`, `assistantChecks.ts`, `automationRules.ts` и их тесты (−82 теста, ~2 600 строк) — grep по `src`, `e2e`, `scripts`, `electron` подтвердил: импортировались только собственными тестами |
| L — декомпозиция, шаг 2 | P1-9 | `app.tsx` 2250 → 1430 (−36.4%), `BlockEditor.tsx` 2593 → 1842 (−29.0%), суммарно −32.4%. Новые модули: `src/components/app/{plugins,navigation,pageActions,layout,handlers,sync,effects}.ts`; `src/components/editor/{paste,blockKeys,BlockRow,contentHandlers}`. Поведение 1:1 |
| M — lazy-загрузка | P2-8 | `Lazy.tsx`: фабрика `createLazyLoader` + `lazyWhen(predicate)`; ленивыми стали `BoardPage`, `Dock`, `AiPanel`, `GraphView`, `SketchCanvas`, `DatabaseBlock`, `TableBlock`, `MermaidBlock` (в single-IIFE модуль инициализируется при первом показе); +5 тестов `Lazy.test.ts` |
| N — нейминг | P3-3, P2-2 | Файлы: `canvas2 → canvasCore`, `merge3 → threeWayMerge`, `plugins2 → pluginHost`, `db2 → dbModel`, `db2ui → dbUi` (+тесты). Типы/функции: `PageHit`, `RankedPageHit`, `PageHitItem`, `CliPageRecord`, `StickyNoteItem`, `createStickyNote`, `encryptPage`/`decryptPage`, `answerFromPages`, `dailyPageTitle`/`dailyPageTemplate`/`weekPageTitle`, булевы `is*`/`has*`. Добавлен `docs/NAMING.md` (ссылка в README). Внешние контракты не менялись: MCP-имена, `.md`-формат, ключи storage, CSS-классы |

**Верификация после всех блоков:** `tsc --noEmit` exit 0; `check-i18n --max=0` — 0; `vitest run` — **135 файлов / 2688 passed / 1 skipped**; `build.mjs` exit 0 (`dist/itsnotes.html` ≈ 1939.4 КБ).

**Коммиты:** `886abd6` (P1-1), `c1024bb` (L), `2822a1e` (M), `523af3e` (N).

**Остаётся:** компонентные тесты (нужен jsdom/testing-library), шаг 3 декомпозиции (оставшиеся обработчики App/BlockEditor), `docs/DESIGN_SYSTEM.md` — половинные шаги шкалы, ручная проверка UI после декомпозиции/lazy.

---

## 10. Волна 7: шаг 3 декомпозиции, jsdom-тесты, фикс ContextMenu (2027-01-02)

- **O / O2 — декомпозиция, шаг 3.** `app.tsx` 1438 → 1265 строк (вынесены `src/components/app/{mount,lifecycle,wiring,appPalette}.ts`, `LockGate.tsx`, `PrivacyPanel.tsx`, `dialogs.tsx`); `BlockEditor.tsx` 1842 → 1350 строк (−26.7%; вынесены `src/components/editor/{useEditorEffects,blockEditorHelpers,blockEditorInput}.ts`, `EditorHeader.tsx`). Итого с шага 1: `app.tsx` 2675 → 1265 (−53%), `BlockEditor.tsx` 4338 → 1350 (−69%). Поведение 1:1.
- **P — компонентные тесты (jsdom).** Добавлены devDependencies `jsdom` (31.3.0) и `@testing-library/preact` (3.2.6); 5 тест-файлов (`Modal`, `ConfirmDialog`, `ContextMenu`, `TabsBar`, `Lazy`) с docblock `// @vitest-environment jsdom` — **39 тестов** (9+8+8+9+5): focus-trap/Escape/возврат фокуса в Modal, confirm-семантика, клавиатура меню и вкладок, ленивая загрузка.
- **Найденный и исправленный баг.** `ContextMenu.tsx` передавал в `moveFocusIndex` позицию в списке enabled-индексов вместо абсолютного индекса активного пункта — после фокуса на непервом enabled-пункте стрелки сбрасывали фокус на первый/последний. Исправлено (`current` вместо `currentEnabled`); тесты переведены из `it.fails` в обычные `it`.
- **Документация.** `docs/DESIGN_SYSTEM.md`: шкала отступов дополнена половинными шагами `--hn-sp-0-5` (2px), `--hn-sp-1-5` (6px), `--hn-sp-2-5` (10px).
- **E2E-проверка UI после декомпозиции/lazy.** Playwright на свежей сборке: **13 passed, 2 skipped (visual off), exit 0** — `smoke.e2e.ts` (+ axe), `ui-quality.e2e.ts`, `editor-regressions.e2e.ts`.
- **Стабильность E2E (фикс гонки).** В CI тест «Esc закрывает панель фильтров…» падал: `SidebarFilterBar`, `ContextMenu` и `useModal` вешали window-keydown в пассивном `useEffect` (после paint) — под нагрузкой Escape приходил раньше слушателя и терялся. Переведено на `useLayoutEffect` (слушатель активен синхронно с DOM-коммитом, до отрисовки). Проверено: полный e2e с 2 воркерами — 13 passed / 2 skipped; Esc-тест повторён 6 раз — 6 passed.

**Верификация:** `tsc --noEmit` exit 0; `check-i18n --max=0` — 0; `vitest run` — **140 файлов / 2727 passed / 1 skipped**; `build.mjs` exit 0 (`dist/itsnotes.html` ≈ 1946.0 КБ).

**Коммиты:** `775fa26` (O), `603fb7e` (O2), `abdbaec` (P), `1ac6d05` (fix ContextMenu), docs-коммит.

**Остаётся (мелкое):** ручные WCAG-проверки скринридером, живые прогоны Electron/Android/WebDAV; дальнейшая декомпозиция целесообразна только при следующем росте файлов.
