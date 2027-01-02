import { useEffect } from 'preact/hooks';
import { saveSettings, type AppSettings } from '../../core/settings';
import { resolveTheme, type ThemeMode } from '../../core/theme';
import {
  APP_LOCK_STORAGE_KEY, applyAutoLock, isLockConfigured, isUnlocked, lockOnBackground,
  recordActivity, serializeAppLockConfig, type AppLockConfig, type AppLockState,
} from '../../core/appLock';
import { loadSecretsInto, type SecretStoreLike } from '../../core/secretStorage';
import { compareVersions, loadAppVersion } from '../../core/updater';
import { desktopApi } from '../../core/fsstore';
import {
  NATIVE_LIFECYCLE_EVENT, NATIVE_SHARE_EVENT, parseLifecycleEvent,
} from '../../core/platform';
import { prefersReducedMotion } from '../../core/a11y';
import { applyLayoutCssVars } from '../../core/layout';
import { applyAppearance, defaultAppearance } from '../../core/appearance';
import { THEME_KEY } from './prefs';

/** Системная тема: слушаем prefers-color-scheme. */
export function useSystemDark(setSystemDark: (dark: boolean) => void) {
  useEffect(() => {
    let mq: MediaQueryList | null = null;
    try {
      mq = window.matchMedia('(prefers-color-scheme: dark)');
    } catch {
      return;
    }
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
}

export function useThemeEffects(mode: ThemeMode, systemDark: boolean, settings: AppSettings) {
  useEffect(() => {
    document.documentElement.dataset.theme = resolveTheme(mode, systemDark);
    try {
      localStorage.setItem(THEME_KEY, mode);
    } catch {
      /* игнорируем */
    }
  }, [mode, systemDark]);
  useEffect(() => {
    applyAppearance(
      settings.appearance ?? defaultAppearance(),
      resolveTheme(mode, systemDark),
    );
  }, [settings.appearance, mode, systemDark]);
}

/** Приватность: сохраняем конфиг app-lock. */
export function useLockPersistence(lockConfig: AppLockConfig) {
  useEffect(() => {
    try {
      localStorage.setItem(APP_LOCK_STORAGE_KEY, serializeAppLockConfig(lockConfig));
    } catch {
      /* ignore */
    }
  }, [lockConfig]);
}

/** Следим за бездействием, авто-блокировкой и жизненным циклом Android. */
export function useAutoLock(
  lockConfig: AppLockConfig,
  setLockState: (updater: AppLockState | ((prev: AppLockState) => AppLockState)) => void,
) {
  useEffect(() => {
    if (!isLockConfigured(lockConfig)) return;
    const touch = () => setLockState((s) => (isUnlocked(s) ? recordActivity(s, Date.now()) : s));
    window.addEventListener('pointerdown', touch);
    window.addEventListener('keydown', touch);
    const id = window.setInterval(() => {
      setLockState((s) => applyAutoLock(s, lockConfig, Date.now()));
    }, 10000);
    return () => {
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('keydown', touch);
      window.clearInterval(id);
    };
  }, [lockConfig]);

  // Android: пауза/возврат приложения — блокировка и авто-блокировка.
  useEffect(() => {
    const onLifecycle = (e: Event) => {
      const ev = parseLifecycleEvent((e as CustomEvent).detail);
      if (!ev) return;
      if (ev.event === 'pause') setLockState((s) => lockOnBackground(s, lockConfig));
      else setLockState((s) => applyAutoLock(s, lockConfig, Date.now()));
    };
    window.addEventListener(NATIVE_LIFECYCLE_EVENT, onLifecycle as EventListener);
    return () =>
      window.removeEventListener(NATIVE_LIFECYCLE_EVENT, onLifecycle as EventListener);
  }, [lockConfig]);
}

/** Секреты (ключ ИИ, пароль WebDAV): перенос legacy-значений в хранилище секретов. */
export function useSecretMigration(
  getSecretStore: () => SecretStoreLike,
  settingsRef: { current: AppSettings },
  setSettings: (settings: AppSettings) => void,
) {
  useEffect(() => {
    const store = getSecretStore();
    let alive = true;
    void (async () => {
      const next = await loadSecretsInto(store, settingsRef.current);
      if (!alive) return;
      settingsRef.current = next;
      setSettings(next);
      saveSettings(next);
    })();
    return () => {
      alive = false;
    };
  }, []);
}

/** «Что нового»: при первом запуске просто запоминаем версию, после обновления — показываем диалог. */
export function useWhatsNew(
  setWhatsNew: (value: { version: string; notes?: string } | null) => void,
  settingsRef: { current: AppSettings },
  setSettings: (settings: AppSettings) => void,
) {
  useEffect(() => {
    let alive = true;
    void (async () => {
      const version = await loadAppVersion(desktopApi());
      if (!alive) return;
      const cur = settingsRef.current;
      const last = cur.general.lastVersion;
      if (!last) {
        const next = { ...cur, general: { ...cur.general, lastVersion: version } };
        settingsRef.current = next;
        setSettings(next);
        saveSettings(next);
        return;
      }
      if (compareVersions(version, last) > 0) {
        setWhatsNew({ version });
        const next = { ...cur, general: { ...cur.general, lastVersion: version } };
        settingsRef.current = next;
        setSettings(next);
        saveSettings(next);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);
}

/** Android: шаринг текста в новую заметку. */
export function useShareSubscription(shareHandlerRef: { current: (payload: unknown) => void }) {
  useEffect(() => {
    let alive = true;
    const consume = (payload: unknown) => {
      if (alive) shareHandlerRef.current(payload);
    };
    try {
      const native = (
        window as unknown as { itsnotesNative?: { takeShare?: () => unknown } }
      ).itsnotesNative;
      const pending = native?.takeShare?.();
      if (pending) consume(pending);
    } catch {
      /* ignore */
    }
    const onShare = (e: Event) => consume((e as CustomEvent).detail);
    window.addEventListener(NATIVE_SHARE_EVENT, onShare as EventListener);
    return () => {
      alive = false;
      window.removeEventListener(NATIVE_SHARE_EVENT, onShare as EventListener);
    };
  }, []);
}

export function useLayoutCssVars(
  appRef: { current: HTMLElement | null },
  values: {
    sidebarWidth: number;
    dockWidth: number;
    sidebarCollapsedWidth: number;
    sidebarOpen: boolean;
    dockOpen: boolean;
  },
) {
  const { sidebarWidth, dockWidth, sidebarCollapsedWidth, sidebarOpen, dockOpen } = values;
  useEffect(() => {
    applyLayoutCssVars(appRef.current, {
      sidebarWidth,
      dockWidth,
      sidebarCollapsedWidth,
      sidebarOpen,
      dockOpen,
    });
  }, [sidebarWidth, dockWidth, sidebarCollapsedWidth, sidebarOpen, dockOpen]);
}

export function useReduceMotionPref() {
  useEffect(() => {
    try {
      const saved = localStorage.getItem('itsnotes.reduceMotion');
      const reduce =
        saved === '1'
          ? true
          : saved === '0'
            ? false
            : typeof window.matchMedia === 'function' &&
              prefersReducedMotion(window.matchMedia('(prefers-reduced-motion: reduce)'));
      document.documentElement.dataset.reduceMotion = reduce ? 'true' : 'false';
    } catch {
      /* ignore */
    }
  }, []);
}
