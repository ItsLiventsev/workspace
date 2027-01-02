# Конвенции именования

Короткие правила для кода `src/` и документации. Цель — одна сущность = одно имя, файл называет ответственность, а не версию.

## Файлы

- Без версионных суффиксов `2`, `3`, `Xui`: `canvas2.ts` → `canvasCore.ts`, `merge3.ts` → `threeWayMerge.ts`, `plugins2.ts` → `pluginHost.ts`, `db2.ts` → `dbModel.ts`, `db2ui.ts` → `dbUi.ts`.
- Имя файла описывает ответственность модуля: `canvasCore` — undo/redo, коннекторы, snap и resize; `threeWayMerge` — 3-way merge; `pluginHost` — хост плагинов, права и сбор вкладов; `dbModel` — расширенная модель БД; `dbUi` — фасад legacy ↔ модель для UI.
- Исторические legacy-файлы `db.ts` и `plugins.ts` сохраняют имена: это отдельные слои со своим контрактом, а не версии.
- Тест лежит рядом и называется так же: `foo.ts` → `foo.test.ts`.

## Функции и переменные

- Функция — глагол + объект: `createStickyNote`, `generateCardsFromPage`, `answerFromPages`, `threeWayMerge`.
- Булевы функции и флаги начинаются с `is` / `has` / `can` / `should`: `isLayerLocked`, `isItemHit`, `isFormulaTruthy`, `isTypeMatch`, `isColumnMetaNeeded`.
- Функции, меняющие состояние, называют действие: `setLayerVisible`, `toggleLayerVisible`, `removeView`.
- Не плодить синонимы для одного действия (например, «найти страницу» — один глагол в рамках слоя).

## Одна сущность — одно имя

| Сущность | Канон | Пояснение |
|---|---|---|
| Страница | `Page` | базовая единица `.md`-хранилища |
| Блок | `Block` | элемент страницы |
| Доска | `Board` | страница-доска (`kind: board`) |
| Скетч | `Sketch` | содержимое канваса/доски |
| Стикер канваса | `StickyNoteItem` | только заметка-карточка на холсте; фабрика `createStickyNote`, текст `stickyNoteTextLines`, палитра `STICKY_NOTE_COLORS` |
| Документ | `Document` / `LiteDoc` / `RagDoc` | `.md`-файл или структура документа, не синоним страницы |

Слова `note` и `doc` не используются для обозначения страницы (`Page`).

Типы результатов поиска и ранжирования по страницам:

- `*PageHit`: `PageHit`, `Bm25PageHit`, `SimilarPageHit`, `RankedPageHit`; элемент выдачи — `PageHitItem`; попадание по блоку — `BlockSearchHit`.
- Записи страницы: `VaultPageRecord`, `CliPageRecord` (суффикс `*PageRecord`).
- Вспомогательные типы `Db2*` и `Plugin2*` оставлены ради совместимости с форматом данных v2 и не являются именами файлов.

## Что не переименовывается

Внешние контракты и сохраняемые форматы не следуют конвенциям имён кода:

- MCP-имена инструментов и полей (`search_notes`, `pageKey`, `blockId` и т.п.);
- ключи `.md`-формата и frontmatter: `kind: note`, `kind: board`, `itsnotes-db2`, `__itsnotes_db2`, `itsnotes-note`;
- ключи localStorage: `itsnotes.plugins2`, `itsnotes.trash`, `itsnotes.reminders`;
- префиксы шифрованных конвертов: `itsnote1.`, `itsenc1.`;
- CSS-классы и id: `db2ui-form-record`, `.md-tags`, `.dock__tabs`;
- JSON-поля API и внешних провайдеров;
- значения инструментов/элементов скетча (`kind: 'note'`, tool `'note'`) — это данные, а не имена кода.

## Правило переименования

1. Меняем имя файла через `git mv` вместе с одноимённым тестом.
2. Обновляем все импорты/экспорты в `src/`, тестах, e2e и скриптах; реэкспорт старого имени оставляем только при внешнем контракте.
3. Обновляем тесты-стражи и списки путей (например, `src/core/dbFacade.test.ts`).
4. Обновляем `README.md` («Структура проекта»), `docs/*.md` и этот файл.
5. Проверяем: `node node_modules/typescript/bin/tsc --noEmit`, `node node_modules/vitest/vitest.mjs run`, `node scripts/check-i18n.mjs --max=0`, `node build.mjs` — без ошибок.
