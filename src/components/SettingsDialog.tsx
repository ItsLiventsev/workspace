import { useEffect, useState } from 'preact/hooks';
import type { AppSettings } from '../core/settings';
import { webdavCheck } from '../core/webdav';
import {
  defaultBaseUrl,
  defaultModel,
  isAiConfigured,
  testAiConnection,
  type AiProvider,
} from '../core/ai';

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
  const [aiCheck, setAiCheck] = useState<string | null>(null);
  const [aiChecking, setAiChecking] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(settings);
      setCheck(null);
      setSyncMsg(null);
      setSyncing(false);
      setAiCheck(null);
      setAiChecking(false);
    }
  }, [open]);

  if (!open) return null;

  const isDav = draft.syncMode === 'webdav';

  const patchAi = (patch: Partial<AppSettings['ai']>) =>
    setDraft({ ...draft, ai: { ...draft.ai, ...patch } });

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

  const runAiCheck = async () => {
    setAiChecking(true);
    setAiCheck('Проверяю…');
    try {
      const r = await testAiConnection(draft.ai);
      setAiCheck(
        r.ok
          ? `Ответ получен: ${(r.content || 'ок').slice(0, 60)}`
          : `Ошибка: ${r.error || 'нет ответа'}`,
      );
    } catch (e) {
      setAiCheck(`Ошибка: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setAiChecking(false);
    }
  };

  const changeProvider = (p: AiProvider) => {
    const prevUrl = defaultBaseUrl(draft.ai.provider);
    const prevModel = defaultModel(draft.ai.provider);
    patchAi({
      provider: p,
      baseUrl: !draft.ai.baseUrl || draft.ai.baseUrl === prevUrl ? defaultBaseUrl(p) : draft.ai.baseUrl,
      model: !draft.ai.model || draft.ai.model === prevModel ? defaultModel(p) : draft.ai.model,
    });
    setAiCheck(null);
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

        <div class="settings__group">
          <div class="settings__label">ИИ-помощник</div>
          <label class="settings__radio">
            <input
              type="checkbox"
              checked={draft.ai.enabled}
              onChange={(e) => patchAi({ enabled: e.currentTarget.checked })}
            />
            Включить ИИ (действия в редакторе)
          </label>
          <label class="settings__field">
            <span>Провайдер</span>
            <select
              value={draft.ai.provider}
              onChange={(e) => changeProvider(e.currentTarget.value as AiProvider)}
            >
              <option value="openai">OpenAI</option>
              <option value="openrouter">OpenRouter</option>
              <option value="ollama">Ollama (локально)</option>
              <option value="custom">Свой OpenAI-совместимый</option>
            </select>
          </label>
          <label class="settings__field">
            <span>Адрес API (base URL)</span>
            <input
              type="url"
              placeholder="https://api.openai.com/v1"
              value={draft.ai.baseUrl}
              onInput={(e) => patchAi({ baseUrl: e.currentTarget.value })}
            />
          </label>
          <label class="settings__field">
            <span>Модель</span>
            <input
              type="text"
              placeholder="gpt-4o-mini"
              value={draft.ai.model}
              onInput={(e) => patchAi({ model: e.currentTarget.value })}
            />
          </label>
          <label class="settings__field">
            <span>API-ключ</span>
            <input
              type="password"
              placeholder={draft.ai.provider === 'ollama' ? 'для Ollama не нужен' : 'ключ'}
              value={draft.ai.apiKey}
              onInput={(e) => patchAi({ apiKey: e.currentTarget.value })}
            />
          </label>
          <label class="settings__field">
            <span>Температура (0–2)</span>
            <input
              type="number"
              min="0"
              max="2"
              step="0.1"
              value={draft.ai.temperature ?? 0.4}
              onInput={(e) => {
                const v = Number(e.currentTarget.value);
                patchAi({ temperature: Number.isFinite(v) ? Math.min(2, Math.max(0, v)) : 0.4 });
              }}
            />
          </label>
          <div class="settings__row">
            <button type="button" class="sketch__btn" disabled={aiChecking} onClick={() => void runAiCheck()}>
              Проверить ИИ
            </button>
            {aiCheck && <span class="settings__check">{aiCheck}</span>}
          </div>
          <p class="search__hint">
            Ключ хранится только в этом браузере (localStorage) и отправляется напрямую на указанный адрес.
            Для локальной Ollama ключ не нужен.{' '}
            {isAiConfigured(draft.ai) ? '' : 'Сейчас ИИ не настроен — действия в редакторе будут недоступны.'}
          </p>
        </div>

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
