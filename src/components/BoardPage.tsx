import { tr } from '../core/i18n';
import type { Page } from '../core/types';
import { boardSketch, withBoardSketch } from '../core/board';
import { Icon } from './Icon';
import { SketchCanvas } from './SketchCanvas';

export interface BoardPageProps {
  page: Page;
  onChange: (next: Page) => void;
  onBack?: () => void;
  onToggleDock?: () => void;
  dockOpen?: boolean;
}

/**
 * Страница-доска: только канвас на всю страницу и плашка «Доска» с названием.
 * Скетч хранится в блоке canvas (sketches/<id>.json), поэтому сохранение,
 * синхронизация и экспорт работают как у обычных страниц.
 */
export function BoardPage({ page, onChange, onBack, onToggleDock, dockOpen }: BoardPageProps) {
  const sketch = boardSketch(page);
  return (
    <div class="board">
      <header class="board__head">
        {onBack && (
          <button
            type="button"
            class="board__back"
            title={tr("К старту")}
            aria-label={tr("К старту")}
            onClick={onBack}
          >
            <Icon name="arrow-left" size={16} />
          </button>
        )}
        <span class="board__badge" title={tr("Доска — страница только с канвасом")}>
          <Icon name="board" size={15} />
          <span>{tr("Доска")}</span>
        </span>
        <input
          class="board__title"
          value={page.title}
          placeholder={tr("Название доски")}
          aria-label={tr("Название доски")}
          onInput={(e) => onChange({ ...page, title: e.currentTarget.value })}
        />
        {onToggleDock && (
          <button
            type="button"
            class={dockOpen ? 'board__icon is-active' : 'board__icon'}
            title={tr("Правая панель (Ctrl+Shift+D)")}
            aria-label={tr("Правая панель")}
            onClick={onToggleDock}
          >
            <Icon name="panel-right" size={16} />
          </button>
        )}
      </header>
      <div class="board__stage">
        <SketchCanvas
          key={page.id}
          fill
          sketch={sketch}
          onChange={(next) => onChange(withBoardSketch(page, next))}
        />
      </div>
    </div>
  );
}
