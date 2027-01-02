import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { useModal } from './Modal';

export interface HelpDialogProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS: [string, string][] = [
  ['Ctrl+P', tr("Поиск по страницам (заголовок, текст, тег)")],
  ['Ctrl+K', tr("Палитра команд: страницы, шаблоны, темы, плагины")],
  ['Ctrl+F', tr("Поиск и замена на текущей странице")],
  ['Ctrl+Shift+B', tr("Показать / скрыть боковую панель")],
  ['Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y', tr("Отмена и повтор")],
  ['Enter / Shift+Enter', tr("Новый блок / перенос строки в блоке")],
  ['Tab / Shift+Tab', tr("Увеличить / уменьшить отступ блока")],
  [tr("/ в пустом блоке"), tr("Меню блоков: таблица, база данных, диаграмма…")],
  [tr("[[Название]]"), tr("Wiki-ссылка: открыть или создать страницу")],
  ['| a | b |', tr("Markdown-таблица (со строкой-разделителем)")],
  ['```mermaid', tr("Диаграмма из кода: graph/flowchart TD, LR…")],
  [tr("Ctrl+V с картинкой"), tr("Вставить изображение из буфера (или перетащить файл)")],
  [tr("Правая кнопка на блоке"), tr("Дублировать, удалить, переместить, преобразовать")],
  [tr("Правая кнопка на странице"), tr("Подстраница, переименовать, переместить, удалить")],
];

/** Окно справки с горячими клавишами и краткой шпаргалкой по разметке. */
export function HelpDialog({ open, onClose }: HelpDialogProps): JSX.Element | null {
  const { panelRef, dialogProps } = useModal<HTMLDivElement>({
    open,
    onClose,
    label: tr("Справка"),
  });
  if (!open) return null;
  return (
    <div class="search-backdrop" onMouseDown={onClose}>
      <div
        ref={panelRef}
        class="search help"
        tabIndex={-1}
        {...dialogProps}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div class="history__head">
          <strong>{tr("Справка")}</strong>
          <button type="button" class="editor__link" onClick={onClose}>
            {tr("Закрыть")} </button>
        </div>
        <ul class="help__list">
          {SHORTCUTS.map(([key, text]) => (
            <li key={key}>
              <kbd>{key}</kbd>
              <span>{text}</span>
            </li>
          ))}
        </ul>
        <p class="search__hint">
          {tr("Изменения сохраняются автоматически: в браузере — в localStorage, в настольной версии — в выбранную папку")} <code>.md</code>{tr("-файлов, в облако — через WebDAV (кнопка «В облако» вверху или «Синхронизировать сейчас» в настройках).")} </p>
      </div>
    </div>
  );
}
