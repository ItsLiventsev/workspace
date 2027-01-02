import type { JSX } from 'preact';
import { tr } from '../../core/i18n';
import type { BlockType } from '../../core/types';
import { KNOWN_BLOCK_TYPES } from './editorMenu';

export interface FindBarProps {
  findQuery: string;
  onFindQuery: (value: string) => void;
  onFindKeyDown: (e: JSX.TargetedKeyboardEvent<HTMLInputElement>) => void;
  replaceWith: string;
  onReplaceWith: (value: string) => void;
  findCase: boolean;
  onFindCase: (value: boolean) => void;
  findRegex: boolean;
  onFindRegex: (value: boolean) => void;
  findWhole: boolean;
  onFindWhole: (value: boolean) => void;
  findError: string | null;
  matchCount: number;
  activeMatch: number;
  onNext: () => void;
  onReplaceOne: () => void;
  onReplaceAll: () => void;
  onClose: () => void;
}

export function FindBar({
  findQuery,
  onFindQuery,
  onFindKeyDown,
  replaceWith,
  onReplaceWith,
  findCase,
  onFindCase,
  findRegex,
  onFindRegex,
  findWhole,
  onFindWhole,
  findError,
  matchCount,
  activeMatch,
  onNext,
  onReplaceOne,
  onReplaceAll,
  onClose,
}: FindBarProps) {
  return (
    <div class="findbar" role="search" aria-label={tr("Поиск и замена")}>
      <input
        class="findbar__input"
        placeholder={tr("Найти на странице…")}
        aria-label={tr("Найти")}
        value={findQuery}
        autoFocus
        onInput={(e) => onFindQuery(e.currentTarget.value)}
        onKeyDown={onFindKeyDown}
      />
      <input
        class="findbar__input"
        placeholder={tr("Заменить на…")}
        aria-label={tr("Заменить на")}
        value={replaceWith}
        onInput={(e) => onReplaceWith(e.currentTarget.value)}
      />
      <label class="findbar__check">
        <input
          type="checkbox"
          checked={findCase}
          onChange={(e) => onFindCase(e.currentTarget.checked)}
        />
        {tr("Учитывать регистр")} </label>
      <label class="findbar__check" title={tr("Регулярное выражение (JavaScript)")}>
        <input
          type="checkbox"
          checked={findRegex}
          onChange={(e) => onFindRegex(e.currentTarget.checked)}
        />
        regex
      </label>
      <label class="findbar__check" title={tr("Только целые слова")}>
        <input
          type="checkbox"
          checked={findWhole}
          onChange={(e) => onFindWhole(e.currentTarget.checked)}
        />
        {tr("Слово целиком")} </label>
      <span
        class="findbar__count"
        style={findError ? { color: 'var(--hn-danger, #c0392b)' } : undefined}
        title={findError ?? undefined}
      >
        {findError
          ? tr("Ошибка regex: {0}", findError)
          : !findQuery
            ? tr("Введите запрос")
            : matchCount
              ? tr("{0} из {1}", activeMatch + 1, matchCount)
              : tr("Нет совпадений")}
      </span>
      <button
        type="button"
        class="findbar__btn"
        title={tr("Следующее совпадение (Enter)")}
        onClick={onNext}
      >
        {tr("Далее")} </button>
      <button type="button" class="findbar__btn" disabled={!matchCount} onClick={onReplaceOne}>
        {tr("Заменить")} </button>
      <button type="button" class="findbar__btn" disabled={!matchCount} onClick={onReplaceAll}>
        {tr("Заменить все")} </button>
      <button
        type="button"
        class="findbar__btn"
        title={tr("Закрыть (Esc)")}
        aria-label={tr("Закрыть поиск и замену")}
        onClick={onClose}
      >
        ×
      </button>
    </div>
  );
}

export interface BlockselBarProps {
  count: number;
  canPaste: boolean;
  onCopy: () => void;
  onCut: () => void;
  onPaste: () => void;
  onDelete: () => void;
  onPickColor: (rect: { left: number; bottom: number }) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onTurn: (type: BlockType) => void;
  onCollapse: () => void;
  onExpand: () => void;
  onSaveSnippet: () => void;
  onClear: () => void;
}

export function BlockselBar({
  count,
  canPaste,
  onCopy,
  onCut,
  onPaste,
  onDelete,
  onPickColor,
  onMoveUp,
  onMoveDown,
  onTurn,
  onCollapse,
  onExpand,
  onSaveSnippet,
  onClear,
}: BlockselBarProps) {
  return (
    <div class="findbar blocksel-bar" role="toolbar" aria-label={tr("Действия с выбранными блоками")}>
      <span class="findbar__count">{tr("Выбрано блоков:")} {count}</span>
      <button type="button" class="findbar__btn" onClick={onCopy}>
        {tr("Копировать")} </button>
      <button type="button" class="findbar__btn" onClick={onCut}>
        {tr("Вырезать")} </button>
      <button
        type="button"
        class="findbar__btn"
        disabled={!canPaste}
        onClick={onPaste}
      >
        {tr("Вставить")} </button>
      <button
        type="button"
        class="findbar__btn"
        title={tr("Удалить выбранные блоки (Delete)")}
        onClick={onDelete}
      >
        {tr("Удалить")} </button>
      <button
        type="button"
        class="findbar__btn"
        title={tr("Цвет фона и текста выбранных блоков")}
        onClick={(e) => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          onPickColor({ left: r.left, bottom: r.bottom });
        }}
      >
        {tr("Цвет")} </button>
      <button
        type="button"
        class="findbar__btn"
        title={tr("Переместить выбранные вверх (Alt+↑)")}
        onClick={onMoveUp}
      >
        ↑
      </button>
      <button
        type="button"
        class="findbar__btn"
        title={tr("Переместить выбранные вниз (Alt+↓)")}
        onClick={onMoveDown}
      >
        ↓
      </button>
      <select
        class="findbar__btn"
        aria-label={tr("Преобразовать выбранные блоки")}
        title={tr("Преобразовать тип выбранных блоков")}
        value=""
        onChange={(e) => {
          const v = e.currentTarget.value;
          if (v && KNOWN_BLOCK_TYPES.has(v)) onTurn(v as BlockType);
        }}
      >
        <option value="">{tr("Преобразовать…")}</option>
        <option value="p">{tr("Текст")}</option>
        <option value="h1">{tr("Заголовок 1")}</option>
        <option value="h2">{tr("Заголовок 2")}</option>
        <option value="h3">{tr("Заголовок 3")}</option>
        <option value="bullets">{tr("Список")}</option>
        <option value="ordered">{tr("Нумерованный список")}</option>
        <option value="todo">{tr("Задача")}</option>
        <option value="quote">{tr("Цитата")}</option>
        <option value="callout">{tr("Заметка (callout)")}</option>
        <option value="code">{tr("Код")}</option>
      </select>
      <button type="button" class="findbar__btn" onClick={onCollapse}>
        {tr("Свернуть")} </button>
      <button type="button" class="findbar__btn" onClick={onExpand}>
        {tr("Развернуть")} </button>
      <button
        type="button"
        class="findbar__btn"
        title={tr("Сохранить выбранные блоки как сниппет")}
        onClick={onSaveSnippet}
      >
        {tr("В сниппет")} </button>
      <button
        type="button"
        class="findbar__btn"
        title={tr("Снять выделение (Esc)")}
        onClick={onClear}
      >
        {tr("Снять")} </button>
    </div>
  );
}

export interface ZoomBarProps {
  pageTitle: string;
  excerptShort: string;
  excerptLong: string;
  onExit: () => void;
}

export function ZoomBar({ pageTitle, excerptShort, excerptLong, onExit }: ZoomBarProps) {
  return (
    <nav class="zoom-bar" aria-label={tr("Фокус на блоке")}>
      <button
        type="button"
        class="zoom-bar__back"
        title={tr("Выйти из фокуса (Esc)")}
        onClick={onExit}
      >
        {tr("← Вся страница")} </button>
      <span class="zoom-bar__sep" aria-hidden="true">
        /
      </span>
      <button
        type="button"
        class="zoom-bar__crumb"
        title={tr("Показать всю страницу")}
        onClick={onExit}
      >
        {pageTitle}
      </button>
      <span class="zoom-bar__sep" aria-hidden="true">
        /
      </span>
      <span class="zoom-bar__current" title={excerptLong}>
        {excerptShort}
      </span>
    </nav>
  );
}
