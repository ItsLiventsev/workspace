import type { AppSettings } from '../../core/settings';
import { syncWithWebDav, type SyncConflictAnswer, type SyncConflictInfo } from '../../core/sync';
import type { Page } from '../../core/types';
import { tr } from '../../core/i18n';
import { useEffect } from 'preact/hooks';

export interface SyncConflictState {
  info: SyncConflictInfo;
  resolve: (answer: SyncConflictAnswer) => void;
}

export interface SyncDeps {
  storeRef: { current: unknown };
  setCloudState: (state: 'idle' | 'syncing' | 'ok' | 'error') => void;
  setLastSync: (iso: string) => void;
  setSyncConflict: (state: SyncConflictState | null | ((prev: SyncConflictState | null) => SyncConflictState | null)) => void;
  reloadPages: () => Promise<Page[]>;
}

export function createRunSync(deps: SyncDeps) {
  return async (s: AppSettings): Promise<string> => {
    const store = deps.storeRef.current as Parameters<typeof syncWithWebDav>[0];
    deps.setCloudState('syncing');
    try {
      const res = await syncWithWebDav(store, s, {
        askConflict: (path, info) =>
          new Promise<SyncConflictAnswer>((resolve) => {
            deps.setSyncConflict({
              info: info ?? { path, hasBase: false, local: '', conflicts: [], autoMerged: false },
              resolve,
            });
          }),
      });
      await deps.reloadPages();
      const parts = [tr("загружено {0}", res.uploaded), tr("скачано {0}", res.downloaded)];
      if (res.skipped) parts.push(tr("без изменений {0}", res.skipped));
      if (res.merged) parts.push(tr("объединено {0}", res.merged));
      if (res.conflicts) parts.push(tr("конфликтов {0}", res.conflicts));
      if (res.errors.length) parts.push(tr("ошибок {0}: {1}", res.errors.length, res.errors[0]));
      deps.setCloudState(res.errors.length ? 'error' : 'ok');
      deps.setLastSync(new Date().toISOString());
      return tr("Синхронизация: {0}", parts.join(', '));
    } catch (e) {
      deps.setCloudState('error');
      return tr("Ошибка синхронизации: {0}", e instanceof Error ? e.message : String(e));
    }
  };
}

/** Автосинхронизация WebDAV по таймеру (раз в 5 минут, пока приложение открыто). */
export function useAutoSync(settings: AppSettings, runSync: (s: AppSettings) => Promise<string>) {
  useEffect(() => {
    if (!settings.autoSync || settings.syncMode !== 'webdav' || !settings.webdavUrl.trim()) return;
    const id = window.setInterval(() => {
      void runSync(settings);
    }, 5 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [settings]);
}
