# itsnotes — AI-плагины, генератор плагинов и CLI для vault (Wave 4)

Документ описывает три подсистемы, добавленные в Wave 4 (и CRDT-слой Wave 3):

- **AI-плагины** (`src/core/aiPlugins.ts`) — провайдеры, манифест AI-плагина, реестр и исполнение;
- **AI Plugin Generator** (`src/core/pluginGenerator.ts`) — «опиши блок» → манифест + код + тест + превью;
- **CLI для vault** (`src/core/cli.ts`, `dist/itsnotes-cli.mjs`) — `itsnotes search | lint | ingest`;
- **CRDT-merge** (`src/core/crdtMerge.ts`) — Yjs-слой слияния в `mergeSyncContents`.

Всё это — чистые модули ядра без DOM; внешние HTTP-вызовы не выполняются (AI-чат и файловая система инжектируются).

---

## 1. AI-плагины (`src/core/aiPlugins.ts`)

### Провайдеры

```ts
type AiProviderKind = AiProvider | 'local-onnx'; // openai | openrouter | ollama | custom | local-onnx

interface AiProviderDescriptor {
  id: string; kind: AiProviderKind; label: string;
  baseUrl?: string; model?: string;
  supportsTools: boolean; supportsStream: boolean; supportsEmbeddings: boolean;
  description?: string;
}
```

- `AI_PROVIDER_PRESETS` — готовые дескрипторы `ollama`, `openai`, `openrouter`, `custom`, `local-onnx` (URL/модели по умолчанию берутся из `defaultBaseUrl`/`defaultModel` в `ai.ts`).
- `findAiProviderPreset(idOrKind)` — поиск пресета по id или kind.
- `validateAiProviderDescriptor(input)` → `{ ok, errors }`.

### Манифест AI-плагина

```ts
interface AIPlugin {
  id: string; name: string; description?: string; version: string;
  provider: string;                       // id/kind провайдера
  prompt: { system?: string; user: string };  // {{var}} — плейсхолдеры
  tools?: AiPluginTool[];                 // name, description, inputSchema?, permission?
  uiHook?: { point: AiPluginUiPoint; label: string; id?: string };
  permissions?: PluginPermission[];
  temperature?: number; maxTokens?: number;
}

type AiPluginUiPoint = 'block-menu' | 'selection-toolbar' | 'command-palette' | 'dock-panel' | 'ai-action';
```

- `validateAiPlugin(input)` → `{ ok, errors }` — проверка обязательных полей, форматов id/version, uiPoint, tools.
- `renderAiPluginTemplate(tpl, vars)` — подстановка `{{key}}`; неизвестный плейсхолдер остаётся как есть (игнорируется только при отсутствии ключа).
- `buildAiPluginMessages(plugin, vars)` → `ChatMessage[]` (`system`, если задан, + `user`).

### Реестр и мост в `itsnotesPlugins`

- `createAiPluginRegistry()` → `AiPluginRegistry`: `register`, `unregister`, `list`, `get`, `findByUiPoint`.
- `toAppPlugin(aiPlugin)` → `AppPlugin` (из `src/core/plugins.ts`) — AI-плагин как команда/пункт меню в существующем реестре.
- `installAiPlugins(pluginRegistry, aiPlugins)` — установка AI-плагинов в `PluginRegistry`.
- `collectAiPluginUiHooks(plugins)` — сгруппированные по точкам UI-хуки.

### Исполнение

```ts
const res = await runAiPlugin(plugin, { variables }, { chat: async (messages) => ({ ok: true, text: '…' }) });
// { ok: true, text } | { ok: false, error }

const toolRes = await runAiPluginTool(plugin, 'toolName', { arg: 1 }, runner);
// runner(username, tool, args) → { ok, result?, error? }
```

- `runAiPlugin` валидирует плагин, собирает сообщения и вызывает инжектированный `chat` (напр., обёртку над `runChat` из `ai.ts`); исключения chat'а превращаются в `{ ok: false, error }`.
- `runAiPluginTool` проверяет существование инструмента и `permission` (переиспользуется `PluginPermission` из `pluginHost.ts`), затем вызывает `runner`.

---

## 2. AI Plugin Generator (`src/core/pluginGenerator.ts`)

```ts
generatePluginDraft(description, opts?) → PluginDraft
```

`PluginDraft`: `{ id, name, description, manifest, files: { 'manifest.json', 'main.js', 'main.test.js' }, previewHtml, warnings, template }`.

- Шаблоны (`detectTemplate`): `counter`, `timer`, `checklist`, `quote`, `calculator`, `generic`. Определяются по ключевым словам RU/EN (счётчик/слово/word/count, таймер/помодоро/timer, чек-лист/todo, цитата/quote, калькулятор/calc).
- `manifest.json` проходит `parseManifest` (`pluginHost.ts`); `main.js` регистрирует блок/команду через host API и успешно загружается `loadPluginFromFiles(draft.files)`.
- `validateGeneratedPlugin(draft)` → `{ ok, errors }`: валиден manifest, есть все файлы, нет опасных конструкций (`eval`, `new Function`, `fetch`, `XMLHttpRequest`, `import(`, `document.cookie`, `process.env`, `require(`, `WebSocket`, `child_process`, `window.location`, `document.write`) и плагин реально загружается с ≥1 вкладом.
- `buildPluginPreviewHtml(draft)` — самодостаточный HTML-превью (с экранированием).
- `parseAiGeneratedPlugin(text)` — извлекает `{ manifest, mainJs, testJs }` из ответа модели (допускает ```json-фенсы).
- `buildPluginGeneratorMessages(description, opts?)` → `ChatMessage[]` для модели.
- `generatePluginDraftWithAi(description, chatFn, opts?)` — асинхронный путь: промпт → `chatFn` → парсинг → валидация; при ошибке/невалидном ответе — fallback на детерминированный `generatePluginDraft` с `warnings`.

---

## 3. CLI для vault (`src/core/cli.ts`)

Собирается в `dist/itsnotes-cli.mjs` (`node build.mjs`, третий таргет рядом с HTML и MCP). В `package.json`: `scripts.cli` и `bin.itsnotes`.

```
itsnotes search <query> [--json] [--limit N] [--vault <dir>]
itsnotes lint [--json] [--fail-on-issues] [--vault <dir>]
itsnotes ingest <path> [--title <title>] [--tags a,b] [--json] [--vault <dir>]
itsnotes --help
```

- `--vault <dir>` — каталог vault (по умолчанию `ITSNOTES_VAULT` или текущий каталог).
- `search` — BM25/поиск по страницам (`search.ts`), человекочитаемый вывод или `--json`.
- `lint` — отчёт: битые wiki-ссылки, страницы-сироты, дубликаты тегов; `--fail-on-issues` → exit 1 при находках.
- `ingest` — читает локальный файл `.md` / `.txt` / `.html` (HTML — через `webClipper.clipHtmlToPage`), создаёт `pages/<slug>.md` с frontmatter (уникальный slug при коллизии).
- Exit codes: `0` — успех, `1` — lint-находки с `--fail-on-issues`, `2` — неизвестная команда/неверные аргументы.
- Ядро: `runCli(argv, io)` над in-memory `files: Record<string, string>` (герметичные тесты), `runMain(argv, options)` — Node-адаптер с fs, `lintVault(files)`, `cliUsage()`, `isDirectRun()`.

---

## 4. CRDT-merge (`src/core/crdtMerge.ts`)

- `crdtMergeText(base, local, remote)` → `{ text, changed, overlap }` — Yjs-слой слияния текста:
  - `base` → `Y.Text` (clientID 0), правки `base→local` и `base→remote` вычисляются построчными diff-хелперами `threeWayMerge.ts` и применяются к форкам базового состояния (clientID 1 и 2); дельта-апдейты сливаются в общий `Y.Doc`, текст извлекается обратно.
  - Детерминирован: фиксированные clientID; конкурентные вставки в одну позицию упорядочиваются по clientID.
  - Идентичные правки обеих сторон дедуплицируются (hunk'и remote отбрасываются), иначе текст удвоился бы.
  - Переводы строк: нормализация к LF при слиянии; CRLF восстанавливается, если все непустые входы были CRLF.
- `hasConcurrentOverlap(base, local, remote)` — обе стороны изменили одну область base по-разному.
- Интеграция: `mergeSyncContents` (`src/core/syncMerge.ts`) при отсутствии пересечения правок использует `crdtMergeText` → `status: 'merged'`; при пересечении — `threeWayMerge` → `'conflict'` с маркерами; при ошибке CRDT — fallback на `threeWayMerge`; без `base` — `'no-base'` (как раньше).

---

## 5. UI-интеграция AI-плагинов и генератора

- **`src/components/app/aiPluginsUi.ts`**:
  - `BUILTIN_AI_PLUGINS` — встроенные AI-плагины: `action-items` (`uiHook.point: 'ai-action'`, кнопка в панели ИИ) и `key-questions` (`uiHook.point: 'command-palette'`, команда палитры Ctrl+K); `getAiPluginRegistry()` — общий экземпляр `AiPluginRegistry`.
  - `aiPluginsForPoint(plugins, point)` — фильтр по точке `uiHook`; `buildAiPluginPaletteCommands(plugins, onRun)` — команды палитры с группой «AI-плагины».
  - `runAiPluginWithChat(plugin, ai, ctx, opts)` — запуск через `runChat` (`core/ai.ts`): промпт плагина с `{{text}}`/`{{title}}` уходит в модель, результат нормализуется в `{ ok, text } | { ok: false, error }`.
- **`src/components/AiPanel.tsx`**: пропсы `plugins` и `pluginRequest` (запрос запуска из палитры, с `nonce` и `onPluginRequestHandled` для сброса). Плагины с `uiHook.point === 'ai-action'` рендерятся в секции «AI-плагины» кнопками `.ai-plugin-action[data-ai-plugin="<id>"]`; при отсутствии настроенного ИИ показывается понятная ошибка.
- **`src/components/Dock.tsx` → `src/app.tsx`**: проброс `aiPlugins`/`aiPluginRequest` в панель ИИ; `runAiPluginFromUi(pluginId)` открывает док на вкладке `ai` и запускает плагин.
- **`src/components/PluginGeneratorDialog.tsx`**: диалог генератора из палитры/меню «Файл → Генератор плагинов…» (команда `plugin-generator` в `src/core/menu.ts` и `src/components/app/palette.ts`). Описание блока → детерминированный `generatePluginDraft` или `generatePluginDraftWithAi` (если ИИ настроен), валидация `validateGeneratedPlugin`, вкладки `manifest.json`/`main.js`/`main.test.js`/предпросмотр (iframe `srcdoc` с `buildPluginPreviewHtml`), скачивание файлов и ZIP.
- **CSP**: собранный `dist/itsnotes.html` запрещает `new Function` (`script-src` без `'unsafe-eval'`), поэтому `validateGeneratedPlugin(draft, { runtime?: boolean })` поддерживает статический режим; `GeneratePluginOptions.runtimeCheck` прокидывается в `generatePluginDraftWithAi`. Диалог определяет доступность по meta CSP и под CSP проверяет манифест/код без запуска плагина.
- **Тесты**: `src/components/app/aiPluginsUi.test.ts` (7), `src/components/PluginGeneratorDialog.test.tsx` (4, jsdom), e2e `e2e/ai-plugins.e2e.ts` (палитра → генератор → валидный черновик и превью; палитра/панель ИИ → кнопка `ai-action` и команда `command-palette`).

---

## 6. Тесты

| Модуль | Тестов |
|---|---|
| `src/core/aiPlugins.test.ts` | ≥20 |
| `src/core/pluginGenerator.test.ts` | ≥15 |
| `src/core/cli.test.ts` | 32 |
| `src/core/crdtMerge.test.ts` | 45 |
| `src/core/syncMerge.test.ts` | обновлены под CRDT |
| `src/components/app/aiPluginsUi.test.ts` | 7 |
| `src/components/PluginGeneratorDialog.test.tsx` | 4 |
| `e2e/ai-plugins.e2e.ts` | 2 |

Полный прогон после UI-интеграции: `tsc --noEmit` — 0, `vitest` — 146 файлов / 2897 passed / 1 skipped, `check-i18n --max=0` — 0, `build.mjs` — exit 0, e2e (`--workers=2`) — 15 passed / 2 skipped (visual-снапшоты пропущены).
