import { useEffect, useState } from 'preact/hooks';
import type { AppSettings } from '../core/settings';
import { webdavCheck } from '../core/webdav';

export interface SettingsDialogProps {
  open: boolean;
  settings: AppSettings;
  onClose: () => void;
  onSave: (s: AppSettings) => void;
  onSync?: (s: AppSettings) => Promise<string>;
}

export function SettingsDialog({ open, settings, onClose, onSave, onSync }: SettingsDialogProps) {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [check, setCheck] = useState<string | null>(null);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(settings);
      setCheck(null);
      setSyncMsg(null);
      setSyncing(false);
    }
  }, [open]);

  if (!open) return null;

  const isDav = draft.syncMode === 'webdav';

  const runCheck = async () => {
    if (!draft.webdavUrl.trim()) {
      setCheck('Укажите адрес WebDAV');
      return;
    }
    setCheck('Проверяю…');
    const r = await webdavCheck(draft.webdavUrl.trim(), draft.webdavUser, draft.webdavPass);
    setCheck(r.ok ? `Подключение работает (${r.status})` : `Не удалось подключиться (${r.status || 'сеть'})`);
  };

  const runSync = async () => {
    if (!onSync) return;
    if (!draft.webdavUrl.trim()) {
      setSyncMsg('Укажите адрес WebDAV');
      return;
    }
    setSyncing(true);
    setSyncMsg('Синхронизирую…');
    try {
      const msg = await onSync(draft);
      setSyncMsg(msg);
    } catch (e) {
      setSyncMsg(`Ошибка синхронизации: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div class="search-backdrop" onMouseDown={onClose}>
      <div class="search" onMouseDown={(e) => e.stopPropagation()}>
        <div class="history__head">
          <strong>Настройки</strong>
          <button type="button" class="editor__link" onClick={onClose}>
            Закрыть
          </button>
        </div>

        <div class="settings__group">
          <div class="settings__label">Синхронизация</div>
          <label class="settings__radio">
            <input
              type="radio"
              name="syncmode"
              checked={draft.syncMode === 'folder'}
              onChange={() => {
                setDraft({ ...draft, syncMode: 'folder' });
                setCheck(null);
              }}
            />
            Папка (Яндекс.Диск / Google Диск)
          </label>
          <label class="settings__radio">
            <input
              type="radio"
              name="syncmode"
              checked={draft.syncMode === 'webdav'}
              onChange={() => {
                setDraft({ ...draft, syncMode: 'webdav' });
                setCheck(null);
              }}
            />
            WebDAV
          </label>
          <p class="search__hint">
            Папка — стор .md-файлов, которую синхронизирует клиент диска. WebDAV — прямая запись на сервер
            (Яндекс.Диск WebDAV, rclone serve webdav и т.п.).
          </p>
        </div>

        {isDav && (
          <div class="settings__group">
            <label class="settings__field">
              <span>Адрес WebDAV</span>
              <input
                type="url"
                placeholder="https://dav.example.com/itsnotes"
                value={draft.webdavUrl}
                onInput={(e) => setDraft({ ...draft, webdavUrl: e.currentTarget.value })}
              />
            </label>
            <label class="settings__field">
              <span>Логин</span>
              <input
                type="text"
                placeholder="логин"
                value={draft.webdavUser}
                onInput={(e) => setDraft({ ...draft, webdavUser: e.currentTarget.value })}
              />
            </label>
            <label class="settings__field">
              <span>Пароль</span>
              <input
                type="password"
                placeholder="пароль"
                value={draft.webdavPass}
                onInput={(e) => setDraft({ ...draft, webdavPass: e.currentTarget.value })}
              />
            </label>
            <div class="settings__row">
              <button type="button" class="sketch__btn" onClick={() => void runCheck()}>
                Проверить подключение
              </button>
              <button type="button" class="sketch__btn" disabled={syncing} onClick={() => void runSync()}>
                Синхронизировать сейчас
              </button>
              {check && <span class="settings__check">{check}</span>}
            </div>
            {syncMsg && <span class="settings__check">{syncMsg}</span>}
          </div>
        )}

        <div class="settings__row">
          <button
            type="button"
            class="btn btn--primary"
            onClick={() => {
              onSave(draft);
              onClose();
            }}
          >
            Сохранить
          </button>
          <button type="button" class="btn" onClick={onClose}>
            Отмена
          </button>
        </div>
      </div>
    </div>
  );
}
