import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { useRef } from 'preact/hooks';
import { useModal } from './Modal';

export interface ConfirmDialogProps {
  /** Открыт ли диалог подтверждения. */
  open: boolean;
  /** Заголовок (имя диалога для скринридеров). */
  title: string;
  /** Пояснение последствий. */
  message?: string;
  /** Текст подтверждающей кнопки (по умолчанию «Подтвердить»). */
  confirmLabel?: string;
  /** Текст кнопки отмены (по умолчанию «Отмена»). */
  cancelLabel?: string;
  /** Опасное/необратимое действие — красная кнопка (по умолчанию true). */
  danger?: boolean;
  /**
   * Вызывается при подтверждении. Диалог НЕ закрывает себя сам:
   * владелец закрывает его, когда операция завершена (или сразу — для
   * синхронного подтверждения двухшагового паттерна).
   */
  onConfirm: () => void;
  /** Закрытие без подтверждения (Esc, отмена, крестик, клик по фону). */
  onCancel: () => void;
}

/**
 * Общий диалог подтверждения на базе useModal (как Dialog):
 * role="dialog", aria-modal, ловушка фокуса, Escape и возврат фокуса.
 * Заменяет hand-rolled двухшаговые «Точно удалить? / Отмена» и alertdialog-блоки.
 */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  danger = true,
  onConfirm,
  onCancel,
}: ConfirmDialogProps): JSX.Element | null {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const { dialogProps } = useModal<HTMLDivElement>({
    open,
    onClose: onCancel,
    label: title,
    panelRef: dialogRef,
    focusDelay: 20,
  });

  if (!open) return null;

  return (
    <div class="search-backdrop" onMouseDown={onCancel}>
      <div
        ref={dialogRef}
        class="search dialog confirm-dialog"
        tabIndex={-1}
        {...dialogProps}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div class="history__head">
          <strong>{title}</strong>
          <button type="button" class="editor__link" aria-label={tr("Закрыть")} onClick={onCancel}>
            ×
          </button>
        </div>
        {message && <p class="dialog__message">{message}</p>}
        <div class="settings__row dialog__actions">
          <button
            type="button"
            class={danger ? 'btn dialog__btn--danger' : 'btn btn--primary'}
            onClick={onConfirm}
          >
            {confirmLabel ?? tr("Подтвердить")}
          </button>
          <button type="button" class="btn" onClick={onCancel}>
            {cancelLabel ?? tr("Отмена")}
          </button>
        </div>
      </div>
    </div>
  );
}

export default ConfirmDialog;
