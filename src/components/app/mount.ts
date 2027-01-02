import { useEffect } from 'preact/hooks';
import type { Page } from '../../core/types';
import { makeDemoPage, type Store } from '../../core/store';
import { baseFilesFromDump } from '../../core/baseEmbed';
import {
  FolderStore,
  desktopApi,
  normalizeVaultEvent,
  type VaultChangeEvent,
} from '../../core/fsstore';
import type { PluginLoader } from '../../core/pluginLoader';

export interface VaultMountDeps {
  storeRef: { current: Store | null };
  vaultChangedRef: { current: (ev: VaultChangeEvent) => void };
  menuActionRef: { current: (action: string, payload?: unknown) => void };
  plugin2LoaderRef: { current: PluginLoader | null };
  setPages: (pages: Page[]) => void;
  setBaseFiles: (files: Record<string, string>) => void;
  loadPlugins2: () => Promise<void>;
}

/** Монтирование vault/плагинов: выбор папки, подписки Electron, демо-страница. */
export function useVaultMount(deps: VaultMountDeps) {
  const {
    storeRef,
    vaultChangedRef,
    menuActionRef,
    plugin2LoaderRef,
    setPages,
    setBaseFiles,
    loadPlugins2,
  } = deps;
  useEffect(() => {
    let alive = true;
    let offVault: (() => void) | undefined;
    let offMenu: (() => void) | undefined;
    let apiRef: ReturnType<typeof desktopApi> = null;
    (async () => {
      const api = desktopApi();
      apiRef = api;
      if (api) {
        try {
          let root = localStorage.getItem('itsnotes.vaultRoot');
          if (!root) {
            root = await api.chooseFolder();
            if (root) localStorage.setItem('itsnotes.vaultRoot', root);
          }
          if (root) {
            storeRef.current = new FolderStore(root, api);
            await api.watchVault?.(root);
          }
        } catch {
          /* остаёмся на localStorage */
        }
        offVault = api.onVaultChanged?.((raw) => {
          if (!alive) return;
          vaultChangedRef.current(normalizeVaultEvent(raw));
        });
        offMenu = api.onMenuAction?.((action, payload) => {
          if (alive) menuActionRef.current(action, payload);
        });
      }
      const store = storeRef.current!;
      let list = await store.listPages();
      if (alive && list.length === 0) {
        const saved = await store.savePage(makeDemoPage());
        list = [saved];
      }
      if (alive) setPages(list);
      try {
        const bases = baseFilesFromDump(await store.dump());
        if (alive) setBaseFiles(bases);
      } catch {
        /* vault может не отдавать .base-файлы */
      }
      if (alive) await loadPlugins2();
    })();
    return () => {
      alive = false;
      offVault?.();
      offMenu?.();
      apiRef?.watchVault?.(null);
      plugin2LoaderRef.current?.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
