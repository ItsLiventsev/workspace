# itsnotes

**Заметки, доски и рисунки от руки — в одном офлайн-приложении.** Данные — открытые `.md`-файлы с frontmatter и JSON-скетчи; синхронизация — папка на диске (Electron) или WebDAV (Яндекс.Диск).

Preact + TypeScript + esbuild, без внешних CDN и зависимостей в рантайме: собирается в один `dist/itsnotes.html`, работает офлайн в браузере, Electron (Windows) и Capacitor (Android).

## Возможности

**Редактор**
- Блочный редактор: заголовки h1–h3, текст, списки, задачи, цитаты, callout (заметка/предупреждение/совет), **код**, таблицы, разделитель, изображения, PDF, аудио/видео/ссылка, сворачиваемый блок, колонки 2–4, формулы LaTeX, Mermaid-диаграммы, «живой показатель» (metric), вложенные документы, теги, разрыв страницы.
- Визуальное `/`-меню (34 пункта, группы, иконки, превью, поиск), меню блока (преобразование, дублирование, перемещение, ИИ), bubble-toolbar форматирования по выделению, markdown-сокращения.
- Режим «Просмотр» с рендером markdown: wiki-ссылки `[[…]]`, встраивание страниц `![[…]]`, оглавление, подсветка, таблицы, callout, сноски-ссылки, комментарии.
- Поиск и замена (Ctrl+F), поиск Ctrl+P с frecency и фильтром по тегам, палитра команд Ctrl+K (из модели меню с путями и клавишами), раздел «Теги» в сайдбаре, «Свойства страницы», хлебные крошки.
- Комментарии к фрагментам текста с переякориванием цитат и правым доком (Комментарии / Оглавление / Связи / Свойства / ИИ).
- Таблицы v2: выделение диапазона, копирование/вставка TSV и Markdown, протяжка drag-to-fill, ширины и типы столбцов, итоги, фильтры с операторами и «И/ИЛИ», метаданные в `.md`.
- База данных `db`: представления таблица/доска/список/галерея/календарь/диаграмма + ядро v2 (relation/lookup/formula/rating/progress, формы, лента, `.base`, CSV) — см. `docs/ROADMAP.md`.

**Канвас и доски**
- Блок-канвас: перо, маркер, карандаш, линии, прямоугольник, окружность, стрелка, текст, **заметки-стикеры** (6 цветов), ластик, картинки, 3 слоя (видимость/прозрачность/блокировка), фон (сетка/точки/линии).
- Выделение рамкой/лассо/кликом, перемещение, resize-маркеры, выравнивание (6 режимов) и распределение, привязка к сетке, масштаб и панорама (Ctrl+колесо, «Рука», средняя кнопка), undo/redo, экспорт PNG/SVG и выделения.
- **Доски** — отдельные страницы только с канвасом на всю страницу (`kind: board` в frontmatter, пункт «Новая доска», плашка «Доска», авто-вписывание в окно).

**Данные и синхронизация**
- Формат: один `.md` на страницу (frontmatter + markdown-блоки) + `sketches/<id>.json` + `assets/<hash>.<ext>` для вложений; `.md` — источник истины. Новые изображения и PDF выносятся в `assets/` (в блоке хранится `srcAsset`, data URL — только для показа), старые data URL продолжают читаться.
- Хранилища: IndexedDB (браузер, с автоматическим переносом из localStorage и fallback на localStorage), папка-vault на диске (Electron, атомарная запись), WebDAV (pull/push с `If-Match`, конфликт → вопрос и конфликт-копия).
- Безопасность: CSP с sha256-хешем inline-скрипта, файловые IPC Electron ограничены корнем vault (`electron/security.cjs`), `safeStorage` использует асинхронный API с fallback и сообщает статус backend, service worker кэширует оболочку по хешу сборки.
- Экспорт: `.md`, печать/PDF, PNG/SVG для канваса, ZIP всего vault; PWA (манифест, service worker, иконка, theme-color под светлую/тёмную тему).
- История версий: снапшоты с ротацией (15 мин, до 5 на страницу), диффы изменений и восстановление.

**Прочее**
- ИИ-помощник (OpenAI / OpenRouter / Ollama / свой OpenAI-совместимый endpoint): действия в редакторе/панели, правки `propose_edit` с принятием и отменой.
- Быстрый захват: `Ctrl+Shift+Space` (или команда «Быстрый захват» в палитре `Ctrl+K`) сразу открывает вкладку захвата в диалоге инструментов.
- Карточки: вкладка «Карточки» в инструментах — колода с интервальным повторением SM-2 (`flashcardsStore.ts`): добавление вопроса/ответа, импорт из `Q:/A:`-текста, оценки «Не помню / Трудно / Хорошо / Легко», статистика и локальное хранение.
- Кастомизация: светлая/тёмная/системная тема, акцентные палитры, шрифты, размер текста и плотность; motion-система (v2), PWA.
- Плагины: реестр `window.itsnotesPlugins` и ядро плагинов 2.0 (манифест, права, host с отпиской).
- Платформы: браузер (офлайн), Electron (Windows), Capacitor Android; все — из одной сборки.

## Статус

Проект разработан по ТЗ ([docs/TZ.md](docs/TZ.md)); роудмап и оставшиеся пункты — в [docs/ROADMAP.md](docs/ROADMAP.md), анализ референсов и идеи развития — в [docs/IDEAS.md](docs/IDEAS.md), конвенции именования — в [docs/NAMING.md](docs/NAMING.md).

- **WP1–WP9** ✅ — скелет, блочный редактор, канвас S-Pen, стор `.md`, поиск/навигация, экспорт/история, WebDAV, Electron, Capacitor Android.
- **v0.3–v0.7** ✅ — редактор v2, таблицы, свойства, поиск, комментарии, правая панель, связи, таблицы v2, шаблоны, настройки в две колонки, PWA, канвас v2.
- **v0.8–v0.10** — ядро готово ✅ (БД v2, живые блоки, threeWayMerge, приватность, платформы, ИИ-правки, плагины 2.0, канвас-ядро); UI-подключение частично.
- **Блок тегов и раздел «Теги»** ✅, **Доски и канвас v3** ✅, **Анимации v2 (motion)** ✅.
- **P0–P2 (качество, доступность, релиз)** ✅ — общий `Modal` с focus-trap и возвратом фокуса, FLIP/`usePresence`/View Transitions, анимации через `transform`/`opacity`/`clip-path`, container queries и touch-правила (44px, safe-area), WCAG 2.2/`prefers-contrast`/`forced-colors`, полный i18n RU/EN + псевдолокаль, токены и `docs/DESIGN_SYSTEM.md`, диалог «Инструменты» (корзина, быстрый захват, импорт/экспорт, напоминания, шифрование заметки, презентации), Playwright + axe smoke, CI и release workflow.
- **P3 (i18n и чистая тема)** ✅ — все строки компонентов вынесены через `tr()` в `AUTO_EN` (1334 строки, английский без кириллицы, псевдолокаль, `npm run i18n:check --max=0` — 0 находок); светлая палитра переведена на нейтральные `#ffffff`/`#f7f7f7`/`#f2f2f2` с синим акцентом, белыми меню и серым сайдбаром в духе Notion/Offidia.
- **P4 (производительность, качество, UX)** ✅ — виртуализация длинных таблиц (`virtual.ts`, >80 строк) + `content-visibility` для блоков/БД/таблиц; Web Worker поиска (`searchWorker.ts`) и Worker подсветки кода (`highlightWorker.ts`) с fallback; строки ядра `src/core/*` вынесены в `tr()`/`AUTO_EN` (всего 2433 строки, языковые данные — стоп-слова, окончания, ё-нормализация, операторы фильтров — помечены `i18n-keep` и не переводятся); ленивые тяжёлые диалоги (`Lazy.tsx`: настройки, инструменты, поиск, история); бенчмарки (`npm run bench`, `docs/PERFORMANCE.md`) включая 12 000 страниц и рендер markdown из 120 разделов; visual regression (`e2e/visual.e2e.ts`, `VISUAL_REGRESSION=1`); чек-лист WCAG 2.2 (`docs/WCAG_2_2_CHECKLIST.md`); кнопка «Домой» к «Сегодня» без дубля логотипа, переключатель вкладок в настройках, «Фильтры»-кнопка в сайдбаре, эмодзи/иконки в контекстном меню, единые панели инструментов Mermaid/метрик/таблиц/БД/кода/канваса и общие анимации меню.
- **P5 (безопасность, данные, UX)** ✅ — Electron IPC ограничены корнем vault, атомарная запись `.md`/JSON, CSP с хешем inline-скрипта, асинхронный `safeStorage` и статус backend, SW-кэш по хешу сборки; браузерное хранилище переведено на IndexedDB с миграцией из localStorage; вложения выносятся в `assets/`; «Сегодня» упрощена и переведена на CSS-классы с touch-целями 44px, сайдбар получил панель сортировки/вида и сворачиваемые теги, топбар сгруппирован, кнопки/радиусы/тёмные границы/типографика заголовков приведены к единой системе; подключены карточки SM-2.
- **Тесты:** 2529 тестов в 114 файлах (vitest); `tsc --noEmit` — чисто; E2E: 8 тестов проходят (smoke + axe + UI/WCAG + быстрый захват/карточки), 2 visual-теста проходят при `VISUAL_REGRESSION=1`; сборка `dist/itsnotes.html` ≈ 1,78 МБ (1 824.2 КБ).
- **Интеграции:** DatabaseBlock на `dbModel` с кросс-базовыми lookup, 3-way merge и диалог конфликтов, блоки кода v2 с подсветкой, ИИ-чат с SSE и ревью правок, плагины 2.0, коннекторы канваса, онбординг приватности (app-lock, PIN, panic, шифрованный бэкап), Electron watcher/меню/safeStorage, Android share/lifecycle/FLAG_SECURE, панель «Сегодня», сниппеты в `/`-меню с редактором библиотеки, встраивания `.base` и переменные `$key`, автономный HTML-сайт и пагинация печати, Electron-пакет `out/itsnotes-electron-win-x64`.

Что осталось: ручные проверки WCAG (скринридеры, drag-альтернативы, reflow), виртуализация произвольных блоков редактора (сейчас `content-visibility` + виртуализация таблиц), импорт из Samsung Notes, проверка S-Pen на реальном устройстве, живая проверка WebDAV/Яндекс.Диска, Electron/Android на устройстве, Android SAF-мост, сквозной watcher-сценарий, а также пункты из `docs/ROADMAP.md` и идеи из `docs/IDEAS.md`. Первый релиз [v0.1.0](https://github.com/ItsLiventsev/workspace/releases/tag/v0.1.0) опубликован (itsnotes.html, PWA-архив, переносной Electron win-x64, debug APK).

## Быстрый старт

```powershell
npm install
npm run build          # → dist/itsnotes.html (+ dist/index.html для Capacitor, PWA-файлы)
npm test               # vitest (2529 тестов в 114 файлах)
npm run bench          # бенчмарки производительности (vitest bench)
npm run verify         # typecheck + test + build
npm run e2e            # Playwright smoke + axe (нужен Chromium или PLAYWRIGHT_CHANNEL=msedge)
npm run typecheck      # tsc --noEmit
npm run dev            # watch-сборка
```

| Скрипт | Что делает |
|---|---|
| `npm run build` | сборка в один HTML (`build.mjs`) |
| `npm run dev` | watch-сборка |
| `npm test` | юнит-тесты (vitest) |
| `npm run typecheck` | проверка типов (`tsc --noEmit`) |
| `npm run verify` | `typecheck` + `test` + `build` |
| `npm run e2e` | E2E smoke + axe-аудит (`e2e/smoke.e2e.ts`) |
| `npm run e2e:list` | список E2E-тестов без запуска |
| `npm run i18n:check` | проверка отсутствия непреведённых строк (`--max=0` — строгий режим) |
| `npm run bench` | бенчмарки поиска/виртуализации/рендера markdown и 10k+ страниц (`src/core/perf.bench.ts`) |
| `VISUAL_REGRESSION=1 npx playwright test e2e/visual.e2e.ts` | визуальная регрессия по скриншотам |
| `npm run electron` | запуск Electron-оболочки |
| `npm run start:desktop` | сборка + запуск Electron |
| `npm run package:electron` | переносной Electron-пакет в `out/itsnotes-electron-win-x64` |

### Браузер
Открыть `dist/itsnotes.html`. Хранилище — `localStorage` (страницы и скетчи), работает офлайн. В `dist/` также лежат PWA-файлы (`manifest.webmanifest`, `sw.js`, `icon.svg`).

### Electron (Windows, запись в папку)
```powershell
npm run start:desktop   # сборка + запуск Electron
```
При первом запуске Electron спросит папку-vault; страницы пишутся в `pages/*.md`, скетчи — в `sketches/*.json` (`electron/main.cjs`, `electron/preload.cjs`, `src/core/fsstore.ts`).

### Android (Capacitor)
```powershell
npm run build
npx cap sync android
cd android
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
.\gradlew.bat assembleDebug --no-daemon
```
APK: `android/app/build/outputs/apk/debug/app-debug.apk` (~4,9 МБ).

**Важно про сеть:** Maven Central и services.gradle.org на этой машине обрывают TLS. В `android/build.gradle` добавлено зеркало `https://maven.aliyun.com/repository/public/`, а в `android/gradle/wrapper/dists` подложен дистрибутив Gradle 9.8.2. После `npx cap add android` правку `build.gradle` нужно сохранять/повторять.

## Хранение и формат данных

- **Страница** = `pages/<slug>.md`: frontmatter (`title`, `icon`, `iconColor`, `tags`, `created`, `edited`, `parent`, `pinned`, `kind: board`, `properties`, `comments`) + markdown-тело. Блоки код-фенсов: ```` ```mermaid ````, ```` ```math ````, ```` ```itsnotes-db ````, ```` ```itsnotes-columns ````, ```` ```metric ````; прочие ограждённые блоки — обычный код. Спец-блоки — HTML-комментарии `<!-- itsnotes:canvas … -->`, `<!-- itsnotes:tags -->` и т.п.
- **Скетчи** = `sketches/<id>.json` (канвас и доски; `kind: board` хранит скетч в блоке `canvas`).
- **Хранилища:** `LocalStore` (localStorage) и `FolderStore` (Electron, папка-vault); синхронизация WebDAV (`src/core/sync.ts`, `webdav.ts`).
- **Снапшоты:** `core/snapshots.ts` — не чаще 15 минут, до 5 версий на страницу.

## Структура проекта

```
build.mjs               — сборка в один HTML (esbuild + инлайн CSS/JS/шрифтов)
electron/               — main.cjs, preload.cjs (Electron-оболочка, доступ к папке)
android/                — проект Capacitor Android
capacitor.config.json   — appId ru.itsliventsev.itsnotes, webDir dist
docs/TZ.md              — техническое задание
docs/ROADMAP.md         — роудмап и оставшиеся пункты
docs/IDEAS.md           — анализ референсов и идеи развития
docs/NAMING.md          — конвенции именования файлов, типов и функций
src/
  index.html            — HTML-шаблон (маркеры /*__CSS__*/, /*__JS__*/, <!--FAVICON-->, <!--CSP-->)
  main.tsx              — точка входа (Preact render)
  app.tsx               — оболочка: стартовая, сайдбар, поиск, история, настройки, редактор/доска
  manifest.webmanifest  — PWA-манифест
  favicon.svg           — иконка «its» надстрочным + «n»
  core/                 — ядро без DOM-привязок: blocks, md, render, store, idbStore, idbLocalStore,
                          assetStore, fsstore, quickCapture,
                          board, sketch, canvasCore, table, db, dbModel, dbUi, live, columns, comments, props,
                          ranking, search, wiki, tags (tagSync/tagColor), templates, history,
                          snapshots, sync, webdav, export, zip, ai, aiEdit, plugins, pluginHost,
                          threeWayMerge, privacy, platform, settings, settingsSearch, menu, appearance,
                          findreplace, diff, math, mermaid, toasts, pages, recent, theme, ids, types,
                          i18n, i18nAuto, highlight, highlightWorker, searchWorker, virtual
  components/           — Preact-компоненты: BlockEditor, BoardPage, SketchCanvas, TableBlock,
                          DatabaseBlock, MermaidBlock, Dock, Sidebar, SearchDialog, CommandPalette,
                          HistoryDialog, SettingsDialog, AiPanel, HelpDialog, ContextMenu, Dialog,
                          Toasts, Icon, PageIcon, PageIconPicker
  styles/               — tokens.css (дизайн-токены, светлая/тёмная), app.css
  assets/fonts/         — Golos Text, Unbounded, JetBrains Mono (woff2)
```

## Тесты и сборка

- `npm run typecheck` — `tsc --noEmit`, без ошибок.
- `npm test` — **2529 тестов в 114 файлах** (vitest): блоки, markdown-roundtrip, рендер, таблицы, БД/БД v2, живые блоки, threeWayMerge, приватность, платформы, ИИ-правки, плагины, канвас/канвас-ядро, доски, теги, поиск, свойства, снапшоты, подсветка кода, worker подсветки, эвристики, сниппеты, `.base`-встраивания и кросс-базовые lookup, motion, токены, i18n, виртуализация, worker поиска, инструменты, безопасность Electron, IndexedDB-хранилище, ассеты вложений, карточки SM-2 и др.
- `node build.mjs` — `dist/itsnotes.html` ≈ 1,78 МБ (1 824.2 КБ; один файл, офлайн; CSP-хеш, theme-color и версия SW-кэша вычисляются при сборке).
- `npm run e2e` — Playwright: smoke + axe WCAG 2.2 и `e2e/ui-quality.e2e.ts` (8 тестов проходят, 2 visual-теста проходят при `VISUAL_REGRESSION=1`).
- `npm run bench` — бенчмарки поиска/виртуализации, 12 000 страниц и рендера markdown (120 разделов); результаты и ограничения — в [docs/PERFORMANCE.md](docs/PERFORMANCE.md).
- `npm run i18n:check` — сканер кириллицы вне i18n (156 файлов, включая `src/core/*.ts`): 0 находок; переводы компонентов и ядра — в `src/core/i18nAuto.ts` (2433 строки), тесты EN/псевдолокали — в `src/core/i18n.test.ts`; языковые данные (стоп-слова, окончания, ё-нормализация, операторы фильтров, ключевые слова) помечаются `i18n-keep`.
- WCAG 2.2 — [docs/WCAG_2_2_CHECKLIST.md](docs/WCAG_2_2_CHECKLIST.md).
- CI: `.github/workflows/ci.yml` (typecheck + test + build + E2E); релиз: `.github/workflows/release.yml` (web/electron/android + GitHub Release по тегу `v*`). Подробности — [docs/RELEASING.md](docs/RELEASING.md).

## Git

- Основная ветка — **`main`** (`origin/main`): актуальный проект itsnotes.
- Ветка разработки — `feat/itsnotes` (история совпадает с `main` после переноса).
- Remote: `https://github.com/ItsLiventsev/workspace`.

## Лицензия

MIT — см. [LICENSE](LICENSE) и поле `license` в `package.json`.
