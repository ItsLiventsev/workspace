import type { JSX } from 'preact';
import { useModal } from './Modal';

export interface HelpDialogProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS: [string, string][] = [
  ['Ctrl+P', 'Поиск по страницам (заголовок, текст, тег)'],
  ['Ctrl+K', 'Палитра команд: страницы, шаблоны, темы, плагины'],
  ['Ctrl+F', 'Поиск и замена на текущей странице'],
  ['Ctrl+Shift+B', 'Показать / скрыть боковую панель'],
  ['Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y', 'Отмена и повтор'],
  ['Enter / Shift+Enter', 'Новый блок / перенос строки в блоке'],
  ['Tab / Shift+Tab', 'Увеличить / уменьшить отступ блока'],
  ['/ в пустом блоке', 'Меню блоков: таблица, база данных, диаграмма…'],
  ['[[Название]]', 'Wiki-ссылка: открыть или создать страницу'],
  ['| a | b |', 'Markdown-таблица (со строкой-разделителем)'],
  ['```mermaid', 'Диаграмма из кода: graph/flowchart TD, LR…'],
  ['Ctrl+V с картинкой', 'Вставить изображение из буфера (или перетащить файл)'],
  ['Правая кнопка на блоке', 'Дублировать, удалить, переместить, преобразовать'],
  ['Правая кнопка на странице', 'Подстраница, переименовать, переместить, удалить'],
];

/** Окно справки с горячими клавишами и краткой шпаргалкой по разметке. */
export function HelpDialog({ open, onClose }: HelpDialogProps): JSX.Element | null {
  const { panelRef, dialogProps } = useModal<HTMLDivElement>({
    open,
    onClose,
    label: 'Справка',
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
          <strong>Справка</strong>
          <button type="button" class="editor__link" onClick={onClose}>
            Закрыть
          </button>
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
          Изменения сохраняются автоматически: в браузере — в localStorage, в настольной версии — в
          выбранную папку <code>.md</code>-файлов, в облако — через WebDAV (кнопка «В облако» вверху
          или «Синхронизировать сейчас» в настройках).
        </p>
      </div>
    </div>
  );
}
