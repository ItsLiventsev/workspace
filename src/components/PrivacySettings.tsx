import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import {
  MAX_MAX_ATTEMPTS,
  PIN_MAX_LENGTH,
  MIN_MAX_ATTEMPTS,
  hasPanicPin,
  hasPin,
  normalizePinInput,
  pinValidationError,
  type AppLockConfig,
} from '../core/appLock';
import { isWebAuthnAvailable } from '../core/privacy';

export interface PrivacySettingsProps {
  /** Текущий конфиг блокировки/приватности (AppLockConfig из core/appLock). */
  config: AppLockConfig;
  /** Доступность WebAuthn на устройстве; по умолчанию определяется через isWebAuthnAvailable(). */
  webAuthnAvailable?: boolean;
  /** Включить/выключить блокировку приложения. */
  onEnabledChange?: (enabled: boolean) => void;
  /** Задать/сменить PIN (4–12 цифр). Верните false или бросьте ошибку, если не удалось сохранить. */
  onPinChange?: (pin: string) => Promise<boolean | void> | boolean | void;
  /** Убрать PIN (и, как правило, выключить блокировку). */
  onPinClear?: () => void;
  /** Изменить таймаут бездействия (мс). */
  onTimeoutChange?: (timeoutMs: number) => void;
  /** Изменить лимит неудачных попыток (1–20). */
  onMaxAttemptsChange?: (maxAttempts: number) => void;
  /** Разрешить/запретить вход по WebAuthn/биометрии. */
  onBiometricChange?: (enabled: boolean) => void;
  /**
   * Задать/сменить тревожный PIN (4–12 цифр); пустая строка — убрать.
   * Обычно вызывается через `setPanicPin(config, pin)` из core/appLock (он проверяет совпадение с основным PIN).
   */
  onPanicPinChange?: (pin: string) => Promise<boolean | void> | boolean | void;
  /**
   * Создать шифрованный бэкап по парольной фразе (core/appLock.encryptVaultBackup + скачивание).
   * Может вернуть текст статуса для показа пользователю.
   */
  onEncryptedBackup?: (passphrase: string) => Promise<string | void> | string | void;
}

const TIMEOUT_OPTIONS: { value: number; label: string }[] = [
  { value: 60_000, label: tr("1 минута") },
  { value: 5 * 60_000, label: tr("5 минут") },
  { value: 15 * 60_000, label: tr("15 минут") },
  { value: 30 * 60_000, label: tr("30 минут") },
  { value: 60 * 60_000, label: tr("1 час") },
  { value: 4 * 60 * 60_000, label: tr("4 часа") },
];

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Панель настроек приватности для вкладки/раздела настроек:
 * app-lock (вкл/выкл, PIN, таймаут, лимит попыток), WebAuthn-доступность,
 * тревожный PIN и шифрованный бэкап. Управляется колбэками — без прямой привязки к app.tsx.
 */
export function PrivacySettings({
  config,
  webAuthnAvailable,
  onEnabledChange,
  onPinChange,
  onPinClear,
  onTimeoutChange,
  onMaxAttemptsChange,
  onBiometricChange,
  onPanicPinChange,
  onEncryptedBackup,
}: PrivacySettingsProps): JSX.Element {
  const webAuthn = webAuthnAvailable ?? isWebAuthnAvailable();
  const pinSet = hasPin(config);
  const panicSet = hasPanicPin(config);

  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [pinErr, setPinErr] = useState<string | null>(null);
  const [pinMsg, setPinMsg] = useState<string | null>(null);
  const [pinBusy, setPinBusy] = useState(false);

  const [panicPin, setPanicPin] = useState('');
  const [panicPin2, setPanicPin2] = useState('');
  const [panicErr, setPanicErr] = useState<string | null>(null);
  const [panicMsg, setPanicMsg] = useState<string | null>(null);
  const [panicBusy, setPanicBusy] = useState(false);

  const [backupPass, setBackupPass] = useState('');
  const [backupErr, setBackupErr] = useState<string | null>(null);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);

  const savePin = async () => {
    if (!onPinChange || pinBusy) return;
    const err = pinValidationError(pin);
    if (err) {
      setPinErr(err);
      setPinMsg(null);
      return;
    }
    if (pin !== pin2) {
      setPinErr(tr("PIN-коды не совпадают"));
      setPinMsg(null);
      return;
    }
    const wasSet = pinSet;
    setPinBusy(true);
    setPinErr(null);
    setPinMsg(null);
    try {
      const r = await onPinChange(pin);
      if (r === false) {
        setPinErr(tr("Не удалось сохранить PIN"));
        return;
      }
      setPin('');
      setPin2('');
      setPinMsg(wasSet ? tr("PIN обновлён") : tr("PIN задан"));
    } catch (e) {
      setPinErr(errorText(e));
    } finally {
      setPinBusy(false);
    }
  };

  const clearPin = () => {
    if (!onPinClear) return;
    setPin('');
    setPin2('');
    setPinErr(null);
    setPinMsg(tr("PIN удалён"));
    onPinClear();
  };

  const savePanicPin = async () => {
    if (!onPanicPinChange || panicBusy) return;
    if (!panicPin) {
      setPanicErr(tr("Введите тревожный PIN"));
      setPanicMsg(null);
      return;
    }
    const err = pinValidationError(panicPin);
    if (err) {
      setPanicErr(err);
      setPanicMsg(null);
      return;
    }
    if (panicPin !== panicPin2) {
      setPanicErr(tr("PIN-коды не совпадают"));
      setPanicMsg(null);
      return;
    }
    setPanicBusy(true);
    setPanicErr(null);
    setPanicMsg(null);
    try {
      const r = await onPanicPinChange(panicPin);
      if (r === false) {
        setPanicErr(tr("Не удалось сохранить тревожный PIN"));
        return;
      }
      setPanicPin('');
      setPanicPin2('');
      setPanicMsg(tr("Тревожный PIN сохранён"));
    } catch (e) {
      setPanicErr(errorText(e));
    } finally {
      setPanicBusy(false);
    }
  };

  const clearPanicPin = async () => {
    if (!onPanicPinChange || panicBusy) return;
    setPanicBusy(true);
    setPanicErr(null);
    setPanicMsg(null);
    try {
      const r = await onPanicPinChange('');
      if (r === false) {
        setPanicErr(tr("Не удалось убрать тревожный PIN"));
        return;
      }
      setPanicPin('');
      setPanicPin2('');
      setPanicMsg(tr("Тревожный PIN убран"));
    } catch (e) {
      setPanicErr(errorText(e));
    } finally {
      setPanicBusy(false);
    }
  };

  const runBackup = async () => {
    if (!onEncryptedBackup || backupBusy) return;
    if (!backupPass) {
      setBackupErr(tr("Введите пароль архива"));
      setBackupMsg(null);
      return;
    }
    if (backupPass.length < 8) {
      setBackupErr(tr("Пароль архива — не короче 8 символов"));
      setBackupMsg(null);
      return;
    }
    setBackupBusy(true);
    setBackupErr(null);
    setBackupMsg(null);
    try {
      const r = await onEncryptedBackup(backupPass);
      setBackupPass('');
      setBackupMsg(typeof r === 'string' && r.trim() ? r : tr("Шифрованный бэкап готов"));
    } catch (e) {
      setBackupErr(errorText(e));
    } finally {
      setBackupBusy(false);
    }
  };

  const timeouts = TIMEOUT_OPTIONS.some((o) => o.value === config.timeoutMs)
    ? TIMEOUT_OPTIONS
    : [
        ...TIMEOUT_OPTIONS,
        {
          value: config.timeoutMs,
          label:
            config.timeoutMs < 60_000
              ? tr("{0} с", Math.round(config.timeoutMs / 1000))
              : tr("{0} мин", Math.round(config.timeoutMs / 60_000)),
        },
      ];

  return (
    <>
      <div class="settings__group">
        <div class="settings__label">{tr("Блокировка приложения")}</div>
        <label class="settings__radio">
          <input
            type="checkbox"
            checked={config.enabled}
            disabled={!onEnabledChange}
            onChange={(e) => onEnabledChange?.(e.currentTarget.checked)}
          />
          {tr("Блокировать приложение PIN-кодом")} </label>
        <p class="search__hint">
          {tr("При запуске и после периода бездействия приложение просит PIN. Хранится только PBKDF2-хеш PIN, сам PIN не сохраняется.")} </p>
        {config.enabled && !pinSet && (
          <p class="search__hint" style={{ color: 'var(--hn-clay)' }}>
            {tr("PIN ещё не задан — блокировка не сработает, пока вы не зададите PIN ниже.")} </p>
        )}

        <label class="settings__field">
          <span>{tr("Автоблокировка после бездействия")}</span>
          <select
            value={String(config.timeoutMs)}
            disabled={!onTimeoutChange}
            onChange={(e) => {
              const v = Number(e.currentTarget.value);
              if (Number.isFinite(v)) onTimeoutChange?.(v);
            }}
          >
            {timeouts.map((o) => (
              <option key={o.value} value={String(o.value)}>
                {o.label}
              </option>
            ))}
          </select>
        </label>

        <label class="settings__field">
          <span>{tr("Попыток до задержки (1–")}{MAX_MAX_ATTEMPTS})</span>
          <input
            type="number"
            min={MIN_MAX_ATTEMPTS}
            max={MAX_MAX_ATTEMPTS}
            step="1"
            value={config.maxAttempts}
            disabled={!onMaxAttemptsChange}
            onInput={(e) => {
              const v = Number(e.currentTarget.value);
              if (!Number.isFinite(v)) return;
              onMaxAttemptsChange?.(Math.min(MAX_MAX_ATTEMPTS, Math.max(MIN_MAX_ATTEMPTS, Math.round(v))));
            }}
          />
        </label>

        <div
          class="settings__group"
          style={{
            borderTop: '1px solid var(--hn-line)',
            paddingTop: '8px',
            marginTop: '2px',
          }}
        >
          <div class="settings__label">{pinSet ? tr("Сменить PIN") : tr("Задать PIN")}</div>
          <label class="settings__field">
            <span>{tr("Новый PIN (4–12 цифр)")}</span>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              maxLength={PIN_MAX_LENGTH}
              placeholder="••••"
              value={pin}
              disabled={pinBusy || !onPinChange}
              onInput={(e) => {
                setPin(normalizePinInput(e.currentTarget.value));
                if (pinErr) setPinErr(null);
                if (pinMsg) setPinMsg(null);
              }}
            />
          </label>
          <label class="settings__field">
            <span>{tr("Повторите PIN")}</span>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              maxLength={PIN_MAX_LENGTH}
              placeholder="••••"
              value={pin2}
              disabled={pinBusy || !onPinChange}
              onInput={(e) => {
                setPin2(normalizePinInput(e.currentTarget.value));
                if (pinErr) setPinErr(null);
              }}
            />
          </label>
          <div class="settings__row">
            <button
              type="button"
              class="btn btn--primary"
              disabled={pinBusy || !onPinChange || !pin || !pin2}
              onClick={() => void savePin()}
            >
              {pinBusy ? tr("Сохраняю…") : pinSet ? tr("Сменить PIN") : tr("Задать PIN")}
            </button>
            {pinSet && onPinClear && (
              <button type="button" class="btn" disabled={pinBusy} onClick={clearPin}>
                {tr("Убрать PIN")} </button>
            )}
          </div>
          {pinErr && (
            <span class="settings__check" role="alert" style={{ color: 'var(--hn-clay)' }}>
              {pinErr}
            </span>
          )}
          {pinMsg && (
            <span class="settings__check" role="status">
              {pinMsg}
            </span>
          )}
        </div>
      </div>

      <div class="settings__group">
        <div class="settings__label">{tr("WebAuthn / биометрия")}</div>
        <p class="search__hint">
          {webAuthn
            ? tr("WebAuthn на этом устройстве доступен: можно разрешить вход по биометрии или PIN устройства.")
            : tr("WebAuthn на этом устройстве недоступен — остаётся вход по PIN.")}
        </p>
        <label class="settings__radio">
          <input
            type="checkbox"
            checked={config.biometric}
            disabled={!webAuthn || !config.enabled || !onBiometricChange}
            onChange={(e) => onBiometricChange?.(e.currentTarget.checked)}
          />
          {tr("Разрешить биометрическую разблокировку")} </label>
      </div>

      <div class="settings__group">
        <div class="settings__label">{tr("Тревожный PIN")}</div>
        <p class="search__hint">
          {tr("Введённый на экране блокировки тревожный PIN открывает приложение в режиме маскировки: тексты заметок, заголовки, теги, свойства и комментарии скрываются. PIN должен отличаться от основного.")} </p>
        {panicSet ? (
          <span class="settings__check">{tr("Тревожный PIN задан.")}</span>
        ) : (
          <span class="settings__check">{tr("Тревожный PIN не задан.")}</span>
        )}
        <label class="settings__field">
          <span>{panicSet ? tr("Новый тревожный PIN") : tr("Тревожный PIN (4–12 цифр)")}</span>
          <input
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            maxLength={PIN_MAX_LENGTH}
            placeholder="••••"
            value={panicPin}
            disabled={panicBusy || !onPanicPinChange}
            onInput={(e) => {
              setPanicPin(normalizePinInput(e.currentTarget.value));
              if (panicErr) setPanicErr(null);
              if (panicMsg) setPanicMsg(null);
            }}
          />
        </label>
        <label class="settings__field">
          <span>{tr("Повторите тревожный PIN")}</span>
          <input
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            maxLength={PIN_MAX_LENGTH}
            placeholder="••••"
            value={panicPin2}
            disabled={panicBusy || !onPanicPinChange}
            onInput={(e) => {
              setPanicPin2(normalizePinInput(e.currentTarget.value));
              if (panicErr) setPanicErr(null);
            }}
          />
        </label>
        <div class="settings__row">
          <button
            type="button"
            class="btn"
            disabled={panicBusy || !onPanicPinChange || !panicPin || !panicPin2}
            onClick={() => void savePanicPin()}
          >
            {panicBusy ? tr("Сохраняю…") : panicSet ? tr("Сменить тревожный PIN") : tr("Сохранить тревожный PIN")}
          </button>
          {panicSet && (
            <button
              type="button"
              class="btn dialog__btn--danger"
              disabled={panicBusy || !onPanicPinChange}
              onClick={() => void clearPanicPin()}
            >
              {tr("Убрать тревожный PIN")} </button>
          )}
        </div>
        {panicErr && (
          <span class="settings__check" role="alert" style={{ color: 'var(--hn-clay)' }}>
            {panicErr}
          </span>
        )}
        {panicMsg && (
          <span class="settings__check" role="status">
            {panicMsg}
          </span>
        )}
      </div>

      <div class="settings__group">
        <div class="settings__label">{tr("Шифрованный бэкап")}</div>
        <p class="search__hint">
          {tr("Все файлы vault шифруются в один конверт (PBKDF2 + AES-GCM). Без парольной фразы восстановить архив нельзя.")} </p>
        <label class="settings__field">
          <span>{tr("Пароль архива")}</span>
          <input
            type="password"
            autoComplete="new-password"
            placeholder={tr("не короче 8 символов")}
            value={backupPass}
            disabled={backupBusy || !onEncryptedBackup}
            onInput={(e) => {
              setBackupPass(e.currentTarget.value);
              if (backupErr) setBackupErr(null);
              if (backupMsg) setBackupMsg(null);
            }}
          />
        </label>
        <div class="settings__row">
          <button
            type="button"
            class="btn"
            disabled={backupBusy || !onEncryptedBackup || !backupPass}
            onClick={() => void runBackup()}
          >
            {backupBusy ? tr("Шифрую…") : tr("Создать шифрованный бэкап")}
          </button>
        </div>
        {backupErr && (
          <span class="settings__check" role="alert" style={{ color: 'var(--hn-clay)' }}>
            {backupErr}
          </span>
        )}
        {backupMsg && (
          <span class="settings__check" role="status">
            {backupMsg}
          </span>
        )}
      </div>
    </>
  );
}
