import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useModal } from './Modal';

export interface DialogInput {
  label?: string;
  placeholder?: string;
  initial?: string;
}

export interface DialogAction {
  label: string;
  /** primary — основная кнопка (btn btn--primary), danger — красная (dialog__btn--danger), default — обычная */
  kind?: 'primary' | 'default' | 'danger';
  /** Значение, возвращаемое в onClose при нажатии */
  value: string;
}

export interface DialogOptions {
  title: string;
  message?: string;
  input?: DialogInput;
  actions?: DialogAction[];
}

export interface DialogProps {
  open: boolean;
  options: DialogOptions | null;
  /** value === null — отмена (Esc / крестик / клик по фону); inputValue — текст поля, если оно было */
  onClose: (value: string | null, inputValue?: string) => void;
}

const DEFAULT_ACTIONS: DialogAction[] = [
  { label: 'OK', kind: 'primary', value: 'ok' },
  { label: tr("Отмена"), value: 'cancel' },
];

function actionClass(kind: DialogAction['kind']): string {
  if (kind === 'primary') return 'btn btn--primary';
  if (kind === 'danger') return 'btn dialog__btn--danger';
  return 'btn';
}

/** Универсальный модальный диалог: заголовок, сообщение, необязательное поле ввода и кнопки действий. */
export function Dialog({ open, options, onClose }: DialogProps): JSX.Element | null {
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const active = open && !!options;

  // Сбрасываем текст поля при открытии и при смене options.
  useEffect(() => {
    if (!active || !options) return;
    setValue(options.input?.initial ?? '');
  }, [open, options]);

  const cancel = () => {
    if (!options) return;
    if (options.input) onClose(null, value);
    else onClose(null);
  };

  const { dialogProps } = useModal({
    open: active,
    onClose: cancel,
    label: options?.title ?? null,
    panelRef: dialogRef,
    initialFocusRef: options?.input ? inputRef : null,
    selectInitial: !!options?.input,
    focusDelay: 20,
  });

  if (!open || !options) return null;

  const actions = options.actions && options.actions.length > 0 ? options.actions : DEFAULT_ACTIONS;

  const runAction = (action: DialogAction) => {
    onClose(action.value, options.input ? value : undefined);
  };

  const onInputKeyDown = (e: JSX.TargetedKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const action = actions.find((a) => a.kind === 'primary') ?? actions[0];
      if (action) runAction(action);
    }
  };

  return (
    <div class="search-backdrop" onMouseDown={cancel}>
      <div
        ref={dialogRef}
        class="search dialog"
        tabIndex={-1}
        {...dialogProps}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div class="history__head">
          <strong>{options.title}</strong>
          <button type="button" class="editor__link" aria-label={tr("Закрыть")} onClick={cancel}>
            ×
          </button>
        </div>
        {options.message && <p class="dialog__message">{options.message}</p>}
        {options.input && (
          <label class="settings__field dialog__field">
            <span>{options.input.label}</span>
            <input
              ref={inputRef}
              type="text"
              placeholder={options.input.placeholder}
              value={value}
              onInput={(e) => setValue(e.currentTarget.value)}
              onKeyDown={onInputKeyDown}
            />
          </label>
        )}
        <div class="settings__row dialog__actions">
          {actions.map((action) => (
            <button
              key={action.value}
              type="button"
              class={actionClass(action.kind)}
              onClick={() => runAction(action)}
            >
              {action.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
