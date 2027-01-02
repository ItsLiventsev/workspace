# Дизайн-система itsnotes

Документ описывает визуальные токены, типографику, отступы, движение, адаптивность и правила доступности.
Источник правды для токенов — `src/styles/tokens.css`, прикладные правила — `src/styles/app.css`.
Проверка контраста и наличия ключевых возможностей CSS автоматизирована в `src/core/designTokens.test.ts`.

## 1. Цвет и токены

Токены объявлены в `:root` (светлая тема) и переопределяются в `:root[data-theme='dark']` (тёмная тема).
Прикладной код использует только переменные `--hn-*` и `--ws-*`; одноразовые hex/rgba заменяются на токены или `color-mix()`.
Светлая палитра — чистая нейтральная (Notion/Offidia): белый фон и поверхности `#ffffff`, серые панели/утопленные области `#f7f7f7`, hover `#f2f2f2`, active `#e8e8e8`, границы `#e9e9e9`/`#d9d9d9`; тёплый бежевый убран. Меню и диалоги — белые (`--hn-menu`), сайдбар — `#f7f7f7`, акцент — синий `#1f5bd6`.

### Базовые поверхности и текст (`--hn-*`)

| Токен | Назначение |
|---|---|
| `--hn-bg` | основной фон страницы |
| `--hn-surface` | поверхность карточек, панелей, кнопок |
| `--hn-sunk` | утопленные области (поля, вкладки, код) |
| `--hn-paper` | фон листа/превью |
| `--hn-panel` | фон боковых панелей и топбара |
| `--hn-ink` | основной текст |
| `--hn-ink-2` | вторичный текст |
| `--hn-muted` | подписи, плейсхолдеры, метаданные |
| `--hn-line` / `--hn-border` | основные границы (`--hn-border` — алиас `--hn-line` для старых правил) |
| `--hn-line-2` | усиленные границы |
| `--hn-control-line` | границы интерактивных контролов |
| `--hn-focus` | цвет фокус-кольца |
| `--hn-menu` | фон контекстных меню, палитры, поиска и диалогов (`#ffffff` / `#242424`) |
| `--hn-hover` | фон hover-состояний строк, пунктов меню и кнопок (`#f2f2f2` / `#2c2c2c`) |
| `--hn-active` | фон активного пункта сайдбара/настроек (`#e8e8e8` / `#343434`) |
| `--hn-shadow-1`, `--hn-shadow-2` | тени карточек и поповеров |

### Семантические цвета и их мягкие фоны

| Семейство | Основной | Мягкий фон | Смысл |
|---|---|---|---|
| Clay | `--hn-clay` | `--hn-clay-soft` | ошибка, опасное действие |
| Olive | `--hn-olive` | `--hn-olive-soft` | предупреждение/заметка |
| Steel | `--hn-steel` | `--hn-steel-soft` | основной синий акцент приложения |
| Plum | `--hn-plum` | `--hn-plum-soft` | SQL/выделение |
| Ochre | `--hn-ochre` | `--hn-ochre-soft` | предупреждение, закрепление |
| Violet | `--hn-violet` | `--hn-violet-soft` | вторичный акцент |
| Green | `--hn-green` | `--hn-green-soft` | успех, сохранено |

Цвета обновлены под чистую нейтральную тему: красный `#c23a30`, amber `#8a6100`, синий `#1f5bd6`, розовый `#a33b74`, фиолетовый `#6346b8`, зелёный `#1e7a4d`; мягкие фоны — светлые холодные оттенки. Тёмная тема — нейтральные графитовые поверхности `#191919`/`#202020` без тёплого оттенка. В конце `app.css` закреплены слои «P3 · Чистая тема» (сайдбар, меню, палитра, поиск, настройки, диалоги) и «P4 · Единые панели и производительность»: Mermaid, живой показатель, таблицы, БД, блок кода и канвас используют общие кнопки/панели/радиусы, меню и фильтры — общую анимацию `ui-menu-in`, а длинные блоки/строки — `content-visibility: auto`; пустые стрелки дерева скрыты, кликабельные теги имеют цель ≥ 26px.

### Прикладные алиасы (`--ws-*`)

| Токен | Значение |
|---|---|
| `--ws-accent` | `--hn-steel` — акцент интерфейса |
| `--ws-accent-soft` | `--hn-steel-soft` |
| `--ws-danger` | `--hn-clay` |
| `--ws-sidebar-w` | 264px (базовая ширина сайдбара; фактическая задаётся `.app` через `--sidebar-width`) |
| `--ws-topbar-h` | 64px |

Контраст основных пар (текст/фон и акцент/мягкий фон) для обеих тем проверяется тестом на уровень WCAG AA (≥ 4.5:1 для обычного текста).

## 2. Типографика

| Токен | Значение | Применение |
|---|---|---|
| `--hn-font` | Golos Text, sans-serif | основной текст |
| `--hn-display` | Unbounded, Golos Text | заголовки, бренд |
| `--hn-mono` / `--hn-font-mono` | JetBrains Mono, monospace | код, номера, технические подписи |
| `--hn-fs-h2` | `clamp(1.6rem, 1.15rem + 1.6vw, 2.25rem)` | заголовок H2 |
| `--hn-fs-h3` | `clamp(1.2rem, 1.08rem + 0.6vw, 1.5rem)` | заголовок H3 |
| `--hn-fs-h4` | 17px | заголовок H4 |
| `--hn-fs-eyebrow` | 12.5px | надзаголовки, метки |
| `--hn-fs-caption` | 12px | подписи и сноски |

Базовый размер текста — 14px, межстрочный интервал 1.45; текст редактора масштабируется пользовательскими переменными `--app-fs` и `--app-line`.
Шрифты подключены локально через `@font-face` (woff2, `font-display: swap`), без внешних CDN.

## 3. Отступы и радиусы

Шкала отступов (`--hn-sp-*`): 4, 8, 12, 16, 20, 24, 32, 40 px (`--hn-sp-1` … `--hn-sp-8`) плюс половинные шаги `--hn-sp-0-5` (2px), `--hn-sp-1-5` (6px), `--hn-sp-2-5` (10px) — используются для мелких регулировок (кнопки-иконки, чипы), крупные поверхности — `--hn-sp-4` и выше.

Радиусы (`--hn-r-*`):

| Токен | Значение |
|---|---|
| `--hn-r-sm` | 10px |
| `--hn-r-md` | 16px |
| `--hn-r-lg` | 20px |
| `--hn-r-xl` | 24px |
| `--hn-r-2xl` | 28px |
| `--hn-r-pill` | 999px |

Мелкие элементы (кнопки-иконки, чипы) используют 6–10px из шкалы; крупные поверхности — `--hn-r-md`/`--hn-r-lg`.

## 4. Движение (motion)

Длительности:

| Токен | Значение |
|---|---|
| `--motion-instant` | 90ms |
| `--motion-fast` | 150ms |
| `--motion-base` | 220ms |
| `--motion-slow` | 320ms |
| `--motion-page` | 420ms |

Кривые: `--motion-ease-out`, `--motion-ease-in-out`, `--motion-ease-spring`, `--motion-ease-snap`, а также базовая `--hn-ease`.
Система ключевых кадров `m-*` (fade, fade-up, pop-in, menu-in, dialog-in, slide-right, toast-in/out, chip-in, theme-pop, spin, pulse-soft) описана в `app.css`.

Правила:

- Анимируются только compositor-friendly свойства: `transform`, `opacity`, `clip-path`. Переходы по `width`, `height`, `top`, `left`, `right`, `margin`, `padding`, `font-size`, `stroke-width` и `max-height` не используются.
- Сворачивание сайдбара: `clip-path`/`opacity` у `.sidebar-wrap` и `transform` у `.sidebar`.
- Выделение коннектора меняет `stroke-width` мгновенно; плавность обеспечивают `opacity` и `filter: drop-shadow`.
- `@media (prefers-reduced-motion: reduce)` обнуляет длительности анимаций и переходов (`0.001ms !important`), отключает `scroll-behavior: smooth` и убирает transform-эффекты наведения/нажатия. Пользовательская настройка «Уменьшить движение» дублируется атрибутом `html[data-reduce-motion='true']`.

## 5. Адаптивность: container queries и breakpoints

Контейнеры (`container-type: inline-size`):

| Элемент | `container-name` | Назначение |
|---|---|---|
| `.sidebar-wrap` | `sidebar` | компактные правила сайдбара |
| `.workspace__main` | `workspace` | редактор, split-view, вкладки |
| `.dock` | `dock` | правая панель |
| `.db` | `db` | база данных |
| `.db__grid` | `cards` | сетка карточек |
| `.table-block` | `table` | табличный блок |

Пороги `@container`: `workspace` — 760px/520px; `sidebar` — 240px; `dock` — 300px; `db` — 640px/420px; `table` — 560px; `cards` — 360px.

Media-запросы (`max-width: 520px / 640px / 720px / 760px / 900px / 1100px` и `min-width: 761px`) сохранены как fallback для браузеров без container queries и для раскладки окна/сетки `.app`.
Печать описывается `@media print`.

## 6. Touch и safe-area

- `@media (hover: none), (pointer: coarse)`: hover-reveal элементы (`.block__handle`, `.code-block__bar`, `.tabsbar__action`, `.tabsbar__close`) показываются постоянно; основные кликабельные цели (кнопки, вкладки, иконки, ячейки таблиц) получают минимальный размер 44×44px по WCAG 2.2 Target Size.
- `env(safe-area-inset-top/right/bottom/left)` учитывается у топбара, сайдбара, вкладок, дока, тостов и мобильных панелей; в `src/index.html` включён `viewport-fit=cover`.
- `scroll-padding-top` у `html` и `.workspace__main`, а также `scroll-margin-top` у блоков/заголовков компенсируют высоту верхней панели при переходах по якорям.

## 7. Доступность (WCAG 2.2)

- **Фокус**: глобальный `:focus-visible` (2.5px, `--hn-focus`, offset 2px) в `tokens.css`; в `app.css` дополнительно заданы явные `:focus-visible`-стили для кнопок, ссылок, полей, вкладок, ячеек таблиц и элементов дерева. Фокус не удаляется — переопределяются только `outline: none` у полей ввода в пользу видимого кольца.
- **Target Size (2.5.8)**: на touch-устройствах интерактивные цели не меньше 44×44px.
- **Контраст (1.4.3)**: пары токенов проверяются тестом `designTokens.test.ts` через `contrastRatio`/`evaluateContrast` из `src/core/a11y.ts`.
- **`prefers-contrast: more`**: усиливаются границы (`--hn-line`, `--hn-line-2`, `--hn-border`, `--hn-muted`), фокус-кольцо толще (3px), выделение ячеек таблиц контрастнее.
- **`forced-colors: active`**: системные цвета (`ButtonText`, `Highlight`, `HighlightText`), видимые границы, фокус и выделение; активные элементы используют `forced-color-adjust: none` с системной парой Highlight/HighlightText; скрытые по hover элементы показываются.
- **Reduced motion**: см. раздел «Движение»; правила `prefers-reduced-motion` не отключаются и не перекрываются touch/contrast-блоками.

## 8. Проверка

```powershell
npx vitest run src/core/designTokens.test.ts
npm run typecheck
```

Тест проверяет контраст светлых и тёмных пар токенов, наличие в CSS `prefers-reduced-motion`, `:focus-visible`, `prefers-contrast`, `forced-colors`, `@container`, `safe-area-inset`, `hover: none`/`pointer: coarse` и отсутствие переходов по layout-свойствам (`width`, `height`, `stroke-width` и т.п.).

## 9. Обновление P5 (02.01.2027)

- **Заголовки:** `today-panel__title` и `editor__title` — Golos Text 800 (`clamp(28px, 4vw, 42px)`, line-height 1.12, letter-spacing −0.025em); Unbounded остаётся у бренда.
- **Кнопки:** `.btn` — радиус 10px, padding 9×14px, weight 600; чипы/шаблоны остаются pill; добавлен `.btn--ghost`.
- **Тёмная тема:** `--hn-line: #2a2a2a`, `--hn-line-2: #3d3d3d`; карточки `.today-card` используют `--hn-surface` и лёгкую границу, `prefers-contrast: more` по-прежнему усиливает границы.
- **Переключатель темы:** активный сегмент — `--ws-accent-soft`/`--ws-accent` (без инверсии `--hn-ink`/`--hn-bg`), `.theme-switch--compact` — кнопки 28×28px.
- **Топбар:** контракт классов `.topbar__left/right/group`, `.topbar__search` (иконка + подпись + `kbd`), `.topbar__icon--subtle`; на ≤720px подпись и `kbd` скрываются.
- **«Сегодня» и сайдбар:** новые классы `today-*`, `sidebar__toolbar`, `sidebar__count`, `sidebar__tags-toggle`; touch-цели новых интерактивных элементов ≥44×44px.
- **Проверка:** `npx vitest run src/core/designTokens.test.ts` учитывает новые правила; в `npm run build` добавляются CSP-хеш, два `theme-color` и версия SW-кэша.
