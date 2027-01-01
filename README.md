# itsnotes

Заметки, сканы и рисунки от руки — в одном приложении. Данные — открытые `.md`-файлы с frontmatter и JSON-скетчи; синхронизация — папка Яндекс.Диска / Google Диска или WebDAV.

## Статус

- **WP1 — скелет** (Preact + esbuild, темы light/dark/system, стартовая страница) ✅
- **WP2 — блочный редактор** (h1–h3, списки, todo, цитата, код, callout, разделитель, `/-`меню, markdown-сокращения, undo/redo) ✅
- **WP3 — канвас S-Pen** (Pointer Events, 3 слоя, ластик, фигуры, текст-надпись, JSON-SVG + экспорт PNG/SVG) ✅
- **WP4 — стор .md** (один `.md` на страницу, frontmatter, `sketches/*.json`, библиотека) ✅
- **WP5 — поиск, навигация** (Ctrl+P, дерево/библиотека, избранные, недавние) ✅
- **WP6 — экспорт и история** (MD/PDF/ZIP, снапшоты с ротацией, история версий, конфликт-имена) ✅
- **WP7 — синхронизация WebDAV** (настройки, проверка подключения, pull/push, конфликт → вопрос + конфликт-копия, кнопка «Синхронизировать сейчас») ✅
- **WP8 — Electron-оболочка** (папка vault на диске — FolderStore) ✅
- **WP9 — Capacitor Android** (Android-проект, собран debug APK) ✅
- **v0.3 — редактор v2** (таблицы, режим «Просмотр» с inline-рендером, wiki-ссылки `[[…]]` и обратные ссылки, оглавление, шаблоны страниц, группированный поиск со счётчиком совпадений) ✅
- **ИИ-помощник** (OpenAI / OpenRouter / Ollama / свой OpenAI-совместимый endpoint; настройки и панель действий в редакторе: сводка, улучшить, раскрыть, продолжить, тезисы, перевод) ✅
- **Базы данных** (блок `db` в `/`-меню: таблица, доска, список, галерея, календарь, диаграмма; хранение — ```` ```itsnotes-db ```` с JSON в `.md`) ✅
- **Кастомизация и плагины** (7 акцентных палитр, 5 шрифтов, размер текста и плотность, скругление; реестр плагинов `window.itsnotesPlugins`) ✅
- **v0.3.2 — удобство** (поиск и замена Ctrl+F, диффы в истории версий, палитра команд Ctrl+K с командами плагинов, drag-and-drop в дереве, хлебные крошки, автосинхронизация WebDAV) ✅
- **v0.3.3 — редактор+, канвас v2, PWA** (тосты, контекстное меню блока, вставка изображений из буфера/файла, Mermaid-диаграммы, слои/фон/выделение на канвасе, PWA-манифест и service worker, сайдбар в стиле «формуляра», статус «Сохранено» и кнопка «В облако», справка «?») ✅
- **v0.3.4 — стиль и полировка** (единое меню на всю высоту с плоскими строками и иконками, настройки в две колонки в стиле AFFiNE, модальные диалоги вместо confirm/prompt, картинки и экспорт выделения на канвасе) ✅
- **v0.4 — канвас+, редактор+, чистое меню** (меню без дублей: «Поиск / Новая страница», «Закреплённые», «Страницы» с иконками вида и сортировки, подвал; иконочный тулбар редактора и иконки в настройках; View Transitions и микро-анимации с prefers-reduced-motion; вставка PDF из буфера/drag&drop с превью iframe; «ИИ: обработать блок» в меню блока; канвас: лассо, копирование/вставка объектов, порядок слоёв) ✅
- **v0.5 — комментарии, правая панель, связи, таблицы** (выделение текста → «Комментировать» с подсветкой цитаты и правым доком: Комментарии / Оглавление / Связи / ИИ, ответы, решение, удаление; @-упоминания, #-теги, [[…]] wiki и ![[…]] встраивание страниц; пастельные цвета тегов; иконки страниц (эмодзи + SVG-набор, цвет); визуальный редактор таблиц со строками/столбцами, выравниванием, сортировкой, фильтрами, прокруткой и настройками; сворачиваемые разделы; двойной клик по пустому месту — новый блок; иконочный тулбар канваса в стиле markboard) ✅
- **v0.6 (в работе)** — bubble-toolbar форматирования по выделению, меню блока по клику на ручку, визуальное `/`-меню с группами/иконками/подсказками/превью (32 пункта), новые блоки: «Вложенные документы», аудио, видео, ссылка-карточка, сворачиваемый блок, блок формул LaTeX + инлайн `$…$`, разрыв страницы, варианты callout, вставка даты/времени, колонки 2–4; шаблоны с плейсхолдерами `{{date}}`/`{{time}}`/`{{datetime}}`/`{{title}}`; roundtrip-тесты `.md` (528 тестов) ✅; сноски, карточки ссылок с превью и виртуализация — в работе ⏳

ТЗ: [docs/TZ.md](docs/TZ.md). Роудмап: [docs/ROADMAP.md](docs/ROADMAP.md).

### Что осталось (не доведено до конца)

- **Импорт из Samsung Notes** не автоматизирован (PDF-сканы копируются, текст — вручную).
- **Проверка S-Pen на реальном планшете** не выполнялась (APK собран, нужна установка на устройство).
- **WebDAV**: синхронизация реализована (`src/core/sync.ts`) — PROPFIND-листинг, pull/push с `If-Match`, при конфликте вопрос пользователю и конфликт-копия `*.conflict-<timestamp>.*`. Кнопка «Синхронизировать сейчас» — в настройках.
- **Остальные улучшения из [docs/ROADMAP.md](docs/ROADMAP.md) (§2.1–2.8)**: порядок страниц перетаскиванием, вставка файлов и Mermaid/формулы, канвас v2, UI разрешения конфликтов с diff, Electron/Android/PWA, тосты, i18n, E2E.

## Быстрый старт

```powershell
npm install
npm run build          # → dist/itsnotes.html (+ dist/index.html для Capacitor)
npm test               # vitest (528 тестов)
npm run typecheck      # tsc --noEmit
npm run dev            # watch-сборка
```

### Браузер

Открыть `dist/itsnotes.html`. Хранилище — `localStorage` (страницы и скетчи), работает офлайн.

### Electron (Windows, запись в папку)

```powershell
npm run start:desktop   # сборка + запуск Electron
```

При первом запуске Electron спросит папку-vault; страницы пишутся в `pages/*.md`, скетчи — в `sketches/*.json` (см. `electron/main.cjs`, `electron/preload.cjs`, `src/core/fsstore.ts`).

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

**Важно про сеть:** Maven Central и services.gradle.org на этой машине обрывают TLS. В `android/build.gradle` добавлено зеркало
`https://maven.aliyun.com/repository/public/`, а в `android/gradle/wrapper/dists` подложен дистрибутив Gradle 9.8.2 (скачан с `mirrors.cloud.tencent.com`).
После `npx cap add android` правку `build.gradle` нужно сохранять/повторять.

## Структура

```
src/
  index.html          — HTML-шаблон (маркеры /*__CSS__*/, /*__JS__*/, <!--FAVICON-->)
  main.tsx            — точка входа (Preact render)
  app.tsx             — оболочка: стартовая, сайдбар, поиск, история, настройки, редактор
  favicon.svg         — иконка «its» надстрочным + «n»
  core/
    theme.ts          — темы light/dark/system
    blocks.ts         — модель блоков, markdown-сокращения, split/merge
    history.ts        — undo/redo (стек снапшотов)
    sketch.ts         — канвас: слои, штрихи, фигуры, текст, hit-тест, SVG
    md.ts             — сериализация .md с frontmatter (страница ↔ markdown)
    store.ts          — LocalStore (localStorage) + демо-страница
    fsstore.ts        — FolderStore (Electron, папка на диске)
    search.ts         — поиск по заголовкам/тексту/тегам
    recent.ts         — недавние страницы
    export.ts         — HTML-печать/PDF, MD, ZIP
    zip.ts            — ZIP-писатель (store, без зависимостей)
    snapshots.ts      — снапшоты с ротацией (15 мин, до 5 на страницу), conflict-имя
    settings.ts       — настройки синхронизации
    webdav.ts         — проверка WebDAV, PUT с If-Match
  components/
    BlockEditor.tsx   — редактор блоков
    SketchCanvas.tsx  — канвас и панель инструментов
    Sidebar.tsx       — быстрые действия, «Закреплённые», дерево/библиотека с иконками вида и сортировкой
    SearchDialog.tsx  — поиск Ctrl+P
    HistoryDialog.tsx — история версий
    SettingsDialog.tsx— настройки: синхронизация, внешний вид, ИИ-помощник, плагины
  styles/
    tokens.css        — дизайн-токены (design-code.json), светлая/тёмная
    app.css           — стили приложения
  assets/fonts/       — Golos Text, Unbounded, JetBrains Mono (woff2)
build.mjs             — сборка в один HTML
electron/             — main.cjs, preload.cjs (Electron-оболочка)
android/              — проект Capacitor Android (генерируется cap add android)
capacitor.config.json — appId ru.itsliventsev.itsnotes, webDir dist
docs/TZ.md            — техническое задание
```

## Решения (из ТЗ §10)

| Тема | Решение |
|---|---|
| Формат | гибрид: HTML-ядро + открытые `.md`-файлы в папке-сторежке |
| Оболочки записи | Electron (Windows), Capacitor (Android), браузер — fallback (localStorage) |
| Тема | светлая/тёмная/системная в настройках |
| Канвас | 3 слоя, ластик, фигуры, текст-надпись, толщина из меню (без давления), JSON-SVG + PNG/SVG |
| Снапшоты | не чаще 15 минут, до 5 версий на страницу |
| Синхронизация | папка + WebDAV (переключатель в настройках) |
| Иконка | favicon: «its» надстрочным + «n» |
| Стек | TypeScript + Preact + esbuild, без CDN |

## Git

Ветка `feat/itsnotes` в локальном клоне `ItsLiventsev/workspace` (`git-workspace/`).
Push не выполнялся — `gh` на машине не авторизован; для отправки: `git push -u origin feat/itsnotes`.
