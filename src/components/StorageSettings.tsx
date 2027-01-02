import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import type { FileChangeEvent } from '../core/watcher';
import {
  SafError,
  createSafAdapter,
  isContentUri,
  type SafBridge,
} from '../core/safAdapter';
import { desktopApi } from '../core/fsstore';

export interface StorageSettingsProps {
  watchLog?: FileChangeEvent[];
}

const SAF_URI_KEY = 'itsnotes.saf.treeUri';

/** Панель настроек хранилища: Android SAF и наблюдение за файлами (watcher). */
export function StorageSettings({ watchLog = [] }: StorageSettingsProps): JSX.Element {
  const [treeUri, setTreeUri] = useState(() => {
    try {
      return localStorage.getItem(SAF_URI_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [safStatus, setSafStatus] = useState('');
  const [safBusy, setSafBusy] = useState(false);

  const saveTreeUri = (value: string) => {
    setTreeUri(value);
    try {
      localStorage.setItem(SAF_URI_KEY, value);
    } catch {
      /* ignore */
    }
  };

  const checkSaf = async () => {
    const trimmed = treeUri.trim();
    if (!isContentUri(trimmed)) {
      setSafStatus('Укажите корректный content:// tree-URI выбранной папки.');
      return;
    }
    const w = window as unknown as { itsnotesSafBridge?: SafBridge };
    if (!w.itsnotesSafBridge) {
      setSafStatus('Мост SAF не подключён в этой сборке (доступен в Android-приложении).');
      return;
    }
    setSafBusy(true);
    setSafStatus('Проверяю SAF…');
    try {
      const adapter = createSafAdapter(w.itsnotesSafBridge, { treeUri: trimmed });
      const entries = await adapter.walk('');
      setSafStatus(`SAF подключён: элементов ${entries.length}.`);
    } catch (e) {
      if (e instanceof SafError) setSafStatus(`Ошибка SAF (${e.code}): ${e.message}`);
      else setSafStatus(`Ошибка SAF: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSafBusy(false);
    }
  };

  const api = desktopApi();
  const canWatch = typeof api?.watchVault === 'function';

  return (
    <div class="settings__group">
      <div class="settings__group">
        <div class="settings__label">Android SAF</div>
        <p class="search__hint">
          Хранилище через Storage Access Framework: укажите tree-URI папки, выданный системным
          диалогом Android. В веб- и настольной сборке используется обычная папка vault.
        </p>
        <label class="settings__field">
          <span>Tree-URI папки</span>
          <input
            type="text"
            placeholder="content://com.android.externalstorage.documents/tree/primary%3Aitsnotes"
            value={treeUri}
            onInput={(e) => saveTreeUri(e.currentTarget.value)}
          />
        </label>
        <div class="settings__row">
          <button type="button" class="sketch__btn" disabled={safBusy} onClick={() => void checkSaf()}>
            {safBusy ? 'Проверяю…' : 'Проверить SAF'}
          </button>
          {safStatus && <span class="settings__check">{safStatus}</span>}
        </div>
      </div>

      <div class="settings__group">
        <div class="settings__label">Наблюдение за файлами</div>
        <p class="search__hint">
          {canWatch
            ? 'Watcher Electron активен: изменения во внешней папке vault подхватываются автоматически.'
            : 'Наблюдение за файлами доступно в настольной версии; в браузере страницы обновляются вручную.'}
        </p>
        <p class="search__hint">Последние события: {watchLog.length}</p>
        {watchLog.length > 0 && (
          <ul class="search__hint" style={{ paddingLeft: '18px', margin: 0 }}>
            {watchLog.slice(0, 8).map((ev, i) => (
              <li key={`${ev.path}-${ev.at}-${i}`}>
                <code>{ev.type}</code> {ev.path}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
