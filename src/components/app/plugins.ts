import { useEffect, useRef, useState } from 'preact/hooks';
import { tr } from '../../core/i18n';
import { desktopApi } from '../../core/fsstore';
import {
  builtinPlugins,
  createPluginRegistry,
  type PluginRegistry,
} from '../../core/plugins';
import {
  createPluginLoader,
  readPluginFiles,
  type Plugin2Info,
  type PluginLoader,
} from '../../core/pluginLoader';
import type { ToastKind } from '../../core/toasts';
import { PLUGINS2_KEY, PLUGINS_KEY, loadPluginState } from './prefs';

export function usePlugins(notify: (text: string, kind?: ToastKind) => void) {
  const registryRef = useRef<PluginRegistry | null>(null);
  if (!registryRef.current) {
    const reg = createPluginRegistry(loadPluginState());
    for (const p of builtinPlugins) {
      try {
        reg.register(p);
      } catch {
        /* дубликат плагина */
      }
    }
    registryRef.current = reg;
  }
  const [, bumpPlugins] = useState(0);

  const plugin2LoaderRef = useRef<PluginLoader | null>(null);
  if (!plugin2LoaderRef.current) {
    let savedPlugins2: Record<string, boolean> = {};
    try {
      const raw = localStorage.getItem(PLUGINS2_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object') savedPlugins2 = parsed as Record<string, boolean>;
    } catch {
      /* ignore */
    }
    plugin2LoaderRef.current = createPluginLoader({ state: savedPlugins2 });
  }
  const [plugins2, setPlugins2] = useState<Plugin2Info[]>([]);
  const [plugins2Busy, setPlugins2Busy] = useState(false);

  // Открытый API плагинов: window.itsnotesPlugins (register / commands / slashItems / themes / blockTypes).
  useEffect(() => {
    const w = window as unknown as { itsnotesPlugins?: PluginRegistry };
    w.itsnotesPlugins = registryRef.current ?? undefined;
    return () => {
      if (w.itsnotesPlugins === registryRef.current) delete w.itsnotesPlugins;
    };
  }, []);

  const togglePlugin = (id: string, enabled: boolean) => {
    const reg = registryRef.current;
    if (!reg) return;
    reg.setEnabled(id, enabled);
    const state = loadPluginState();
    state[id] = enabled;
    try {
      localStorage.setItem(PLUGINS_KEY, JSON.stringify(state));
    } catch {
      /* ignore */
    }
    bumpPlugins((v) => v + 1);
    notify(enabled ? tr("Плагин «{0}» включён", id) : tr("Плагин «{0}» выключен", id));
  };

  const loadPlugins2 = async () => {
    const loader = plugin2LoaderRef.current;
    if (!loader) return;
    const api = desktopApi();
    let root: string | null = null;
    try {
      root = localStorage.getItem('itsnotes.vaultRoot');
    } catch {
      root = null;
    }
    if (!api || !root) {
      setPlugins2(loader.list());
      return;
    }
    setPlugins2Busy(true);
    try {
      const files = await readPluginFiles(
        { listDir: (p) => api.listDir(p), readFile: (p) => api.readFile(p) },
        `${root}/plugins`,
      );
      setPlugins2(loader.loadFiles(files));
      bumpPlugins((v) => v + 1);
    } catch {
      setPlugins2(loader.list());
    } finally {
      setPlugins2Busy(false);
    }
  };

  const togglePlugin2 = (id: string, enabled: boolean) => {
    const loader = plugin2LoaderRef.current;
    if (!loader) return;
    const ok = loader.setEnabled(id, enabled);
    try {
      localStorage.setItem(PLUGINS2_KEY, JSON.stringify(loader.state));
    } catch {
      /* ignore */
    }
    setPlugins2(loader.list());
    bumpPlugins((v) => v + 1);
    notify(
      ok
        ? enabled
          ? tr("Плагин «{0}» включён", id)
          : tr("Плагин «{0}» выключен", id)
        : tr("Не удалось загрузить плагин «{0}»", id),
      ok ? 'info' : 'error',
    );
  };

  const removePlugin2 = (id: string, dir: string) => {
    const loader = plugin2LoaderRef.current;
    if (!loader) return;
    loader.remove(id, dir);
    try {
      localStorage.setItem(PLUGINS2_KEY, JSON.stringify(loader.state));
    } catch {
      /* ignore */
    }
    setPlugins2(loader.list());
    bumpPlugins((v) => v + 1);
    notify(tr("Плагин «{0}» убран из списка", id));
  };

  return {
    registryRef, plugin2LoaderRef, plugins2, plugins2Busy,
    togglePlugin, loadPlugins2, togglePlugin2, removePlugin2,
  };
}
