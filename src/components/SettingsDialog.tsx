import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { AppSettings } from '../core/settings';
import { webdavCheck } from '../core/webdav';
import {
  defaultBaseUrl,
  defaultModel,
  isAiConfigured,
  testAiConnection,
  type AiProvider,
} from '../core/ai';
import {
  ACCENTS,
  FONTS,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  RADIUS_MAX,
  RADIUS_MIN,
  type Density,
} from '../core/appearance';
import type { PluginInfo } from '../core/plugins';
import type { Plugin2Info, PluginDuplicateReport } from '../core/pluginLoader';
import { desktopApi, secretStoreApi } from '../core/fsstore';
import {
  canCheckUpdates,
  checkForUpdate,
  loadAppVersion,
  UPDATE_CHANNELS,
  type CheckResult,
  type UpdateChannel,
} from '../core/updater';
import { aboutInfo } from '../core/about';
import {
  collectDiagnostics,
  formatDiagnostics,
  measureLocalStorage,
  type DiagnosticCheck,
} from '../core/diagnostics';
import {
  searchSettings,
  SETTINGS_SECTION_LABELS,
  type SettingsSearchItem,
} from '../core/settingsSearch';
import { Icon, type IconName } from './Icon';
import { PluginsManager } from './PluginsManager';
import { StorageSettings } from './StorageSettings';
import { createI18n, SUPPORTED_LOCALES, tr } from '../core/i18n';
import type { FileChangeEvent } from '../core/watcher';
import {
  prefersReducedMotion,
  rovingIndexForKey,
  rovingTabIndex,
  tabAria,
  tablistAria,
} from '../core/a11y';
import { useModal } from './Modal';

type SectionId =
  | 'general'
  | 'storage'
  | 'sync'
  | 'appearance'
  | 'ai'
  | 'plugins'
  | 'privacy'
  | 'updates'
  | 'about';

const SECTIONS: { id: SectionId; label: string; icon: IconName }[] = [
  { id: 'general', label: tr("Основные"), icon: 'sliders' },
  { id: 'storage', label: tr("Хранилище"), icon: 'file' },
  { id: 'sync', label: tr("Синхронизация"), icon: 'cloud' },
  { id: 'appearance', label: tr("Внешний вид"), icon: 'palette' },
  { id: 'ai', label: tr("ИИ-помощник"), icon: 'sparkles' },
  { id: 'plugins', label: tr("Плагины"), icon: 'puzzle' },
  { id: 'privacy', label: tr("Приватность"), icon: 'eye' },
  { id: 'updates', label: tr("Обновления"), icon: 'download' },
  { id: 'about', label: tr("О программе и право"), icon: 'file' },
];

function updateStatusLabel(r: CheckResult): string {
  switch (r.status) {
    case 'available':
      return tr("Доступна версия {0}", r.latest?.version ?? '');
    case 'up-to-date':
      return tr("Установлена последняя версия");
    case 'skipped':
      return r.message ?? tr("Версия пропущена");
    case 'no-releases':
      return r.message ?? tr("Релизов пока нет");
    case 'rate-limit':
      return r.message ?? tr("Превышен лимит запросов к GitHub");
    case 'unsupported':
      return r.message ?? tr("Проверка недоступна");
    default:
      return r.message ?? tr("Не удалось проверить обновления");
  }
}

export interface SettingsDialogProps {
  open: boolean;
  settings: AppSettings;
  onClose: () => void;
  onSave: (s: AppSettings) => void;
  onSync?: (s: AppSettings) => Promise<string>;
  plugins?: PluginInfo[];
  onTogglePlugin?: (id: string, enabled: boolean) => void;
  /** Плагины 2.0 из vault (loader.list()); если не передано, блок «Плагины 2.0» не показывается. */
  plugins2?: Plugin2Info[];
  /** Конфликты идентификаторов плагинов 2.0 (loader.duplicates()). */
  plugins2Duplicates?: PluginDuplicateReport;
  /** Включить/выключить плагин 2.0 по id. */
  onTogglePlugin2?: (id: string, enabled: boolean) => void;
  /** Перечитать плагины 2.0 из vault. */
  onReloadPlugins2?: () => void;
  /** Удалить папку плагина 2.0 из vault. */
  onRemovePlugin2?: (id: string, dir: string) => void;
  /** Идёт перечитывание списка плагинов 2.0. */
  plugins2Busy?: boolean;
  /** Содержимое раздела «Приватность» (LockScreen/PrivacySettings из app.tsx). */
  privacyPanel?: ComponentChildren;
  /** Последние события watcher для панели «Хранилище». */
  watchLog?: FileChangeEvent[];
}

export function SettingsDialog({
  open,
  settings,
  onClose,
  onSave,
  onSync,
  plugins,
  onTogglePlugin,
  plugins2,
  plugins2Duplicates,
  onTogglePlugin2,
  onReloadPlugins2,
  onRemovePlugin2,
  plugins2Busy,
  privacyPanel,
  watchLog = [],
}: SettingsDialogProps) {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const i18n = createI18n(draft.general.language);
  const { panelRef: modalRef, dialogProps } = useModal<HTMLDivElement>({
    open,
    onClose,
    label: i18n.t('settings.title'),
  });
  const [reduceMotion, setReduceMotion] = useState(() => {
    try {
      const saved = localStorage.getItem('itsnotes.reduceMotion');
      if (saved === '1') return true;
      if (saved === '0') return false;
      const mq = typeof window !== 'undefined' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
      return prefersReducedMotion(mq);
    } catch {
      return false;
    }
  });
  const [check, setCheck] = useState<string | null>(null);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [aiCheck, setAiCheck] = useState<string | null>(null);
  const [aiChecking, setAiChecking] = useState(false);
  const [appVersion, setAppVersion] = useState('0.1.0');
  const [updateState, setUpdateState] = useState<CheckResult | null>(null);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [diagnostics, setDiagnostics] = useState<DiagnosticCheck[] | null>(null);
  const [diagChecking, setDiagChecking] = useState(false);
  const [tab, setTab] = useState<SectionId>('sync');
  const [search, setSearch] = useState('');
  const [hit, setHit] = useState<string | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  // Пока UI показывает только 5 базовых разделов, результаты поиска из
  // ещё не подключённых разделов (реестр шире) отфильтровываем, чтобы
  // клик не переключал на пустую вкладку. Подключение — в WP-0.6.
  const searchResults = searchSettings(search).filter(
    (it): it is SettingsSearchItem & { section: SectionId } =>
      SECTIONS.some((s) => s.id === it.section),
  );

  useEffect(() => {
    if (open) {
      setDraft(settings);
      setCheck(null);
      setSyncMsg(null);
      setSyncing(false);
      setAiCheck(null);
      setAiChecking(false);
      setUpdateState(null);
      setUpdateChecking(false);
      setDiagnostics(null);
      setDiagChecking(false);
      setSearch('');
      setHit(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    void loadAppVersion(desktopApi()).then((v) => {
      if (alive) setAppVersion(v);
    });
    return () => {
      alive = false;
    };
  }, [open]);

  // Подсветка найденного пункта настроек после перехода из поиска.
  useEffect(() => {
    if (!open || !hit) return undefined;
    const body = document.querySelector('.settings-modal__body');
    if (!body) return undefined;
    const nodes = Array.from(
      body.querySelectorAll<HTMLElement>('.settings__field span, .settings__label, .settings__radio'),
    );
    const q = hit.toLowerCase();
    const target = nodes.find((el) => (el.textContent ?? '').trim().toLowerCase().includes(q));
    if (target) {
      target.classList.add('is-search-hit');
      const group = target.closest<HTMLElement>('.settings__field, .settings__group');
      group?.classList.add('is-search-hit-group');
      try {
        (group ?? target).scrollIntoView({ block: 'center' });
      } catch {
        /* в тестовом окружении scrollIntoView может отсутствовать */
      }
    }
    const timer = window.setTimeout(() => {
      document
        .querySelectorAll('.is-search-hit, .is-search-hit-group')
        .forEach((el) => el.classList.remove('is-search-hit', 'is-search-hit-group'));
      setHit(null);
    }, 2400);
    return () => window.clearTimeout(timer);
  }, [open, hit, tab]);

  if (!open) return null;

  const activeSection = SECTIONS.findIndex((s) => s.id === tab);
  const onNavKeyDown = (e: JSX.TargetedKeyboardEvent<HTMLElement>) => {
    const next = rovingIndexForKey(e.key, activeSection, SECTIONS.length, {
      orientation: 'vertical',
      loop: true,
    });
    if (next < 0 || next >= SECTIONS.length) return;
    e.preventDefault();
    setTab(SECTIONS[next].id);
    const buttons = navRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    buttons?.[next]?.focus();
  };

  const isDav = draft.syncMode === 'webdav';
  const secureSecrets = !!secretStoreApi();
  const updatesAvailable = canCheckUpdates();

  const patchAi = (patch: Partial<AppSettings['ai']>) =>
    setDraft((d) => ({ ...d, ai: { ...d.ai, ...patch } }));

  const patchAppearance = (patch: Partial<AppSettings['appearance']>) =>
    setDraft((d) => ({ ...d, appearance: { ...d.appearance, ...patch } }));

  const patchGeneral = (patch: Partial<AppSettings['general']>) =>
    setDraft((d) => ({ ...d, general: { ...d.general, ...patch } }));

  const runUpdateCheck = async () => {
    if (!canCheckUpdates()) {
      setUpdateState({
        status: 'unsupported',
        currentVersion: appVersion,
        checkedAt: Date.now(),
        message: tr("Проверка обновлений доступна в настольной версии (Electron)."),
      });
      return;
    }
    setUpdateChecking(true);
    try {
      const r = await checkForUpdate({
        currentVersion: appVersion,
        channel: draft.general.updateChannel,
        skippedVersion: draft.general.skippedVersion,
        now: Date.now(),
      });
      setUpdateState(r);
      patchGeneral({ lastUpdateCheckAt: r.checkedAt });
    } finally {
      setUpdateChecking(false);
    }
  };

  const runDiagnosticsCheck = async () => {
    setDiagChecking(true);
    try {
      const api = desktopApi();
      const desktop = !!api;
      let vaultRoot: string | null = null;
      let vaultAccessible: boolean | null = null;
      const getVaultRoot = api?.getVaultRoot?.bind(api);
      if (getVaultRoot) {
        try {
          vaultRoot = await getVaultRoot();
        } catch {
          vaultRoot = null;
        }
      }
      const listDir = api?.listDir?.bind(api);
      if (vaultRoot && listDir) {
        try {
          await listDir(vaultRoot);
          vaultAccessible = true;
        } catch {
          vaultAccessible = false;
        }
      }
      setDiagnostics(
        collectDiagnostics(draft, {
          secureSecrets,
          desktop,
          vaultRoot,
          vaultAccessible,
          storage: measureLocalStorage(),
        }),
      );
    } finally {
      setDiagChecking(false);
    }
  };

  const runCheck = async () => {
    if (!draft.webdavUrl.trim()) {
      setCheck(tr("Укажите адрес WebDAV"));
      return;
    }
    setCheck(tr("Проверяю…"));
    const r = await webdavCheck(draft.webdavUrl.trim(), draft.webdavUser, draft.webdavPass);
    setCheck(r.ok ? tr("Подключение работает ({0})", r.status) : tr("Не удалось подключиться ({0})", r.status || 'сеть'));
  };

  const runSync = async () => {
    if (!onSync) return;
    if (!draft.webdavUrl.trim()) {
      setSyncMsg(tr("Укажите адрес WebDAV"));
      return;
    }
    setSyncing(true);
    setSyncMsg(tr("Синхронизирую…"));
    try {
      const msg = await onSync(draft);
      setSyncMsg(msg);
    } catch (e) {
      setSyncMsg(tr("Ошибка синхронизации: {0}", e instanceof Error ? e.message : String(e)));
    } finally {
      setSyncing(false);
    }
  };

  const runAiCheck = async () => {
    setAiChecking(true);
    setAiCheck(tr("Проверяю…"));
    try {
      const r = await testAiConnection(draft.ai);
      setAiCheck(
        r.ok
          ? tr("Ответ получен: {0}", (r.content || 'ок').slice(0, 60))
          : tr("Ошибка: {0}", r.error || 'нет ответа'),
      );
    } catch (e) {
      setAiCheck(tr("Ошибка: {0}", e instanceof Error ? e.message : String(e)));
    } finally {
      setAiChecking(false);
    }
  };

  const changeProvider = (p: AiProvider) => {
    setDraft((d) => {
      const prevUrl = defaultBaseUrl(d.ai.provider);
      const prevModel = defaultModel(d.ai.provider);
      return {
        ...d,
        ai: {
          ...d.ai,
          provider: p,
          baseUrl: !d.ai.baseUrl || d.ai.baseUrl === prevUrl ? defaultBaseUrl(p) : d.ai.baseUrl,
          model: !d.ai.model || d.ai.model === prevModel ? defaultModel(p) : d.ai.model,
        },
      };
    });
    setAiCheck(null);
  };

  const activeLabel = SECTIONS.find((s) => s.id === tab)?.label ?? i18n.t('settings.title');

  const setReduceMotionPref = (on: boolean) => {
    setReduceMotion(on);
    try {
      localStorage.setItem('itsnotes.reduceMotion', on ? '1' : '0');
      document.documentElement.dataset.reduceMotion = on ? 'true' : 'false';
    } catch {
      /* ignore */
    }
  };

  return (
    <div class="search-backdrop" onMouseDown={onClose}>
      <div
        ref={modalRef}
        class="settings-modal"
        tabIndex={-1}
        {...dialogProps}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div class="settings-modal__side">
          <div class="settings-modal__brand">{i18n.t('settings.title')}</div>
          <div class="settings-search">
            <input
              class="settings-search__input"
              type="search"
              placeholder={tr("Поиск по настройкам…")}
              aria-label={tr("Поиск по настройкам")}
              value={search}
              onInput={(e) => setSearch(e.currentTarget.value)}
            />
            {search.trim() !== '' && (
              <ul class="settings-search__list" role="listbox" aria-label={tr("Найденные настройки")}>
                {searchResults.length === 0 && (
                  <li class="settings-search__empty">{tr("Ничего не найдено")}</li>
                )}
                {searchResults.map((it) => (
                  <li key={`${it.section}:${it.label}`}>
                    <button
                      type="button"
                      class="settings-search__item"
                      onClick={() => {
                        setTab(it.section);
                        setSearch('');
                        setHit(it.label);
                      }}
                    >
                      <span class="settings-search__label">{it.label}</span>
                      <span class="settings-search__section">
                        {SETTINGS_SECTION_LABELS[it.section]}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <nav
            ref={navRef}
            class="settings-nav"
            {...(tablistAria({ label: tr("Разделы настроек"), orientation: 'vertical' }) as unknown as Record<string, unknown>)}
            onKeyDown={onNavKeyDown}
          >
            {SECTIONS.map((s, i) => (
              <button
                type="button"
                key={s.id}
                {...(tabAria({ selected: tab === s.id }) as unknown as Record<string, unknown>)}
                class={tab === s.id ? 'settings-nav__item is-active' : 'settings-nav__item'}
                tabIndex={rovingTabIndex(i, activeSection)}
                onClick={() => setTab(s.id)}
              >
                <Icon name={s.icon} size={16} />
                <span>{s.label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div class="settings-modal__main">
          <div class="settings-modal__head">
            <strong class="settings-modal__title">{activeLabel}</strong>
            <button
              type="button"
              class="settings-modal__close"
              aria-label={tr("Закрыть настройки")}
              title={tr("Закрыть")}
              onClick={onClose}
            >
              ×
            </button>
          </div>

          <div class="settings-modal__body">
        {tab === 'general' && (
          <>
            <div class="settings__group">
              <div class="settings__label">{i18n.t('settings.general')}</div>
              <label class="settings__field">
                <span>{i18n.t('settings.language')}</span>
                <select
                  value={draft.general.language}
                  onChange={(e) =>
                    patchGeneral({ language: e.currentTarget.value === 'en' ? 'en' : 'ru' })
                  }
                >
                  {SUPPORTED_LOCALES.map((loc) => (
                    <option key={loc} value={loc}>
                      {i18n.t(`settings.language.${loc}`)}
                    </option>
                  ))}
                </select>
              </label>
              <p class="search__hint">
                {tr("Язык применяется к основным подписям интерфейса, настройкам и новым инструментам; часть старых экранов может оставаться на русском.")} </p>
            </div>
            <div class="settings__group">
              <div class="settings__label">{i18n.t('settings.accessibility')}</div>
              <label class="settings__radio">
                <input
                  type="checkbox"
                  checked={reduceMotion}
                  onChange={(e) => setReduceMotionPref(e.currentTarget.checked)}
                />
                {i18n.t('settings.reduceMotion')}
              </label>
              <p class="search__hint">
                {tr("Отключает плавные переходы и анимации; системная настройка «уменьшить движение» учитывается по умолчанию.")} </p>
            </div>
          </>
        )}

        {tab === 'storage' && <StorageSettings watchLog={watchLog} />}

        {tab === 'sync' && (
        <>
        <div class="settings__group">
          <div class="settings__label">{tr("Синхронизация")}</div>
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
            {tr("Папка (Яндекс.Диск / Google Диск)")} </label>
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
            {tr("Папка — стор .md-файлов, которую синхронизирует клиент диска. WebDAV — прямая запись на сервер (Яндекс.Диск WebDAV, rclone serve webdav и т.п.).")} </p>
        </div>

        {isDav && (
          <div class="settings__group">
            <label class="settings__field">
              <span>{tr("Адрес WebDAV")}</span>
              <input
                type="url"
                placeholder="https://dav.example.com/itsnotes"
                value={draft.webdavUrl}
                onInput={(e) => setDraft({ ...draft, webdavUrl: e.currentTarget.value })}
              />
            </label>
            <label class="settings__field">
              <span>{tr("Логин")}</span>
              <input
                type="text"
                placeholder={tr("логин")}
                value={draft.webdavUser}
                onInput={(e) => setDraft({ ...draft, webdavUser: e.currentTarget.value })}
              />
            </label>
            <label class="settings__field">
              <span>{tr("Пароль")}</span>
              <input
                type="password"
                placeholder={tr("пароль")}
                value={draft.webdavPass}
                onInput={(e) => setDraft({ ...draft, webdavPass: e.currentTarget.value })}
              />
            </label>
            <p class="search__hint">
              {secureSecrets
                ? tr("Пароль хранится в защищённом хранилище ОС (safeStorage) и не записывается в localStorage.")
                : tr("В веб-версии пароль действует только до перезагрузки страницы (в памяти) и не записывается в localStorage.")}
            </p>
            <div class="settings__row">
              <button type="button" class="sketch__btn" onClick={() => void runCheck()}>
                {tr("Проверить подключение")} </button>
              <button type="button" class="sketch__btn" disabled={syncing} onClick={() => void runSync()}>
                {tr("Синхронизировать сейчас")} </button>
              {check && <span class="settings__check">{check}</span>}
            </div>
            {syncMsg && <span class="settings__check">{syncMsg}</span>}
            <label class="settings__radio">
              <input
                type="checkbox"
                checked={draft.autoSync}
                onChange={(e) => {
                  const on = e.currentTarget.checked;
                  setDraft((d) => ({ ...d, autoSync: on }));
                }}
              />
              {tr("Автосинхронизация раз в 5 минут, пока приложение открыто")} </label>
          </div>
        )}
        </>
        )}

        {tab === 'appearance' && (
        <div class="settings__group">
          <div class="settings__label">{tr("Внешний вид")}</div>
          <div class="settings__field">
            <span>{tr("Акцентная палитра")}</span>
            <div class="appearance__accents" role="group" aria-label={tr("Акцентная палитра")}>
              {ACCENTS.map((a) => (
                <button
                  type="button"
                  key={a.id}
                  class={draft.appearance.accent === a.id ? 'accent-chip is-active' : 'accent-chip'}
                  title={a.label}
                  aria-pressed={draft.appearance.accent === a.id}
                  onClick={() => patchAppearance({ accent: a.id })}
                >
                  <span class="accent-chip__dot" style={{ background: a.color }} />
                  <span class="accent-chip__label">{a.label}</span>
                </button>
              ))}
            </div>
          </div>
          <label class="settings__field">
            <span>{tr("Шрифт текста")}</span>
            <select
              value={draft.appearance.font}
              onChange={(e) => patchAppearance({ font: e.currentTarget.value })}
            >
              {FONTS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <label class="settings__field">
            <span>{tr("Размер текста:")} {draft.appearance.fontSize} px</span>
            <input
              type="range"
              min={FONT_SIZE_MIN}
              max={FONT_SIZE_MAX}
              step="1"
              value={draft.appearance.fontSize}
              onInput={(e) => {
                const v = Number(e.currentTarget.value);
                patchAppearance({ fontSize: Number.isFinite(v) ? v : draft.appearance.fontSize });
              }}
            />
          </label>
          <label class="settings__field">
            <span>{tr("Плотность интерфейса")}</span>
            <select
              value={draft.appearance.density}
              onChange={(e) => patchAppearance({ density: e.currentTarget.value as Density })}
            >
              <option value="compact">{tr("Компактная")}</option>
              <option value="normal">{tr("Обычная")}</option>
              <option value="comfortable">{tr("Просторная")}</option>
            </select>
          </label>
          <label class="settings__field">
            <span>{tr("Скругление углов:")} {draft.appearance.radius} px</span>
            <input
              type="range"
              min={RADIUS_MIN}
              max={RADIUS_MAX}
              step="1"
              value={draft.appearance.radius}
              onInput={(e) => {
                const v = Number(e.currentTarget.value);
                patchAppearance({ radius: Number.isFinite(v) ? v : draft.appearance.radius });
              }}
            />
          </label>
          <label class="settings__radio">
            <input
              type="checkbox"
              checked={draft.general.showTabs}
              onChange={(e) => patchGeneral({ showTabs: e.currentTarget.checked })}
            />
            {tr("Показывать меню вкладок")}
          </label>
          <p class="search__hint">
            {tr("Включает или скрывает полосу вкладок над рабочей областью. Можно переключать также из палитры команд.")}
          </p>
        </div>
        )}

        {tab === 'ai' && (
        <div class="settings__group">
          <div class="settings__label">{tr("ИИ-помощник")}</div>
          <label class="settings__radio">
            <input
              type="checkbox"
              checked={draft.ai.enabled}
              onChange={(e) => patchAi({ enabled: e.currentTarget.checked })}
            />
            {tr("Включить ИИ (действия в редакторе)")} </label>
          <label class="settings__field">
            <span>{tr("Провайдер")}</span>
            <select
              value={draft.ai.provider}
              onChange={(e) => changeProvider(e.currentTarget.value as AiProvider)}
            >
              <option value="openai">OpenAI</option>
              <option value="openrouter">OpenRouter</option>
              <option value="ollama">{tr("Ollama (локально)")}</option>
              <option value="custom">{tr("Свой OpenAI-совместимый")}</option>
            </select>
          </label>
          <label class="settings__field">
            <span>{tr("Адрес API (base URL)")}</span>
            <input
              type="url"
              placeholder="https://api.openai.com/v1"
              value={draft.ai.baseUrl}
              onInput={(e) => patchAi({ baseUrl: e.currentTarget.value })}
            />
          </label>
          <label class="settings__field">
            <span>{tr("Модель")}</span>
            <input
              type="text"
              placeholder="gpt-4o-mini"
              value={draft.ai.model}
              onInput={(e) => patchAi({ model: e.currentTarget.value })}
            />
          </label>
          <label class="settings__field">
            <span>{tr("API-ключ")}</span>
            <input
              type="password"
              placeholder={draft.ai.provider === 'ollama' ? tr("для Ollama не нужен") : tr("ключ")}
              value={draft.ai.apiKey}
              onInput={(e) => patchAi({ apiKey: e.currentTarget.value })}
            />
          </label>
          <label class="settings__field">
            <span>{tr("Температура (0–2)")}</span>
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
              {tr("Проверить ИИ")} </button>
            {aiCheck && <span class="settings__check">{aiCheck}</span>}
          </div>
          <p class="search__hint">
            {secureSecrets
              ? tr("Ключ хранится в защищённом хранилище ОС (safeStorage) и не записывается в localStorage. ")
              : tr("В веб-версии ключ действует только до перезагрузки страницы (в памяти) и не записывается в localStorage. ")}
            {tr("Ключ отправляется напрямую на указанный адрес. Для локальной Ollama ключ не нужен.")}{' '}
            {isAiConfigured(draft.ai) ? '' : tr("Сейчас ИИ не настроен — действия в редакторе будут недоступны.")}
          </p>
        </div>
        )}

        {tab === 'plugins' && (
        <>
        <div class="settings__group">
          <div class="settings__label">{tr("Плагины")}</div>
          {(!plugins || plugins.length === 0) && (
            <p class="search__hint">{tr("Плагины не зарегистрированы.")}</p>
          )}
          {plugins?.map((p) => (
            <label class="plugin-item" key={p.manifest.id}>
              <input
                type="checkbox"
                checked={p.enabled}
                onChange={(e) => onTogglePlugin?.(p.manifest.id, e.currentTarget.checked)}
              />
              <span class="plugin-item__name">{p.manifest.name}</span>
              <span class="plugin-item__ver">v{p.manifest.version}</span>
              {p.manifest.description && (
                <span class="plugin-item__desc">{p.manifest.description}</span>
              )}
            </label>
          ))}
          <p class="search__hint">
            {tr("Открытый API плагинов доступен в консоли как")} <code>window.itsnotesPlugins</code>:{' '}
            <code>register</code>, <code>commands</code>, <code>slashItems</code>, <code>themes</code>,{' '}
            <code>blockTypes</code>.
          </p>
        </div>
        {plugins2 && (
          <PluginsManager
            plugins={plugins2}
            duplicates={plugins2Duplicates}
            onToggle={onTogglePlugin2}
            onReload={onReloadPlugins2}
            onRemove={onRemovePlugin2}
            busy={plugins2Busy}
          />
        )}
        </>
        )}

        {tab === 'privacy' && (
        <div class="settings__group">
          <div class="settings__label">{tr("Приватность и блокировка")}</div>
          {privacyPanel ? (
            privacyPanel
          ) : (
            <p class="search__hint">{tr("Настройки приватности недоступны.")}</p>
          )}
        </div>
        )}

        {tab === 'updates' && (
        <div class="settings__group">
          <div class="settings__label">{tr("Обновления")}</div>
          <p class="search__hint">
            {tr("Текущая версия:")} <strong>{appVersion}</strong>{tr(". Проверка только сообщает о новой версии и даёт ссылку на релиз — автоматическая установка не выполняется.")} </p>
          <label class="settings__field">
            <span>{tr("Канал обновлений")}</span>
            <select
              value={draft.general.updateChannel}
              onChange={(e) => patchGeneral({ updateChannel: e.currentTarget.value as UpdateChannel })}
            >
              {UPDATE_CHANNELS.map((ch) => (
                <option key={ch} value={ch}>
                  {ch === 'stable' ? tr("Стабильный") : ch === 'beta' ? tr("Бета") : tr("Ночной")}
                </option>
              ))}
            </select>
          </label>
          <label class="settings__radio">
            <input
              type="checkbox"
              checked={draft.general.autoCheckUpdates}
              onChange={(e) => patchGeneral({ autoCheckUpdates: e.currentTarget.checked })}
            />
            {tr("Проверять обновления при запуске (раз в сутки)")} </label>
          <div class="settings__row">
            <button
              type="button"
              class="sketch__btn"
              disabled={updateChecking || !updatesAvailable}
              onClick={() => void runUpdateCheck()}
            >
              {updateChecking ? tr("Проверяю…") : tr("Проверить обновления")}
            </button>
            {updateState && <span class="settings__check">{updateStatusLabel(updateState)}</span>}
          </div>
          {!updatesAvailable && (
            <p class="search__hint">
              {tr("Проверка обновлений доступна в настольной версии (Electron). В браузере она отключена.")} </p>
          )}
          {updateState && updateState.status === 'available' && updateState.latest && (
            <div class="settings__group">
              <div class="settings__label">{tr("Доступна версия")} {updateState.latest.version}</div>
              {updateState.latest.title && <p class="search__hint">{updateState.latest.title}</p>}
              {updateState.latest.notes && (
                <p class="search__hint" style={{ whiteSpace: 'pre-wrap' }}>
                  {updateState.latest.notes}
                </p>
              )}
              <div class="settings__row">
                <a
                  class="sketch__btn"
                  href={updateState.latest.htmlUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {tr("Открыть релиз на GitHub")} </a>
                <button
                  type="button"
                  class="sketch__btn"
                  onClick={() => {
                    const skipped = updateState.latest?.version ?? '';
                    patchGeneral({ skippedVersion: skipped });
                    setUpdateState({
                      ...updateState,
                      status: 'skipped',
                      message: tr("Версия {0} пропущена.", skipped),
                    });
                  }}
                >
                  {tr("Пропустить версию")} </button>
              </div>
            </div>
          )}
          {updateState && updateState.status !== 'available' && updateState.latest && (
            <p class="search__hint">
              {tr("Последний релиз:")} {updateState.latest.version} ·{' '}
              <a href={updateState.latest.htmlUrl} target="_blank" rel="noopener noreferrer">
                {tr("на GitHub")} </a>
            </p>
          )}
          {draft.general.lastUpdateCheckAt > 0 && (
            <p class="search__hint">
              {tr("Последняя проверка:")} {new Date(draft.general.lastUpdateCheckAt).toLocaleString('ru-RU')}
            </p>
          )}
        </div>
        )}

        {tab === 'about' && (
        <>
          <div class="settings__group">
            <div class="settings__label">{tr("О программе")}</div>
            <p class="search__hint">
              <strong>{aboutInfo(appVersion).name}</strong> {tr("— версия")} {aboutInfo(appVersion).version}
            </p>
            <p class="search__hint">
              {tr("Среда:")} {typeof navigator !== 'undefined' ? navigator.userAgent : tr("неизвестно")}
            </p>
            {desktopApi()?.openUserData && (
              <div class="settings__row">
                <button
                  type="button"
                  class="sketch__btn"
                  onClick={() => void desktopApi()?.openUserData?.()}
                >
                  {tr("Открыть папку данных")} </button>
              </div>
            )}
          </div>
          <div class="settings__group">
            <div class="settings__label">{tr("Диагностика")}</div>
            <div class="settings__row">
              <button
                type="button"
                class="sketch__btn"
                disabled={diagChecking}
                onClick={() => void runDiagnosticsCheck()}
              >
                {diagChecking ? tr("Проверяю…") : tr("Проверить окружение")}
              </button>
              {diagnostics && (
                <button
                  type="button"
                  class="sketch__btn"
                  onClick={() => {
                    try {
                      void navigator.clipboard?.writeText(formatDiagnostics(diagnostics)).catch(() => {});
                    } catch {
                      /* буфер обмена может быть недоступен */
                    }
                  }}
                >
                  {tr("Скопировать сведения")} </button>
              )}
            </div>
            {!diagnostics && (
              <p class="search__hint">
                {tr("Проверяет localStorage, хранение секретов, синхронизацию, ИИ и папку-vault. Значения секретов в отчёт не попадают.")} </p>
            )}
            {diagnostics?.map((d) => (
              <p class="search__hint" key={d.id} data-status={d.status}>
                <strong>
                  {d.status === 'ok' ? '[OK]' : d.status === 'warn' ? tr("[ВНИМАНИЕ]") : tr("[ОШИБКА]")}
                </strong>{' '}
                {d.label}: {d.detail}
              </p>
            ))}
          </div>
          <div class="settings__group">
            <div class="settings__label">{tr("Лицензия ·")} {aboutInfo(appVersion).license}</div>
            <p class="search__hint" style={{ whiteSpace: 'pre-wrap' }}>
              {aboutInfo(appVersion).licenseText}
            </p>
          </div>
          <div class="settings__group">
            <div class="settings__label">{tr("Сторонние компоненты")}</div>
            {aboutInfo(appVersion).components.map((c) => (
              <p class="search__hint" key={c.name}>
                <strong>{c.name}</strong> — {c.license} ({c.purpose})
              </p>
            ))}
          </div>
          <div class="settings__group">
            <div class="settings__label">{tr("Политика конфиденциальности")}</div>
            {aboutInfo(appVersion).privacy.map((line, i) => (
              <p class="search__hint" key={i}>
                {line}
              </p>
            ))}
          </div>
        </>
        )}
          </div>

          <div class="settings-modal__foot settings__row">
            <button
              type="button"
              class="btn btn--primary"
              onClick={() => {
                onSave(draft);
                onClose();
              }}
            >
              {tr("Сохранить")} </button>
            <button type="button" class="btn" onClick={onClose}>
              {tr("Отмена")} </button>
          </div>
        </div>
      </div>
    </div>
  );
}
