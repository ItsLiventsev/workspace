import type { JSX } from 'preact';
import { tr } from '../../core/i18n';
import type { Page } from '../../core/types';
import { keyOf } from '../../core/pages';
import type { GraphViewProps } from '../GraphView';
import { lazyWhen } from '../Lazy';

const GraphView = lazyWhen<GraphViewProps>(() => import('../GraphView'), 'GraphView');

export interface GraphOverlayProps {
  pages: Page[];
  currentId?: string;
  panelRef: { current: HTMLDivElement | null };
  dialogProps: Record<string, unknown>;
  onOpen: (p: Page) => void;
  onClose: () => void;
}

export function GraphOverlay({
  pages,
  currentId,
  panelRef,
  dialogProps,
  onOpen,
  onClose,
}: GraphOverlayProps) {
  return (
    <div class="graph-overlay" onMouseDown={onClose}>
      <div
        ref={panelRef}
        class="graph-overlay__panel"
        tabIndex={-1}
        {...(dialogProps as JSX.HTMLAttributes<HTMLDivElement>)}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <GraphView
          pages={pages}
          currentId={currentId}
          onOpen={(p) => {
            onClose();
            onOpen(p);
          }}
          onClose={onClose}
        />
      </div>
    </div>
  );
}

export interface MoveDialogProps {
  page: Page;
  options: Page[];
  panelRef: { current: HTMLDivElement | null };
  dialogProps: Record<string, unknown>;
  onMove: (parentKey: string | null) => void;
  onClose: () => void;
}

export function MoveDialog({
  page,
  options,
  panelRef,
  dialogProps,
  onMove,
  onClose,
}: MoveDialogProps) {
  return (
    <div class="search-backdrop" onMouseDown={onClose}>
      <div
        ref={panelRef}
        class="search"
        tabIndex={-1}
        {...(dialogProps as JSX.HTMLAttributes<HTMLDivElement>)}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div class="history__head">
          <strong>
            {tr("Переместить страницу «{0}»", page.title || tr("Без названия"))}
          </strong>
          <button type="button" class="editor__link" onClick={onClose}>
            {tr("Закрыть")} </button>
        </div>
        <ul class="move__list">
          <li>
            <button
              type="button"
              class="move__item"
              onClick={() => onMove(null)}
            >
              {tr("— В корень —")} </button>
          </li>
          {options.map((p) => (
            <li key={keyOf(p)}>
              <button
                type="button"
                class="move__item"
                onClick={() => onMove(keyOf(p))}
              >
                {p.title || tr("Без названия")}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
