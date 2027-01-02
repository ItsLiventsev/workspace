import { useRef, useState } from 'preact/hooks';
import { createToastStore, type ToastKind, type ToastStore } from '../../core/toasts';
import { usePlugins } from './plugins';
import {
  createMenuActionHandler,
  createShareHandler,
  createVaultChangedHandler,
  type AppHandlersDeps,
} from './handlers';
import type { FileChangeEvent } from '../../core/watcher';
import type { VaultChangeEvent } from '../../core/fsstore';

export type AppHandlersDepsInput = Omit<AppHandlersDeps, 'setWatchLog'>;

/** Хранилище тостов и уведомление notify. */
export function useNotifications() {
  const toastStoreRef = useRef<ToastStore | null>(null);
  if (!toastStoreRef.current) toastStoreRef.current = createToastStore();
  const notify = (text: string, kind: ToastKind = 'info') => {
    toastStoreRef.current?.push(text, { kind });
  };
  return { toastStoreRef, toastStore: toastStoreRef.current, notify };
}

/** Подключает обработчики Electron (меню, watcher, Android share) через ref. */
export function useAppHandlers(deps: AppHandlersDepsInput) {
  const menuActionRef = useRef<(action: string, payload?: unknown) => void>(() => {});
  const vaultChangedRef = useRef<(ev: VaultChangeEvent) => void>(() => {});
  const shareHandlerRef = useRef<(payload: unknown) => void>(() => {});
  const [watchLog, setWatchLog] = useState<FileChangeEvent[]>([]);
  const full: AppHandlersDeps = { ...deps, setWatchLog };
  menuActionRef.current = createMenuActionHandler(full);
  vaultChangedRef.current = createVaultChangedHandler(full);
  shareHandlerRef.current = createShareHandler(full);
  return { menuActionRef, vaultChangedRef, shareHandlerRef, watchLog };
}


