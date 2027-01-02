import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import {
  PLUGIN_PERMISSION_LABELS,
  type Plugin2Info,
  type Plugin2Status,
  type PluginDuplicateReport,
} from '../core/pluginLoader';

export interface PluginsManagerProps {
  /** Плагины 2.0 из vault (loader.list()). */
  plugins: Plugin2Info[];
  /** Конфликты идентификаторов (loader.duplicates()). */
  duplicates?: PluginDuplicateReport;
  /** Включить/выключить плагин по id. */
  onToggle?: (id: string, enabled: boolean) => void;
  /** Перечитать плагины из vault. */
  onReload?: () => void;
  /** Удалить папку плагина из vault (id, папка относительно корня плагинов). */
  onRemove?: (id: string, dir: string) => void;
  /** Идёт перечитывание списка. */
  busy?: boolean;
}

const STATUS_LABELS: Record<Plugin2Status, string> = {
  loaded: tr("Активен"),
  disabled: tr("Выключен"),
  error: tr("Ошибка загрузки"),
};

function contributionsText(c: Plugin2Info['contributions']): string {
  const parts: string[] = [];
  if (c.commands > 0) parts.push(tr("команды: {0}", c.commands));
  if (c.slashItems > 0) parts.push(tr("/-меню: {0}", c.slashItems));
  if (c.themes > 0) parts.push(tr("темы: {0}", c.themes));
  if (c.blockTypes > 0) parts.push(tr("блоки: {0}", c.blockTypes));
  return parts.join(' · ');
}

function conflictText(d: PluginDuplicateReport): string {
  const parts: string[] = [];
  if (d.plugins.length) parts.push(tr("плагины: {0}", d.plugins.join(', ')));
  if (d.slashItems.length) parts.push(tr("/-меню: {0}", d.slashItems.join(', ')));
  if (d.commands.length) parts.push(tr("команды: {0}", d.commands.join(', ')));
  if (d.themes.length) parts.push(tr("темы: {0}", d.themes.join(', ')));
  if (d.blockTypes.length) parts.push(tr("типы блоков: {0}", d.blockTypes.join(', ')));
  return parts.join('; ');
}

/**
 * Менеджер плагинов 2.0: список загруженных из vault плагинов, их статус,
 * права из манифеста, переключатель включения, ошибки загрузки и действия
 * «Обновить» / «Удалить». Все данные и действия приходят через пропсы.
 */
export function PluginsManager({
  plugins,
  duplicates,
  onToggle,
  onReload,
  onRemove,
  busy,
}: PluginsManagerProps): JSX.Element {
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const conflicts = duplicates ? conflictText(duplicates) : '';

  return (
    <div class="settings__group">
      <div class="settings__row">
        <div class="settings__label">{tr("Плагины 2.0")}</div>
        {onReload && (
          <button
            type="button"
            class="sketch__btn"
            disabled={!!busy}
            title={tr("Перечитать плагины из папки plugins/ хранилища")}
            onClick={() => onReload()}
          >
            {busy ? tr("Обновляю…") : tr("Обновить")}
          </button>
        )}
      </div>
      <p class="search__hint">
        {tr("Плагины 2.0 лежат в папке")} <code>plugins/</code> {tr("хранилища: манифест")}{' '}
        <code>manifest.json</code> {tr("и код")} <code>main.js</code>{tr(". Права из манифеста ограничивают команды, пункты /-меню, темы и типы блоков плагина.")} </p>
      {conflicts && (
        <p class="search__hint" role="status" style={{ color: 'var(--ws-danger)' }}>
          {tr("Конфликты идентификаторов —")} {conflicts}.
        </p>
      )}
      {plugins.length === 0 && <p class="search__hint">{tr("Плагины 2.0 не найдены.")}</p>}
      {plugins.map((p) => {
        const key = p.dir || p.id;
        const name = p.manifest?.name ?? p.id;
        const counts = contributionsText(p.contributions);
        const confirming = confirmKey === key;
        return (
          <div class="plugin-item" key={key}>
            <input
              type="checkbox"
              checked={p.enabled}
              disabled={!onToggle || !p.loadable}
              aria-label={tr("Включить плагин {0}", name)}
              onChange={(e) => onToggle?.(p.id, e.currentTarget.checked)}
            />
            <span class="plugin-item__name">{name}</span>
            {p.manifest && <span class="plugin-item__ver">v{p.manifest.version}</span>}
            <span class="settings__check">{STATUS_LABELS[p.status]}</span>
            {onRemove && (
              <span class="settings__row">
                {confirming ? (
                  <>
                    <span class="settings__check">{tr("Удалить из хранилища?")}</span>
                    <button
                      type="button"
                      class="sketch__btn"
                      onClick={() => {
                        setConfirmKey(null);
                        onRemove(p.id, p.dir);
                      }}
                    >
                      {tr("Удалить")} </button>
                    <button type="button" class="sketch__btn" onClick={() => setConfirmKey(null)}>
                      {tr("Отмена")} </button>
                  </>
                ) : (
                  <button
                    type="button"
                    class="sketch__btn"
                    title={tr("Удалить папку плагина из хранилища")}
                    onClick={() => setConfirmKey(key)}
                  >
                    {tr("Удалить")} </button>
                )}
              </span>
            )}
            {p.error && (
              <div class="plugin-item__desc" role="alert" style={{ color: 'var(--ws-danger)' }}>
                {p.error}
              </div>
            )}
            {p.manifest?.description && (
              <div class="plugin-item__desc">{p.manifest.description}</div>
            )}
            {p.manifest && (
              <div class="plugin-item__desc">
                <span class="search__tags">
                  {p.permissions.length === 0 && (
                    <span class="search__tag">{tr("Без дополнительных прав")}</span>
                  )}
                  {p.permissions.map((perm) => (
                    <span class="search__tag" key={perm}>
                      {PLUGIN_PERMISSION_LABELS[perm] ?? perm}
                    </span>
                  ))}
                </span>
              </div>
            )}
            {p.loaded && counts && (
              <div class="plugin-item__desc">{tr("Вклады:")} {counts}</div>
            )}
          </div>
        );
      })}
      <p class="search__hint">
        {tr("Плагины 2.0 — изолированные: каждая папка получает свой host с правами из манифеста. Включение и выключение не удаляет файлы плагина.")} </p>
    </div>
  );
}
