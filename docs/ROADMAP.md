# itsnotes — анализ и роудмап развития

Обновлено: 2027-01-01. Дополняет [TZ.md](TZ.md).

## 1. Что уже есть

- **Редактор**: блоки h1–h3, p, списки, todo, quote, code, callout, divider, image, canvas, pdf, **table** (markdown-таблица), **db** (база данных), **mermaid** (диаграмма); `/`-меню; markdown-сокращения; undo/redo; вставка markdown-текста из буфера; теги страницы.
- **Вставка изображений**: Ctrl+V из буфера или перетаскивание файла в блок (data URL в блоке `image`); просмотр и печать показывают картинку.
- **Контекстное меню блока**: дублировать, удалить, переместить вверх/вниз, преобразовать в текст/заголовок/список/задачу/цитату/заметку/код. **Тосты-уведомления** об операциях и сохранении.
- **Просмотр страницы**: режим «Просмотр» с inline-рендером (`**жирный**`, `*курсив*`, `` `код` ``, `~~зачёркнутый~~`, `==выделение==`, ссылки, wiki-ссылки `[[Страница|подпись]]`); клик по `[[…]]` открывает существующую страницу или создаёт новую.
- **Оглавление (TOC)** из заголовков h1–h3 и **обратные ссылки** («Упоминается в: …»).
- **Поиск и замена на странице** (Ctrl+F: счётчик «1 из N», «Далее», «Заменить», «Заменить все», учёт регистра), **хлебные крошки** пути страницы, **drag-and-drop страниц в дереве** (вложить в страницу или вернуть в корень).
- **Палитра команд** (Ctrl+K): новые страницы и шаблоны, поиск, настройки, темы, переключатель панели, синхронизация, команды плагинов.
- **Диффы в истории версий**: выбор снимка показывает изменения «Снимок → Текущая версия» (добавлено / удалено / без изменений).
- **Автосинхронизация WebDAV** раз в 5 минут, пока приложение открыто (опция в настройках WebDAV).
- **Канвас v2**: 3 слоя с именами, прозрачностью, блокировкой и видимостью; фон (сетка/точки/линии); инструмент «Выделение» рамкой и **лассо** с групповым перемещением и удалением; **копирование/вставка объектов** и **порядок слоёв** (на передний/задний план); вставка картинки на холст (data URL) и экспорт выделения PNG/SVG; перо/маркер/карандаш, ластик, фигуры, текст-надпись, экспорт PNG/SVG, JSON-скетчи.
- **PDF**: вставка файла из буфера или drag&drop в блок (data URL), превью через `iframe` в редакторе и просмотре, встраивание в печать/экспорт HTML.
- **ИИ по блоку**: пункт «ИИ: обработать блок» в контекстном меню блока открывает панель ИИ с текстом выбранного блока («Источник: выбранный блок»).
- **Страницы**: `.md` с frontmatter, вложенность (parent), перемещение, дублирование, удаление, избранное, недавние; **шаблоны** (встреча, конспект, план проекта, чек-лист дня, дневник, ретроспектива); поиск Ctrl+P с **группировкой по страницам и счётчиком совпадений**; история версий (снапшоты); экспорт MD/PDF/ZIP.
- **Базы данных** (блок `db`, JSON в ```` ```itsnotes-db ````): свойства text / number / select / multi / date / checkbox / url; 6 представлений — таблица, доска, список, галерея, календарь, диаграмма (SVG); фильтр, сортировка, добавление записей и свойств, удаление записей.
- **ИИ-помощник**: OpenAI / OpenRouter / Ollama / свой OpenAI-совместимый endpoint; настройки (base URL, модель, ключ, температура), «Проверить ИИ»; действия в редакторе — сводка, улучшить текст, раскрыть, продолжить, тезисы, перевести; результат можно вставить в конец или заменить страницу.
- **Кастомизация**: светлая/тёмная/системная тема; 7 акцентных палитр (Сталь, Терракота, Олива, Слива, Фиолет, Охра, Зелень); 5 вариантов шрифта (Голос, Unbounded, Системный, С засечками, Моноширинный); размер текста 13–22 px; плотность (компактная/обычная/просторная); скругление углов 0–20 px.
- **Плагины**: реестр с открытым API `window.itsnotesPlugins` (`register`, `commands`, `slashItems`, `themes`, `blockTypes`, вкл/выкл в настройках); встроенные примеры «Счётчик слов» и «Таймер фокуса».
- **Навигация**: дерево с раскрытием и библиотека с фильтром/сортировкой/тегами; сворачивание сайдбара (кнопка и Ctrl+Shift+B).
- **Синхронизация**: WebDAV pull/push с конфликт-копиями; переключатель «папка / WebDAV» в настройках.
- **Оболочки**: браузер (localStorage), Electron (папка vault), Capacitor Android (APK), **PWA** (manifest, service worker, иконка в `dist/`).
- **Интерфейс**: единое меню на всю высоту (бренд только в шапке сайдбара, верхняя панель — над контентом, кнопка панели появляется при сворачивании); **чистое меню без дублей**: быстрые действия «Поиск / Новая страница», секция «Закреплённые», одна секция «Страницы» с компактными иконками вида и сортировки, подвал «Настройки» и переключатель темы; плоские строки страниц с иконками; **иконочный тулбар редактора** (9 кнопок с `title`/`aria-label`); настройки в две колонки с иконками разделов (Синхронизация, Внешний вид, ИИ-помощник, Плагины); модальные диалоги подтверждения и ввода вместо `confirm`/`prompt`; статус сохранения «Сохранено» и кнопка «В облако» (WebDAV); справка по горячим клавишам «?»; собственные SVG-иконки; **View Transitions** и микро-анимации (отключаются при `prefers-reduced-motion`).
- **Комментарии и правая панель (док)**: выделение фрагмента → «Комментировать» с подсветкой цитаты (CSS Highlight API), ответы, решение, удаление, хранение в frontmatter `comments`; док (Ctrl+Shift+D) с вкладками Комментарии / Оглавление / Связи / ИИ; ИИ-панель встроена в док.
- **Связи и встраивания (Obsidian-стиль)**: `@` — упоминания страниц, `#` — инлайн-теги (подсказки, поиск по тегам), `[[…]]` — wiki-ссылки, `![[…]]` — встраивание содержимого страницы (редактор и просмотр, защита от циклов); исходящие и обратные ссылки в доке.
- **Теги и иконки**: пастельные цвета тегов по хэшу (8 цветов, тёмная тема); иконки страниц (60 эмодзи + 23 SVG-иконки, 9 цветов, свой эмодзи), отображаются в редакторе, сайдбаре, крошках и связях.
- **Таблицы и структура**: визуальный редактор таблиц (сетка, строки/столбцы, выравнивание, сортировка, фильтры по столбцам, прокрутка, закреплённая шапка, плотность, настройки), ядро `core/table.ts`; сворачиваемые разделы h1–h3; двойной клик по пустому месту страницы создаёт блок в этой точке.
- **Канвас**: иконочный тулбар в стиле markboard с горячими клавишами, блокировка слоя, скрываемая панель слоёв, действия выделения в иконках.
- **Ядро `src/core/diff.ts`** (построчный LCS-diff, чанки, HTML, сводка) используется в истории версий; готово для UI разрешения конфликтов синхронизации.

## 2. Анализ: что ещё можно добавить

### 2.0. Ориентиры (разбор загруженных референсов)

Загружены и разобраны по коду 8 проектов (`C:\Users\liven\Downloads\Новая папка (2)`). Пути к образцам указаны от корня проекта.

| Проект | Стек | Лицензия | Что даёт itsnotes |
|---|---|---|---|
| **AFFiNE** (`AFFiNE-canary`) | TS-монорепо, Lit (BlockSuite) + React, Yjs | MIT (ядро/BlockSuite/frontend; backend — своя) | Блочная модель и канвас (edgeless): выделение диапазонов ячеек, clipboard TSV, drag-to-fill, статистика колонок, quicksearch (cmdk), drag-handle, slash-menu, icon-picker, мобильные свайп-меню и TOC-шторка. Образцы: `blocksuite\affine\blocks\table\src\{selection-controller,table-keymap}.ts`, `blocks\data-view\src\view-presets\table\pc\controller\{selection,clipboard,drag-to-fill}.ts`, `stats\column-stats-bar.ts`, `blocksuite\affine\widgets\{slash-menu,drag-handle,toolbar}`, `packages\frontend\core\src\modules\quicksearch`, `...\mobile\components\{swipe-menu,toc-menu}`. |
| **Docmost** (`docmost-main`) | React 19 + Tiptap 3/ProseMirror + Yjs | AGPL-3.0 (кроме `packages/ee` — enterprise) | Только идеи/паттерны: таблицы (изменение ширины столбцов, липкая шапка, dnd), комментарии-аннотации с декорациями, шаблоны с плейсхолдерами, details/tabs/columns, bubble-menu и fixed-toolbar, диффы истории с переходами, поиск-замена. Образцы: `packages\editor-ext\src\lib\table\{table.ts,header-pin\*,utils\column-widths.ts}`, `lib\comment\{comment.ts,comment-decoration.ts}`, `lib\{details,tabs,columns}.ts`, `lib\template-placeholder.ts`, `apps\client\src\features\editor\components\{bubble-menu,fixed-toolbar,table,slash-menu,block-handle}`, `features\page-history\utils\block-anchor.ts`. |
| **Eidos** (`eidos-dev`) | TS/React + SQLite (wasm/node) + Rust-хост, Lexical | AGPL-3.0; пакеты `eidos-file`, `eidos-file-ui` — MIT | Реляционная «таблица» в одном файле: 17 типов полей, formula/lookup/relation, сохранённые view с фильтрами/сортировками/скрытием/статистикой, CSV-импорт с типами и экспорт view, markdown с callout/wikilink/embeds/сносками, реестр горячих клавиш, клавиатурная навигация меню. Образцы: `packages\eidos-file\src\{types,formula,query,csv}.ts`, `packages\eidos-file-ui\src\{eidos-file-grid,eidos-file-query-toolbar,eidos-file-csv-export}.tsx`, `packages\markdown\src\features\vault-blocks\callout.ts`, `packages\markdown\src\shortcuts\shortcut-registry.ts`, `packages\eidos-file-ui\src\ui\menu-navigation.ts`. |
| **Lydie** (`lydie-main`) | Bun, React 19, Tiptap 3 + Plume, SQLite-ядро, Electron | AGPL-3.0; пакеты `markdown`, `editor`, `ui`, `contract` — MIT | Notion на папке Markdown: `!folder` — источник истины, БД — перестраиваемый индекс; коллекции-`.base` (Obsidian Bases) с фильтрами AND/OR, относительными датами и формулами; свойства в frontmatter; Ctrl+P с fuzzy + frecency и режимами `#`/`>`; настройки с поиском; motion-хук reduced-motion; иконки/эмодзи в `icon:`; 3-way merge и сохранение изменённых диапазонов; шаблоны как скрытые страницы; итоговая строка таблицы. Образцы: `packages\bridge-fs\src\{scan,bridge,databases,version-store}.ts`, `packages\contract\src\database\{base,formula-functions}.ts`, `packages\markdown\src\{save-changes,reconcile,merge3}.ts`, `plugins\databases\src\{FilterBuilder,ViewChips,Toolbar,formula-reference,tabs-model}.tsx`, `plugins\databases\src\table\{SummaryRow,table-import}.tsx`, `plugins\quick-switcher\src\ranking.ts`, `plugins\properties\src\PropertiesPanel.tsx`, `plugins\page-decor\AGENTS.md`, `packages\ui\src\motion.ts`. |
| **Oxynote** (`oxynote-main`) | Nuxt/Vue + Tiptap, Go-бэкенд, ECharts, Yjs | Apache-2.0 | Живые метрики/логи блоками с атрибутами (queries, thresholds, unit, timeRange, refreshInterval) и TTL-кэшем; черновики/ветки и ревью-диффы (draft → diff → approval) с блочным LCS-диффом и table-merge; переменные `$key`; `/`-меню с группами и markdown-шорткатами; MCP/ассистент. Образцы: `web\app\components\editor\blocks\metrics\{index,LineChart,simulation}.*`, `...\blocks\logs\*`, `...\editor\diff\{lcs,diff-decorations,compute-merged-document,table-merge}.*`, `web\app\utils\variable.ts`, `...\editor\slash\items.ts`, `server\core\internal\datasource\runner.go`. |
| **Textus** (`Textus-main`) | Tauri 2 (Rust) + React 19 + Milkdown/CodeMirror 6 | MIT | `propose_edit` → принятие по одной правке → один undo (Write/Review); палитра команд из меню + реестра (с путём «File › Format › Heading» и клавишами); плагины с манифестом, правами и отдельным host; motion-токены, FLIP, `usePresence`; поиск по настройкам через DOM-строки; find/replace по шагам; экспорт (standalone HTML, print CSS + пагинация); roundtrip-корпус `.md`; подсветка текущего раздела в оглавлении. Образцы: `docs\design\ai-proposals.md`, `docs\design\plugins.md`, `src\shell\command-palette.ts`, `src\ui\registry\commands.ts`, `src\ui\motion\{motion-tokens.css,flip.ts,usePresence.ts}`, `src\panels\settings\settings-search.ts`, `src\panels\export\{standalone-html.ts,print.css,paginate.ts}`, `src\panels\files\outline-current.ts`, `scripts\roundtrip-corpus\`. |
| **PrivacyNotes** (`PrivacyNotes.app-main\PrivacyNotes.app-main`) | pnpm-монорепо, React 19, Tiptap 3, Dexie, Tauri 2 (desktop+Android/iOS) | AGPL-3.0 (ранние `crypto/*.ts` — MIT) | Приватность: BIP-39 → HKDF, XChaCha20-Poly1305, PIN на PBKDF2 (600k), WebAuthn PRF/нативный ключ, app-lock с таймаутом, тревожный PIN, шифрование покоя (middleware Dexie), шифрованный бэкап, одноразовый шеринг (ключ в `#`), Android: FLAG_SECURE, автоочистка буфера, back-жест с прогрессом. Образцы: `crypto\{crypto,blob}.ts`, `application\packages\web\src\{biometric\*,pin.ts,useLockGate.ts,localSeal.ts,duressWipe.ts,burnShare.ts}`, `application\packages\desktop\src-tauri\gen\android\...\MainActivity.kt`. |
| **writedown** (`writedown-main`) | Next.js 14 + Tiptap 2 + Jotai + Firebase | AGPL-3.0; `@tiptap-pro/*` — коммерческие | Toggle/details-блоки, эмодзи-пикер, KaTeX-математика, уникальные id блоков, code-lowlight, карточки ссылок (link preview), экспорт PDF (html2pdf — не тащить), публикация/OG, PWA, Lottie (не тащить). Образцы: `components\dashboard\TextArea\index.tsx`, `pages\_app.tsx`, `styles/code-block.css`, `components\LinkPreview.tsx`. |
| Ранее изученные | — | — | **EdgeEver** (WYSIWYG↔Markdown, многомерные таблицы, ревизии), **Yonote** (14 типов свойств, связи, Mermaid, бесконечные доски, ИИ-действия), **markboard** (Excalidraw: scene/element, 러ссо, буфер, z-order), стилевые референсы («формуляр», Docmost, Colanode, Lastport, AFFiNE). |

**Лицензии и правила заимствования.** Код можно перенимать только из MIT/Apache-2.0-частей (AFFiNE core/BlockSuite/frontend, Textus, Oxynote, пакеты `eidos-file*` и `markdown/editor/ui/contract` из Lydie) с сохранением copyright. Проекты под AGPL-3.0 (Docmost, Eidos-приложение, Lydie-приложение, PrivacyNotes, writedown) — только идеи, сценарии и паттерны, без копирования кода; `@tiptap-pro/*` и `packages/ee` — коммерческие.

### 2.1. Навигация и структура
- **Порядок страниц внутри уровня** — DnD для вложения сделан; перетаскивание для порядка среди соседей — остаётся.
- **Свойства страницы** — панель типизированных свойств из frontmatter (текст/число/дата/чекбокс/select/multi-select/url, «чужие» ключи, добавление в коллекцию) по образцу `L\plugins\properties\src\PropertiesPanel.tsx`; сейчас только теги и (icon, iconColor).
- **Разделы/коллекции** — верхний уровень тегов или папки-разделы + фильтр; сейчас плоские теги.
- **Ctrl+P** — fuzzy + frecency, подсказки при пустом запросе, режимы `#заголовок` и `>команда`, создание при отсутствии точного совпадения (`L\plugins\quick-switcher\src\ranking.ts`); сейчас простое вхождение подстроки.
- **Ctrl+K** — палитра из модели меню + реестра команд с путём и клавишами, без дублей (`Textus\src\shell\command-palette.ts`); сейчас ручной список.
- **Шаблоны с плейсхолдерами** (подсказки-заполнители и переменные, `Docmost\packages\editor-ext\src\lib\template-placeholder.ts`); сейчас статические шаблоны.
- **Недавние/избранное** — лимиты и «показать все», сворачивание секций с запоминанием.
- **Мобильная навигация** — свайп-меню и TOC-шторка (`AFFiNE ...\mobile\components\{swipe-menu,toc-menu}`), touch-drag блоков.

### 2.2. Редактор и markdown
- **Инлайн-форматирование в редакторе** — сейчас текст хранится и редактируется как markdown-исходник, рендер только в «Просмотре». Переделать: bubble-toolbar по выделению (жирный/курсив/код/ссылка/подсветка/цвет) и/или WYSIWYG-инлайн при источнике истины `.md` (`Docmost ...\{bubble-menu,fixed-toolbar}`, `AFFiNE ...\widgets\toolbar`).
- **Пузырьковая панель выделения** — сейчас только «Комментировать»; добавить форматирование и «ИИ по выделению».
- **Drag-handle блока** с меню, перетаскиванием и цветами (`Docmost ...\block-handle\*`, `AFFiNE ...\drag-handle`) — сейчас `⋮⋮` и меню по правой кнопке.
- **Формулы KaTeX** ($…$ и блок) с ленивым рендером и кэшем HTML (`Textus\src\editor\math`, `writedown`); сейчас нет.
- **Toggle/details-блок**, многоколоночные раскладки и вкладки (`Docmost\packages\editor-ext\src\lib\{details,columns,tabs}.ts`); сворачиваемые разделы по заголовкам уже есть.
- **Сноски** (`Eidos\packages\markdown\src\features\wikilink`, footnotes), карточки ссылок (`writedown\components\LinkPreview.tsx`, в Electron — fetch из main).
- **Нумерованные списки с продолжением нумерации**; вложенность через Tab (частично есть indent).
- **PDF и файлы на диск** — PDF-превью и вставка из буфера/drop сделаны (data URL); хранение файлов на диске в сторе вместо data URL — остаётся.
- **Roundtrip-корпус `.md`** — регресс-тесты «serialize → parse → serialize» на реальных заметках (`Textus\scripts\roundtrip-corpus`, `save-roundtrip.test.ts`); сейчас отдельные тесты.
- **Виртуализация длинных страниц/блоков** (`L\plugins\databases\src\table\virtual.ts`); сейчас все блоки рендерятся целиком.

### 2.3. Канвас
- **Сделано**: слои (имя/прозрачность/блокировка/видимость), фон (сетка/точки/линии), выделение рамкой и лассо, копирование/вставка, порядок слоёв, вставка картинки, экспорт PNG/SVG и выделения, иконочный тулбар с горячими клавишами, скрываемая панель слоёв.
- **Undo/redo внутри канваса** (сейчас только общая история страницы).
- **Resize-маркеры** для фигур/картинок, обрезка изображений.
- **Коннекторы/стрелки между объектами**, привязка к сетке, группировка (`AFFiNE\blocksuite\affine\blocks\surface` / edgeless, markboard/Excalidraw).
- **Карточки-заметки и бесконечные доски** (вставка страницы на холст, как в Yonote/AFFiNE).

### 2.4. Синхронизация
- **3-way merge/LCA** и сохранение только изменённых диапазонов вместо «конфликт-копии» (`Lydie\packages\markdown\src\{save-changes,reconcile,merge3}.ts` — пакет MIT).
- **UI разрешения конфликтов с diff** (ядро `core/diff.ts` готово; заменить простой выбор «локально/сервер» на построчный merge).
- **Ревью-ветки**: черновик → блочный diff → approve → merge (`Oxynote ...\editor\diff\{lcs,table-merge,compute-merged-document}`, Apache-2.0).
- **Watcher внешних изменений** в папке (Electron) и перестройка индекса (`Lydie\packages\bridge-fs\src\native-watch.ts`); «папка — источник истины, кэш перестраиваем».
- **Автосинхронизация** по таймеру сделана (5 мин); по изменению — остаётся.
- **Живой прогон Яндекс.Диск WebDAV** (юнит-тесты на моке есть).
- **WebDAV в Electron/Android**: мобильная запись в папку через SAF не подключена (Android пишет в localStorage).

### 2.5. Платформы
- **Electron**: меню приложения, трей, горячие клавиши, автообновление, установщик, `safeStorage` для ключей (модель `PrivacyNotes ...\phraseAtRest.ts`).
- **Android**: SAF-папка, шеринг в заметку, виджет; приватность — `FLAG_SECURE` на превью в «недавних», автоочистка буфера, back-жест с прогрессом (`PrivacyNotes ...\MainActivity.kt`, `privacyScreen.ts`).
- **PWA** — сделано (манифест, service worker, иконка); проверка на реальном https-хостинге — остаётся.

### 2.6. Дизайн и UX
- **Сделано**: чистое меню без дублей, иконочный тулбар редактора и канваса, правая панель-док (Комментарии/Оглавление/Связи/ИИ), иконки и цвета тегов, модальные диалоги `Dialog`/`askDialog`, тосты, справка, View Transitions, микро-анимации с `prefers-reduced-motion`, настройки в две колонки с иконками разделов.
- **Motion-система**: токены длительностей/кривых, FLIP для панелей/дока/дерева, `usePresence`, hover-reveal контролов (`Textus\src\ui\motion\{motion-tokens.css,flip.ts,usePresence.ts}`, `Lydie\packages\ui\src\motion.ts`, MIT).
- **Настройки с поиском** по разделам и deep-link (`Textus\src\panels\settings\settings-search.ts`); язык RU/EN.
- **Подсветка текущего раздела в оглавлении** при прокрутке (`Textus\src\panels\files\outline-current.ts`).
- **Палитра команд**: подключить `slashItems()` плагинов и темы к меню редактора/палитре.
- **Анимации**: ripple/переходы, drag-indicator и drop-indicator (`AFFiNE ...\components\src\{drop-indicator,block-selection}`).
- **Доступность**: aria-атрибуты, фокус-ловушки в диалогах, клавиатурная навигация меню (`Eidos\packages\eidos-file-ui\src\ui\menu-navigation.ts`).

### 2.7. Качество
- **E2E-тесты** (Playwright) для ключевых сценариев; визуальные скриншоты панелей (`Textus playwright.shots.config.ts`).
- **Бенчмарки** набора/скролла/больших документов (`Textus\bench\*`).
- **Проверка на реальном WebDAV-сервере**; **i18n**; импорт Samsung Notes.

### 2.8. ИИ, базы данных, плагины — развитие
- **БД v2**: типы `relation`/`lookup`/`formula`/`rating`/`progress`/`file`/`createdTime`, связи между базами, представление «Лента» и «Форма», сохраняемые view с filter/sorts/hidden/statistics, итоговая строка по колонкам, шаблоны записей, CSV-импорт с типами и экспорт текущего view (`Eidos\packages\eidos-file\src\{types,formula,query,csv}.ts`, `eidos-file-ui\number-format-bar.tsx`, `Lydie\plugins\databases\src\{tabs-model,templates}.ts`, `table\{SummaryRow,table-import}.tsx`).
- **Формулы как в Obsidian Bases**: `note.*`, `file.*`, `formula.*`, справочник с сигнатурами и вставкой в курсор (`Lydie\packages\contract\src\database\formula-functions.ts`, `plugins\databases\src\formula-reference.ts`, MIT-пакеты).
- **Sidecar-файлы БД** в духе `.base` и встраивание `![[Имя.base#View]]` (`Lydie\packages\contract\src\database\base.ts`, `templates\reading-list\...\Books.base`).
- **Живые блоки**: ```` ```metric {json} ```` (queries, thresholds, unit, timeRange, refreshInterval) и логи с рендером inline SVG/Canvas, TTL-кэш, singleflight, демо-симуляция (`Oxynote web\app\components\editor\blocks\{metrics,logs}`, `server\core\internal\datasource\runner.go`, Apache-2.0).
- **Переменные `$key`** со встроенными `$metric_range`/`$metric_refresh` в frontmatter/панели (`Oxynote web\app\utils\variable.ts`, `components\variables\Panel.vue`).
- **ИИ**: потоковый ответ (SSE), чат в доке с историей, `propose_edit` с принятием по одной правке и одним undo, режимы Write/Review (`Textus docs\design\ai-proposals.md`), ИИ-поиск, локальные модели Ollama по умолчанию.
- **Плагины 2.0**: манифест, права, отдельный host/изоляция, API с возвратом функции отписки (`Textus docs\design\plugins.md`, `src\plugin-api.ts`); загрузка из vault, страница управления, slash-пункты и темы в UI.

### 2.9. Что переделать, добавить, доработать (итог по коду референсов)

**Переделать (существующее):**
1. **Редактор** — от «markdown-исходника» к инлайн-форматированию с bubble-toolbar; `.md` остаётся источником истины (Docmost/AFFiNE, MIT — AFFiNE).
2. **Синхронизация** — 3-way merge + блочные якоря и диffs-UI вместо конфликт-копии (Lydie MIT-пакет `markdown`, Oxynote Apache-2.0).
3. **Таблицы** — метаданные ширин/типов колонок в frontmatter, выделение диапазонов с TSV-буфером, drag-to-fill, итоги и операторы фильтров (Docmost/AFFiNE, MIT — AFFiNE).
4. **Комментарии** — переякоривание цитаты при правках текста, deep-link на комментарий, фильтр «открытые/решённые», `@`-упоминания (Docmost/AFFiNE).
5. **Хранилище** — индекс/кэш поверх папки (frecency, поиск, backlinks, watcher) по модели «папка — источник истины» (Lydie `bridge-fs`, AGPL — идеи).
6. **Плагины** — API с отпиской, манифест и права (Textus MIT).
7. **Поиск/палитра** — Ctrl+P fuzzy+frecency+режимы `#`/`>`, Ctrl+K с путями и клавишами, поиск по настройкам.
8. **Иконки страниц** — доступ из палитры команд и контекстного меню страницы, а не только у заголовка.
9. **Свойства страницы** — панель типизированных свойств из frontmatter.
10. **Канвас** — undo/redo, resize, коннекторы, привязка к сетке.

**Добавить (новое):**
- Формулы KaTeX, toggle/details, columns/tabs, сноски, карточки ссылок.
- Живые `metric`/`log`-блоки и переменные `$key` (Oxynote).
- БД v2: relation/lookup/formula/rating/progress, `.base`-sidecar и `![[Имя.base#View]]`, CSV-импорт/экспорт view, шаблоны записей.
- ИИ: `propose_edit` accept-by-one + один undo, Write/Review, чат в доке.
- Приватность: app-lock PIN/WebCrypto, шифрованная заметка/бэкап, WebAuthn/biometric, тревожный PIN, Android FLAG_SECURE/буфер/back-жест (PrivacyNotes — идеи).
- Экспорт: standalone HTML, PDF через print CSS + пагинацию, экспорт текущего view.
- Мобильное: свайп-меню, TOC-шторка, touch-drag.
- Ревью-ветки `.md` (draft → diff → approve).

**Доработать (качество):**
- Roundtrip-корпус `.md` и тесты сохранения; виртуализация длинных страниц/таблиц; motion-токены и FLIP; e2e и бенчмарки; клавиатурная навигация меню; подсветка текущего раздела в оглавлении.

**Итог по лицензиям:** перенимать код — только MIT/Apache-2.0 (AFFiNE core, Textus, Oxynote, MIT-пакеты Eidos и Lydie) с сохранением copyright; из AGPL-проектов (Docmost, Eidos-app, Lydie-app, PrivacyNotes, writedown) — только идеи и паттерны; `@tiptap-pro/*` и `packages/ee` не копировать.

## 3. Роудмап по версиям

### v0.2 — «Полировка навигации» (сделано)
- Анимированный переключатель темы, анимации появления, контекстное меню, сворачивание сайдбара.
- Вложенность страниц, перемещение, дублирование, удаление, сортировка, теги.
- Дерево и библиотека разведены по назначению.
- Markdown-вставка из буфера.

### v0.3 — «Редактор v2» (сделано)
- Inline-рендер markdown и режим «Просмотр», таблицы, wiki-ссылки + backlinks, TOC.
- Шаблоны страниц, группированный поиск со счётчиком совпадений.

### v0.3.1 — «ИИ, БД, кастомизация» (сделано)
- ИИ-помощник: провайдеры, настройки, панель действий в редакторе.
- Базы данных: блок `db` с 6 представлениями (таблица, доска, список, галерея, календарь, диаграмма).
- Внешний вид: палитры, шрифты, размер/плотность, скругление; реестр плагинов `window.itsnotesPlugins`.

### v0.3.2 — «Удобство» (сделано)
- Поиск и замена на странице (Ctrl+F), диффы в истории версий.
- Палитра команд (Ctrl+K) с командами плагинов, drag-and-drop в дереве, хлебные крошки.
- Автосинхронизация WebDAV раз в 5 минут (опция в настройках).

### v0.3.3 — «Редактор+, канвас v2, PWA» (сделано)
- Тосты; контекстное меню блоков (дублировать/удалить/переместить/преобразовать); вставка изображений из буфера и drag&drop.
- Mermaid-диаграммы (```` ```mermaid ````, `/`-меню, превью в просмотре).
- Канвас v2: слои (имя/прозрачность/блокировка/видимость), фон (сетка/точки/линии), выделение рамкой с групповым перемещением и удалением.
- PWA: manifest, service worker, иконка в `dist/`.
- Интерфейс: сайдбар в стиле «формуляра», статус «Сохранено» и кнопка «В облако», справка по горячим клавишам, набор SVG-иконок.

### v0.3.4 — «Стиль и полировка» (сделано)
- Единое меню на всю высоту: бренд только в сайдбаре, верхняя панель над контентом; плоские строки страниц с иконками.
- Настройки в две колонки (как в AFFiNE): разделы слева, содержимое справа.
- Модальные диалоги `Dialog` для переименования, удаления и конфликта синхронизации (вместо `confirm`/`prompt`).
- Канвас: вставка картинки на холст, экспорт выделения PNG/SVG.

### v0.4 — «Канвас+, редактор+, чистое меню» (сделано)
- Чистое меню по референсам: убраны дубли («Недавние», поле фильтра, теги-чипы, тяжёлый переключатель вкладок); быстрые действия «Поиск / Новая страница», «Закреплённые» без повтора, одна секция «Страницы» с иконками вида и сортировки, минималистичный подвал.
- Иконочный тулбар редактора и иконки в разделах настроек; View Transitions для переходов между страницами, микро-анимации, `prefers-reduced-motion`.
- PDF: вставка из буфера/drag&drop, превью `iframe` в редакторе и просмотре, встраивание в экспорт.
- ИИ по блоку: «ИИ: обработать блок» в контекстном меню → панель ИИ с текстом блока.
- Канвас (по мотивам markboard/Excalidraw): лассо-выделение, копирование/вставка объектов, порядок слоёв.

### v0.5 — «Комментарии, правая панель, связи, таблицы» (сделано)
- Комментарии как в Word: выделение фрагмента → «Комментировать», подсветка цитаты (CSS Highlight API), ответы, решение, удаление; хранение в frontmatter `.md` (`comments`).
- Правая панель-док (Ctrl+Shift+D): вкладки Комментарии / Оглавление / Связи / ИИ (ИИ-панель перенесена внутрь дока), бейдж нерешённых.
- Связи как в Obsidian: `@` — упоминание страницы, `#` — тег (подсказки, поиск по тегам), `[[…]]` — wiki-ссылка, `![[…]]` — встраивание (наследование) содержимого страницы (редактор и просмотр, защита от циклов); исправлены исходящие ссылки, обратные ссылки и теги с учётом инлайн-тегов.
- Чистое меню: из сайдбара убраны дубли (поиск, настройки, тема, подвал), в тулбаре редактора оставлены действия страницы + переключатель дока.
- Цвета тегов: пастельные чипы по хэшу тега (редактор, инлайн-теги, док, просмотр), тёмная тема.
- Иконки страниц: базовый набор эмодзи и SVG-иконок, выбор цвета, пикер; отображаются в редакторе, сайдбаре, крошках и связях.
- Визуальный редактор таблиц: сетка вместо markdown, добавление/удаление строк и столбцов, выравнивание, сортировка по столбцу, фильтры, горизонтальная/вертикальная прокрутка, закреплённая шапка, плотность, чередование строк (ядро `core/table.ts` + тесты).
- Сворачиваемые разделы страницы (по заголовкам h1–h3); двойной клик по пустому месту страницы создаёт блок в этой точке.
- Канвас в стиле markboard: иконочный тулбар с горячими клавишами-подсказками, группы инструментов, блокировка слоя, скрываемая панель слоёв, действия выделения и экспорт в иконках.

### v0.6 — «Редактор: форматирование и блоки» (в работе)
- ✅ Bubble-toolbar по выделению: инлайн-форматирование (жирный/курсив/код/выделение/зачёркнутый/ссылка), «ИИ по выделению», «Комментарий» — в одной панели; `.md` остаётся источником. По пути исправлен подсчёт смещений для выделений на элементе (тройной клик/selectNodeContents).
- ✅ Drag-handle блока: клик открывает меню блока (13 пунктов) без правой кнопки, расширенная подсказка. Осталось: цвета/перенос в меню ручки.
- ✅ Roundtrip-корпус `.md` (serialize → parse → serialize): `src/core/roundtrip.test.ts` (5 тестов, 3 заметки + комментарии); нормализованы пустые `parent/created/edited` и порядок полей комментариев.
- ✅ Визуальное `/`-меню: 7 групп (Заголовки, Списки, Основные, Медиа, Структура, Расширения, Вставка), 29 пунктов с иконками и подсказками клавиш/разметки, карточка-превью с описанием, поиск «/ Введите для поиска», навигация ↑↓/Enter/Tab (по референсу Yonote).
- ✅ Новые блоки (редактор + просмотр + `.md` + roundtrip): **Вложенные документы** (список дочерних страниц `parent === ключ страницы`, клик открывает), Аудио/Видео (URL + плеер), Ссылка-карточка, Сворачиваемый блок (`:::toggle`), Блок формул LaTeX (` ```math `) с живым предпросмотром, Разрыв страницы (печать/PDF), варианты callout (Предупреждение/Совет), вставка текущей даты/времени.
- ✅ Формулы: лёгкий рендерер `core/math.ts` (дроби, корни, степени/индексы, греческие буквы, операторы, `\text`, группы, переносы) + инлайн `$…$` в markdown-рендере (внутри кода не срабатывает).
- ✅ Шаблоны с плейсхолдерами: `{{date}}`, `{{time}}`, `{{datetime}}`, `{{title}}` подставляются при создании страницы (в заголовке и в текстах/подписях блоков; `core/templates.ts`, тесты); задействованы в «Встреча», «Чек-лист дня», «Дневник»; плитки и палитра показывают уже подставленную дату.
- ✅ Блок «Колонки 2–4»: `core/columns.ts` (+6 тестов), хранение ` ```itsnotes-columns ` (JSON), сетка колонок в редакторе (+/− колонка, 2–4), рендер `.md-columns` в просмотре, пункты `/`-меню «2 колонки», «3 колонки», «4 колонки» (всего в меню 32 пункта).
- ⏳ Сноски; карточки ссылок с превью; виртуализация длинных страниц.
- ⏳ Не реализованы из меню референса: вкладки, синхронизированный блок, поле ввода, график, встреча, упоминание пользователя, аудио/видеофайлы на диске.

### v0.7 — «Таблицы v2, свойства, поиск» ✅
- ✅ Таблицы v2 (`core/table.ts` 30 тестов + `TableBlock.tsx`): выделение диапазона ячеек мышью, копирование/вставка TSV и Markdown (Ctrl+C/Ctrl+V на таблице + кнопки «Копировать»/«MD»/«Очистить»), протяжка drag-to-fill за ручку выделения, изменение ширины столбцов перетаскиванием (ширины, типы колонок и итоговые функции хранятся в служебном комментарии `<!-- itsnotes-table {…} -->` внутри блока и переживают перезагрузку), типы колонок (текст, число, дата, флажок), итоговая строка (сумма, среднее, минимум, максимум, количество), расширенные фильтры с операторами (содержит, не содержит, =, ≠, >, ≥, <, ≤, пусто, не пусто) и режимом «И/ИЛИ».
- ✅ Свойства страницы: неизвестные ключи frontmatter сохраняются в `Page.properties` (кириллица поддерживается), вкладка «Свойства» в правом доке — просмотр/редактирование/добавление/удаление, команда в палитре; 3 roundtrip-теста. Типизированные редакторы (`core/props.ts`, 9 тестов): текст, число, дата, чекбокс, ссылка, выбор и мультивыбор; тип выбирается у свойства (сохраняется в `itsnotes.proptypes`), общие значения для подсказок select/multi собираются со всех страниц по частоте (`collectPropValues`).
- ✅ Ctrl+P: fuzzy-ранжирование заголовков и тегов (`core/ranking.ts`, 12 тестов), frecency (частота + затухание за 14 дней; учёт открытий в `itsnotes.frecency`), пустой запрос — частые/недавние страницы, режим `#` — поиск по заголовкам h1–h3 с переходом к блоку, режим `>` — переход к палитре команд, «＋ Создать страницу „запрос“» при отсутствии точного совпадения.
- ✅ Синхронизация тегов: `core/tagSync.ts` (8 тестов) — индекс тегов по всем страницам (свойства `page.tags` + инлайн `#теги`, `pageAllTags`), `suggestTags` (подстрока без учёта регистра, совпадения с начала, порядок по частоте, исключение уже добавленных на страницу), `canonicalTag` (приведение к существующему написанию). В поле «+ тег» редактора — выпадающий список существующих тегов со счётчиком страниц, клавиатура ↑↓/Enter/Tab/Esc и выбор мышью; тег с другим регистром приводится к существующему написанию. Инлайн-подсказки `#` — в частотном порядке, с числом страниц.
- ✅ Ctrl+K из модели меню (`core/menu.ts`, 5 тестов): палитра команд строится из `MENU_MODEL` (Файл / Вид → Правая панель / Вид → Тема / Синхронизация), у команд показываются путь («Вид → Правая панель») и клавиши (Ctrl+P, Ctrl+Shift+B, Ctrl+Shift+D), поиск идёт по названию, пути, клавишам и ключевым словам.
- ✅ Поиск по настройкам (`core/settingsSearch.ts`, 5 тестов): поле поиска в диалоге настроек, результаты с разделом, переход к нужному разделу и подсветка найденного пункта.
- ✅ Подсветка текущего раздела в оглавлении дока при прокрутке страницы (`.dock-outline__link.is-active`).
- ✅ Комментарии (`core/comments.ts`, 20 тестов): фильтр «Все / Открытые / Решённые», deep-link `#comment=<id>` (открывает страницу, вкладку комментариев и активирует карточку; hash очищается после обработки), кнопка «Ссылка» копирует deep-link, переякоривание цитат при правке текста (точное, регистронезависимое и по пробелам совпадение + приближённый поиск по сохранившимся словам, бейдж «цитата не найдена»).
- Итог: `tsc --noEmit` чисто, **596 тестов в 32 файлах**, сборка `dist/itsnotes.html` ≈ 672 КБ.

### v0.8 — «БД v2 и живые блоки» (ядро готово ✅, UI-интеграция частично)
- ✅ Ядро БД v2 (`core/db2.ts`, 21 тест): расширенные типы свойств `relation`, `lookup`, `formula`, `rating`, `progress`, `file`, `created`, `updated` (нормализация и форматирование), представления «Форма» и «Лента» (`buildFormFields`, `feedItems`), сохраняемые view (`serializeViews`/`parseViews`, `upsertView`/`removeView` с filter/sorts/hidden/statistics), шаблоны записей (`createRecordFromTemplate` с `{{date}}`/`{{time}}`/`{{title}}`).
- ✅ Формулы (`evaluateFormula`) — безопасный вычислитель без eval: `note.*`, `file.*`, `formula.*` (с защитой от циклов), арифметика/сравнения/логика/функции; справочник и автодополнение `formulaSuggestions`; `resolveRelation`/`computeLookup`; sidecar `.base` (`serializeBaseFile`/`parseBaseFile`) и встраивания `![[Имя.base#View]]` (`formatBaseEmbed`/`parseBaseEmbed`).
- ✅ CSV (`parseCsv`, `csvImportToTable` с выводом типов number/date/checkbox/text, `tableToCsv` с экранированием и скрытыми колонками).
- ✅ Живые блоки (`core/live.ts`, 13 тестов): `parseMetricSpec` (```` ```metric {json} ````), `parseLogLines`, подстановка `$key` (`substituteVars`), TTL-кэш (`createTtlCache`), singleflight (`createSingleflight`), демо-симуляция (`simulateSeries`), inline SVG `renderSparklineSvg`/`renderLineChartSvg`.
- ✅ Блок `metric` подключён в приложение: тип `metric` в модели, `.md` (```` ```metric ````), пункт `/`-меню «Живой показатель», редактор (JSON + превью с графиком) и «Просмотр».
- ⏳ Осталось UI-подключение: DatabaseBlock на ядро db2 (формы/лента/CSV-кнопки/формулы в редакторе), встраивания `.base` в рендере, переменные `$key` из контекста страницы.

### v0.9 — «Синхронизация, платформы, приватность» (ядро готово ✅, UI/платформы впереди ⏳)
- ✅ 3-way merge/LCA (`core/merge3.ts`, 18 тестов): `diffLines`, `changedRanges`, `generatePatch`/`applyPatch` (сохранение только изменённых диапазонов), `merge3(base, local, remote)` с автоматическим слиянием непересекающихся правок и конфликтными маркерами; ревью-ветки `draft → diff → approve` (`createReviewDraft`, `reviewDiff`, `approveReview`/`rejectReview`, сериализация черновиков).
- ✅ Приватность (`core/privacy.ts`, 15 тестов, WebCrypto): PIN приложения через PBKDF2 (`hashPin`/`verifyPin`, `normalizeLockConfig`), шифрование текста и бэкапа PBKDF2+AES-GCM (`encryptText`/`decryptText`, `encryptBackup`/`decryptBackup`), WebAuthn-хелперы (`isWebAuthnAvailable`, `buildWebAuthnOptions`, `buildWebAuthnRequestOptions`), тревожный режим (`activatePanic`, `redactText`, `redactPage`, `createPanicPolicy`).
- ✅ Платформенные хелперы (`core/platform.ts`, 11 тестов): шеринг (`buildShareData`/`parseSharePayload`), SAF-пути (`isContentUri`, `normalizeVaultPath`, `safeJoinVault` с защитой от выхода из vault), автоочистка буфера, back-стек (`createBackStack`), жесты (`classifySwipe`, `isTouchDragStart`) и определение возможностей (`detectCapabilities`).
- ⏳ Впереди: подключение merge3 к синхронизации WebDAV и UI ревью-веток; watcher папки в Electron, меню/трей/автообновление/safeStorage; Android SAF-папка, шеринг, FLAG_SECURE, автоочистка буфера, back-жест, свайп-меню и TOC-шторка; app-lock/шифрованная заметка/WebAuthn/тревожный режим в UI; живой прогон Яндекс.Диск WebDAV (требует учётных данных и сети).

### v0.10 — «ИИ-правки и плагины 2.0» (ядро готово ✅, UI-интеграция впереди ⏳)
- ✅ ИИ-правки (`core/aiEdit.ts`, 26 тестов): протокол `propose_edit` (`parseProposedEdits`), применение по одной правке (`applyProposedEdit`, `applyNextEdit`), режимы Write/Review и очередь принятия (`createReviewQueue`, `acceptEdit`/`rejectEdit`/`acceptAllEdits`), один undo (`createUndoRecord`, `UndoStack`), история чата в доке (`createChatStore`), потоковый разбор SSE (`makeSseParser`, `parseSseChunk`, `extractDelta`).
- ✅ Плагины 2.0 (`core/plugins2.ts`, 17 тестов): манифест и права (`parseManifest`, `PluginPermission`), изолированный хост с отпиской и проверкой прав (`createPluginHost`), загрузка из vault (`loadPluginFromFiles` — manifest.json + main.js через `new Function('api','exports',…)`), сборщики пунктов слэш-меню/тем/команд и поиск дублей id (`collectSlashItems`, `collectThemes`, `collectCommands`, `findDuplicateIds`).
- ✅ Канвас-ядро (`core/canvas2.ts`, 18 тестов): undo/redo-стек (`createUndoStack`), коннекторы/стрелки (`routeConnector` — straight/curve/elbow, авто-сторона, стрелка, подпись; `addConnector`/`updateConnector`/`removeConnector`), привязка к сетке (`snapToGrid`, `snapPoint`, `snapRect`), resize-маркеры (`hitResizeHandle`, `resizeRect`, `handlePositions`, `keepAspect`).
- ⏳ Впереди UI-подключение: чат в доке с SSE и принятием правок по одной, загрузка плагинов из vault и их `slashItems()`/темы в меню и палитре, коннекторы/сетка/undo-redo/resize в `SketchCanvas`.
- Итог: `tsc --noEmit` чисто, **735 тестов в 40 файлах** (было 596 в 32), сборка `dist/itsnotes.html` ≈ 683 КБ.

### v1.0 — «Экспорт, качество, релиз»
- Экспорт: standalone HTML, PDF через print CSS + пагинация, экспорт view; импорт Samsung Notes.
- E2E (Playwright), бенчмарки набора/скролла/больших документов, визуальные скриншоты панелей; motion-токены и анимации внедрены (motion v2: токены `--motion-*`, кривые out/in-out/spring/snap, keyframes `m-*`, hover/press для кнопок и иконок, вход/выход тостов, оверлеи, панели, блоки, таблицы, reduced-motion), FLIP — впереди; доступность и клавиатурная навигация; i18n (RU/EN).
