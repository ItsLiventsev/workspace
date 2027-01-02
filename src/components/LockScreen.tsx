import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useModal } from './Modal';
import {
  PIN_MAX_LENGTH,
  attemptsLeft,
  completeUnlock,
  isPanicMode,
  lockoutRemainingMs,
  normalizePinInput,
  unlockWithPin,
  type AppLockConfig,
  type AppLockState,
} from '../core/appLock';

export interface LockScreenProps {
  /** Конфиг блокировки (enabled/timeoutMs/maxAttempts/хеши PIN). */
  config: AppLockConfig;
  /** Текущее состояние блокировки (попытки, lockedUntil, panic). */
  state: AppLockState;
  /** Родитель сохраняет обновлённое состояние (попытки, задержка, panic). */
  onChange: (next: AppLockState) => void;
  /**
   * Успешная разблокировка (обычным или тревожным PIN).
   * panic === true — введён тревожный PIN, родитель должен показывать обезличенные данные.
   */
  onUnlocked?: (result: { panic: boolean; state: AppLockState }) => void;
  /**
   * «Забыли PIN?» → подтверждение сброса. Если не задан, кнопка не показывается.
   * Сброс должен удалить/обнулить локальные данные и PIN (приложение решает, что именно).
   */
  onReset?: () => void;
  /** Доступна ли биометрия/WebAuthn (обычно `isWebAuthnAvailable()` из core/privacy). */
  biometricAvailable?: boolean;
  /** Запуск биометрической разблокировки: true — личность подтверждена. */
  onBiometric?: () => Promise<boolean>;
  /** Заголовок экрана блокировки. */
  title?: string;
}

/**
 * Полноэкранный экран ввода PIN при блокировке приложения.
 * Использует существующие классы (.search-backdrop, .dialog, .settings__*, .btn) и простые inline-стили;
 * логика — из `core/appLock` (без собственного хранения состояния между сеансами).
 */
export function LockScreen({
  config,
  state,
  onChange,
  onUnlocked,
  onReset,
  biometricAvailable = false,
  onBiometric,
  title = tr("itsnotes заблокирован"),
}: LockScreenProps): JSX.Element {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmForgot, setConfirmForgot] = useState(false);
  const [now, setNow] = useState<number>(() => Date.now());
  const inputRef = useRef<HTMLInputElement | null>(null);

  const remaining = lockoutRemainingMs(state, now);
  const lockedOut = remaining > 0;
  const left = attemptsLeft(config, state);
  const maxAttempts = Math.max(1, config.maxAttempts || 5);
  const noPin = !config.pinHash;

  // Экран блокировки — модальный, но не закрывается по Escape и не возвращает фокус в скрытое приложение.
  const { panelRef, dialogProps } = useModal<HTMLFormElement>({
    open: true,
    label: title,
    initialFocusRef: inputRef,
    focusDelay: 20,
    closeOnEscape: false,
    restoreFocus: false,
  });

  // Обратный отсчёт задержки после исчерпания попыток.
  useEffect(() => {
    if (state.lockedUntil <= 0) return undefined;
    setNow(Date.now());
    let id = 0;
    const tick = () => {
      const t = Date.now();
      setNow(t);
      if (t >= state.lockedUntil && id) {
        window.clearInterval(id);
        id = 0;
      }
    };
    id = window.setInterval(tick, 500);
    return () => {
      if (id) window.clearInterval(id);
    };
  }, [state.lockedUntil]);

  const submit = async () => {
    if (busy || lockedOut || noPin) return;
    const value = normalizePinInput(pin);
    if (!value) {
      setError(tr("Введите PIN"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await unlockWithPin(state, config, value, Date.now());
      onChange(res.state);
      setPin('');
      if (res.ok) {
        onUnlocked?.({ panic: res.panic, state: res.state });
        return;
      }
      const retrySec = Math.max(1, Math.ceil(res.retryAfterMs / 1000));
      if (res.reason === 'locked-out') {
        setError(tr("Слишком много попыток. Повторите через {0} с.", retrySec));
      } else if (res.reason === 'empty') {
        setError(tr("Введите PIN"));
      } else if (res.reason === 'no-pin') {
        setError(tr("PIN не задан — блокировка недоступна"));
      } else if (res.reason === 'error') {
        setError(tr("Не удалось проверить PIN"));
      } else if (res.retryAfterMs > 0) {
        setError(tr("Неверный PIN. Слишком много попыток — повторите через {0} с.", retrySec));
      } else if (res.attemptsLeft > 0) {
        setError(tr("Неверный PIN. Осталось попыток: {0}", res.attemptsLeft));
      } else {
        setError(tr("Неверный PIN"));
      }
    } catch {
      setError(tr("Не удалось проверить PIN"));
    } finally {
      setBusy(false);
    }
  };

  const runBiometric = async () => {
    if (!onBiometric || busy || lockedOut) return;
    setBusy(true);
    setError(null);
    try {
      const ok = await onBiometric();
      if (ok) {
        const next = completeUnlock(state, Date.now());
        onChange(next);
        setPin('');
        onUnlocked?.({ panic: isPanicMode(next), state: next });
      } else {
        setError(tr("Биометрическая проверка не пройдена"));
      }
    } catch {
      setError(tr("Не удалось выполнить биометрическую проверку"));
    } finally {
      setBusy(false);
    }
  };

  const lockedSeconds = Math.max(1, Math.ceil(remaining / 1000));

  return (
    <div
      class="lock-screen"
      {...dialogProps}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 200,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        background: 'var(--hn-bg)',
        overflow: 'auto',
      }}
    >
      <form
        ref={panelRef}
        class="search dialog"
        tabIndex={-1}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        style={{ width: 'min(380px, 100%)', maxWidth: '380px', gap: '12px' }}
      >
        <div class="history__head">
          <strong>{title}</strong>
          <span aria-hidden="true" style={{ opacity: 0.65, fontSize: '16px' }}>
            🔒
          </span>
        </div>

        <p class="search__hint">
          {noPin
            ? tr("PIN не задан: разблокировка по PIN недоступна.")
            : tr("Введите PIN, чтобы открыть заметки.")}
        </p>

        <label class="settings__field dialog__field">
          <span>PIN</span>
          <input
            ref={inputRef}
            type="password"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            maxLength={PIN_MAX_LENGTH}
            placeholder="••••"
            value={pin}
            disabled={busy || lockedOut || noPin}
            aria-invalid={error ? 'true' : undefined}
            aria-describedby="lock-screen-status"
            onInput={(e) => {
              setPin(normalizePinInput(e.currentTarget.value));
              if (error) setError(null);
            }}
            style={{
              fontSize: '20px',
              letterSpacing: '0.3em',
              textAlign: 'center',
            }}
          />
        </label>

        <div id="lock-screen-status" role="status" aria-live="polite">
          {lockedOut ? (
            <p class="search__hint" role="alert" style={{ color: 'var(--hn-clay)' }}>
              {tr("Слишком много попыток. Повторите через")} {lockedSeconds} {tr("с.")} </p>
          ) : error ? (
            <p class="dialog__message" role="alert" style={{ color: 'var(--hn-clay)', fontSize: '13px' }}>
              {error}
            </p>
          ) : left < maxAttempts && left > 0 ? (
            <p class="search__hint">{tr("Осталось попыток:")} {left}</p>
          ) : null}
        </div>

        <div class="settings__row dialog__actions">
          <button
            type="submit"
            class="btn btn--primary"
            disabled={busy || lockedOut || noPin || !pin}
          >
            {busy ? tr("Проверяю…") : tr("Открыть")}
          </button>
          {biometricAvailable && onBiometric && (
            <button
              type="button"
              class="btn"
              disabled={busy || lockedOut}
              onClick={() => void runBiometric()}
            >
              {tr("По биометрии")} </button>
          )}
        </div>

        {onReset &&
          (confirmForgot ? (
            <div
              role="alertdialog"
              aria-label={tr("Сброс PIN")}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                borderTop: '1px solid var(--hn-line)',
                paddingTop: '10px',
              }}
            >
              <p class="search__hint">
                {tr("PIN восстановить нельзя — хранится только его хеш. Сброс удалит локальные данные приложения на этом устройстве без возможности отмены.")} </p>
              <div class="settings__row dialog__actions">
                <button
                  type="button"
                  class="btn dialog__btn--danger"
                  onClick={() => {
                    setConfirmForgot(false);
                    onReset();
                  }}
                >
                  {tr("Сбросить и выйти")} </button>
                <button type="button" class="btn" onClick={() => setConfirmForgot(false)}>
                  {tr("Отмена")} </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              class="editor__link"
              style={{ alignSelf: 'center', fontSize: '12.5px' }}
              onClick={() => setConfirmForgot(true)}
            >
              {tr("Забыли PIN?")} </button>
          ))}
      </form>
    </div>
  );
}
