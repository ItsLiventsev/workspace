import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { dialogAria, overlayKeyAction, trapFocusKey } from '../core/a11y';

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
  { label: 'Отмена', value: 'cancel' },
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

  // Сбрасываем текст поля при открытии и при смене options; поле получает фокус и выделяется.
  useEffect(() => {
    if (!open || !options) return;
    setValue(options.input?.initial ?? '');
    if (options.input) {
      const timer = setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 20);
      return () => clearTimeout(timer);
    }
    const prev = document.activeElement as HTMLElement | null;
    const timer = setTimeout(() => dialogRef.current?.focus(), 20);
    return () => {
      clearTimeout(timer);
      if (prev && typeof prev.focus === 'function') prev.focus();
    };
  }, [open, options]);

  // Esc в любом месте окна — отмена; Tab удерживает фокус внутри диалога.
  useEffect(() => {
    if (!open || !options) return;
    const onKey = (e: KeyboardEvent) => {
      const action = overlayKeyAction(e.key, { shift: e.shiftKey });
      if (action === 'close') {
        e.preventDefault();
        if (options.input) onClose(null, value);
        else onClose(null);
        return;
      }
      if (e.key !== 'Tab') return;
      const root = dialogRef.current;
      if (!root) return;
      const nodes = Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null);
      if (!nodes.length) return;
      const indices = nodes.map((_, i) => i);
      const current = Math.max(0, nodes.indexOf(document.activeElement as HTMLElement));
      const next = trapFocusKey(e.key, current, indices, { shift: e.shiftKey, loop: true });
      if (next >= 0) {
        e.preventDefault();
        nodes[next]?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, options, value, onClose]);

  if (!open || !options) return null;

  const actions = options.actions && options.actions.length > 0 ? options.actions : DEFAULT_ACTIONS;

  const cancel = () => {
    if (options.input) onClose(null, value);
    else onClose(null);
  };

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
        {...(dialogAria({ label: options.title }) as unknown as Record<string, unknown>)}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div class="history__head">
          <strong>{options.title}</strong>
          <button type="button" class="editor__link" aria-label="Закрыть" onClick={cancel}>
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
