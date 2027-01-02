import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { useModal } from './Modal';

export interface WhatsNewDialogProps {
  open: boolean;
  version: string;
  notes?: string;
  onClose: () => void;
}

/** Диалог «Что нового» после обновления приложения. */
export function WhatsNewDialog({ open, version, notes, onClose }: WhatsNewDialogProps): JSX.Element | null {
  const { panelRef, dialogProps } = useModal<HTMLDivElement>({
    open,
    onClose,
    label: tr("Что нового"),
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
          <strong>{tr("Что нового в")} {version}</strong>
          <button type="button" class="editor__link" onClick={onClose}>
            {tr("Закрыть")} </button>
        </div>
        {notes && notes.trim() ? (
          <p class="search__hint" style={{ whiteSpace: 'pre-wrap' }}>
            {notes.trim()}
          </p>
        ) : (
          <p class="search__hint">
            {tr("Приложение обновлено до версии")} {version}{tr(". Список изменений и заметки к релизу — на странице релизов GitHub.")} </p>
        )}
        <p class="search__hint">
          <a
            href="https://github.com/ItsLiventsev/workspace/releases"
            target="_blank"
            rel="noopener noreferrer"
          >
            {tr("Открыть релизы на GitHub")} </a>
        </p>
      </div>
    </div>
  );
}