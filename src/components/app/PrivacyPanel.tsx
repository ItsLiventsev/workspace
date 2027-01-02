import { tr } from '../../core/i18n';
import {
  createAppLockConfig,
  createAppLockState,
  encryptVaultBackup,
  initialAppLockState,
  normalizeAppLockConfig,
  setPanicPin,
  type AppLockConfig,
  type AppLockState,
} from '../../core/appLock';
import { isWebAuthnAvailable } from '../../core/privacy';
import { downloadText } from '../../core/export';
import { SECRET_REFS, saveSecretsToStore, type SecretStoreLike } from '../../core/secretStorage';
import { saveSettings, type AppSettings } from '../../core/settings';
import { resolveTheme, type ThemeMode } from '../../core/theme';
import { applyAppearance, defaultAppearance } from '../../core/appearance';
import { PrivacySettings } from '../PrivacySettings';

export interface PrivacyPanelProps {
  lockConfig: AppLockConfig;
  setLockConfig: (updater: AppLockConfig | ((prev: AppLockConfig) => AppLockConfig)) => void;
  setLockState: (state: AppLockState) => void;
  dumpFiles: () => Promise<Record<string, string>>;
}

/** Панель «Приватность» в SettingsDialog: app-lock, PIN, тревожный PIN, шифрованный бэкап. */
export function PrivacyPanel({ lockConfig, setLockConfig, setLockState, dumpFiles }: PrivacyPanelProps) {
  return (
    <PrivacySettings
      config={lockConfig}
      webAuthnAvailable={isWebAuthnAvailable()}
      onEnabledChange={(enabled) =>
        setLockConfig((c) => normalizeAppLockConfig({ ...c, enabled }))
      }
      onPinChange={async (pin) => {
        const next = await createAppLockConfig(pin, {
          timeoutMs: lockConfig.timeoutMs,
          maxAttempts: lockConfig.maxAttempts,
          biometric: lockConfig.biometric,
        });
        setLockConfig((c) =>
          normalizeAppLockConfig({
            ...next,
            enabled: true,
            panicPinHash: c.panicPinHash,
          }),
        );
        setLockState(initialAppLockState(next));
        return true;
      }}
      onPinClear={() => {
        setLockConfig((c) =>
          normalizeAppLockConfig({ ...c, enabled: false, pinHash: '' }),
        );
        setLockState(createAppLockState());
      }}
      onTimeoutChange={(timeoutMs) =>
        setLockConfig((c) => normalizeAppLockConfig({ ...c, timeoutMs }))
      }
      onMaxAttemptsChange={(maxAttempts) =>
        setLockConfig((c) => normalizeAppLockConfig({ ...c, maxAttempts }))
      }
      onBiometricChange={(biometric) =>
        setLockConfig((c) => normalizeAppLockConfig({ ...c, biometric }))
      }
      onPanicPinChange={async (pin) => {
        const next = await setPanicPin(lockConfig, pin);
        setLockConfig(next);
        return true;
      }}
      onEncryptedBackup={async (passphrase) => {
        const files = await dumpFiles();
        const env = await encryptVaultBackup(files, passphrase);
        downloadText(env, 'itsnotes-backup.itsenc', 'text/plain;charset=utf-8');
        return tr("Шифрованный бэкап скачан");
      }}
    />
  );
}

export interface SettingsSaveDeps {
  getSecretStore: () => SecretStoreLike;
  settings: AppSettings;
  settingsRef: { current: AppSettings };
  sidebarWidth: number;
  dockWidth: number;
  sidebarCollapsedWidth: number;
  mode: ThemeMode;
  systemDark: boolean;
  setSettings: (s: AppSettings) => void;
  setTabsVisible: (on: boolean) => void;
  notify: (text: string, kind?: 'info' | 'success' | 'error') => void;
}

/** Обработчик «Сохранить» в SettingsDialog: секреты, настройки, внешний вид, релоад языка. */
export function buildSettingsSave(deps: SettingsSaveDeps) {
  return (s: AppSettings) => {
    const store = deps.getSecretStore();
    const nextSettings: AppSettings = {
      ...s,
      webdavPassRef: s.webdavPass ? SECRET_REFS.webdavPassword : '',
      aiApiKeyRef: s.ai.apiKey ? SECRET_REFS.aiApiKey : '',
      layout: {
        ...s.layout,
        sidebarWidth: deps.sidebarWidth,
        dockWidth: deps.dockWidth,
        sidebarCollapsedWidth: deps.sidebarCollapsedWidth,
      },
    };
    const languageChanged = nextSettings.general.language !== deps.settings.general.language;
    deps.setSettings(nextSettings);
    deps.settingsRef.current = nextSettings;
    deps.setTabsVisible(nextSettings.general.showTabs !== false);
    void saveSecretsToStore(store, nextSettings);
    saveSettings(nextSettings);
    // применяем внешний вид синхронно, не дожидаясь useEffect (важно для фоновых вкладок)
    applyAppearance(
      nextSettings.appearance ?? defaultAppearance(),
      resolveTheme(deps.mode, deps.systemDark),
    );
    if (languageChanged) {
      // модульные подписи и tr-строки перечитываются при загрузке — перезагружаем после смены языка
      window.location.reload();
      return;
    }
    deps.notify(tr("Настройки сохранены"), 'success');
  };
}
