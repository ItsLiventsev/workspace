import { tr } from '../../core/i18n';
import type { ThemeMode } from '../../core/theme';
import { Icon } from '../Icon';
import { LABELS, MODES } from './prefs';

export interface TopbarProps {
  onToggleSidebar: () => void;
  goHome: () => void;
  saveState: 'saved' | 'saving' | 'error';
  i18n: { t: (key: string) => string };
  cloudEnabled: boolean;
  cloudState: 'idle' | 'syncing' | 'ok' | 'error';
  lastSync: string | null;
  onSyncNow: () => void;
  onOpenSearch: () => void;
  onOpenTools: () => void;
  onOpenHelp: () => void;
  mode: ThemeMode;
  onApplyTheme: (mode: ThemeMode) => void;
  onOpenSettings: () => void;
}

export function Topbar({
  onToggleSidebar,
  goHome,
  saveState,
  i18n,
  cloudEnabled,
  cloudState,
  lastSync,
  onSyncNow,
  onOpenSearch,
  onOpenTools,
  onOpenHelp,
  mode,
  onApplyTheme,
  onOpenSettings,
}: TopbarProps) {
  return (
    <header class="topbar">
      <div class="topbar__left">
        <button
          type="button"
          class="topbar__menu"
          aria-label={tr("Показать/скрыть навигацию")}
          title={tr("Показать/скрыть панель (Ctrl+Shift+B)")}
          onClick={onToggleSidebar}
        >
          <Icon name="panel" />
        </button>
        <button
          type="button"
          class="topbar__icon topbar__home"
          aria-label={tr("Домой — Сегодня")}
          title={tr("Домой — Сегодня")}
          onClick={goHome}
        >
          <Icon name="home" />
        </button>
      </div>
      <span class="topbar__spacer" />

      <div class="topbar__right">
        <div
          class="save-status"
          data-state={saveState}
          role="status"
          aria-live="polite"
          title={
            saveState === 'error'
              ? tr("Не удалось сохранить изменения")
              : tr("Изменения сохраняются автоматически")
          }
        >
          <span class="save-status__dot" aria-hidden="true" />
          <span class="save-status__text">
            {saveState === 'saving'
              ? i18n.t('common.saving')
              : saveState === 'error'
                ? i18n.t('save.failed')
                : i18n.t('common.saved')}
          </span>
        </div>

        {cloudEnabled && (
          <button
            type="button"
            class={`cloud-btn cloud-btn--${cloudState}`}
            disabled={cloudState === 'syncing'}
            onClick={onSyncNow}
            title={
              cloudState === 'ok' && lastSync
                ? tr("Синхронизировано в {0} — нажмите, чтобы синхронизировать снова", new Date(lastSync).toLocaleTimeString('ru-RU', {
                    hour: '2-digit',
                    minute: '2-digit',
                  }))
                : tr("Синхронизация с облаком (WebDAV)")
            }
          >
            <Icon name="cloud" size={16} />
            <span class="cloud-btn__label">
              {cloudState === 'syncing'
                ? tr("Синхронизация…")
                : cloudState === 'ok'
                  ? tr("В облаке")
                  : cloudState === 'error'
                    ? tr("Ошибка облака")
                    : tr("В облако")}
            </span>
          </button>
        )}

        <button
          type="button"
          class="topbar__search"
          title={tr("Поиск (Ctrl+P)")}
          aria-keyshortcuts="Control+P"
          onClick={onOpenSearch}
        >
          <Icon name="search" size={16} />
          <span class="topbar__search-label">{i18n.t('common.search')}</span>
          <kbd class="topbar__kbd" aria-hidden="true">Ctrl P</kbd>
        </button>

        <div class="topbar__group">
          <button
            type="button"
            class="topbar__icon topbar__icon--subtle"
            aria-label={tr("Инструменты")}
            title={tr("Инструменты: корзина, захват, импорт и экспорт, напоминания")}
            onClick={onOpenTools}
          >
            <Icon name="archive" />
          </button>
          <button
            type="button"
            class="topbar__icon topbar__icon--subtle"
            aria-label={tr("Справка и горячие клавиши")}
            title={tr("Справка и горячие клавиши")}
            onClick={onOpenHelp}
          >
            <Icon name="help" />
          </button>
        </div>

        <div class="theme-switch theme-switch--compact" role="group" aria-label={tr("Оформление")} data-mode={mode}>
          <span class="theme-switch__thumb" aria-hidden="true" />
          {MODES.map((m) => (
            <button
              type="button"
              key={m}
              class={mode === m ? 'theme-switch__btn is-active' : 'theme-switch__btn'}
              aria-pressed={mode === m}
              aria-label={LABELS[m]}
              title={LABELS[m]}
              onClick={() => onApplyTheme(m)}
            >
              <Icon name={m === 'light' ? 'sun' : m === 'dark' ? 'moon' : 'system'} size={15} />
            </button>
          ))}
        </div>

        <button
          type="button"
          class="topbar__icon topbar__icon--subtle"
          aria-label={i18n.t('settings.title')}
          title={i18n.t('settings.title')}
          onClick={onOpenSettings}
        >
          <Icon name="sliders" />
        </button>
      </div>
    </header>
  );
}
