import type { JSX } from 'preact';
import { tr } from '../../core/i18n';
import type { Page } from '../../core/types';
import { keyOf } from '../../core/pages';
import { WYSIWYG_STORAGE_KEY } from '../../core/wysiwyg';
import { downloadPageMd, printPage } from '../../core/export';
import { Icon } from '../Icon';
import { PageIconView } from '../PageIcon';
import { PageIconPicker } from '../PageIconPicker';
import { writeBoolPref } from './codeKeyEdit';

export interface EditorHeaderProps {
  page: Page;
  preview: boolean;
  wysiwyg: boolean;
  onBack: () => void;
  onChange: (next: Page) => void;
  setPreview: (updater: boolean | ((v: boolean) => boolean)) => void;
  setWysiwyg: (updater: boolean | ((v: boolean) => boolean)) => void;
  onExportZip: () => void;
  openSnippets: () => void;
  onHistory: () => void;
  onToggleDock?: () => void;
  dockOpen?: boolean;
  openCount: number;
  breadcrumbs?: Page[];
  onOpenPage?: (p: Page) => void;
  iconBtnRef: { current: HTMLButtonElement | null };
  openIconPicker: () => void;
  iconPicker: { x: number; y: number } | null;
  setIconPicker: (v: { x: number; y: number } | null) => void;
}

/** Шапка редактора: панель действий, хлебные крошки, строка заголовка и пикер иконки. */
export function EditorHeader({
  page,
  preview,
  wysiwyg,
  onBack,
  onChange,
  setPreview,
  setWysiwyg,
  onExportZip,
  openSnippets,
  onHistory,
  onToggleDock,
  dockOpen,
  openCount,
  breadcrumbs,
  onOpenPage,
  iconBtnRef,
  openIconPicker,
  iconPicker,
  setIconPicker,
}: EditorHeaderProps): JSX.Element {
  return (
    <>
      <div class="editor__bar">
        <button
          type="button"
          class="editor__icon"
          onClick={onBack}
          title={tr("К старту")}
          aria-label={tr("К старту")}
        >
          <Icon name="arrow-left" />
        </button>
        <button
          type="button"
          class={page.pinned ? 'editor__icon is-active' : 'editor__icon'}
          title={page.pinned ? tr("Убрать из избранного") : tr("В избранное")}
          aria-label={page.pinned ? tr("Убрать из избранного") : tr("В избранное")}
          aria-pressed={!!page.pinned}
          onClick={() => onChange({ ...page, pinned: !page.pinned })}
        >
          <Icon name="star" />
        </button>
        <span class="editor__spacer" />
        <button
          type="button"
          class={preview ? 'editor__icon is-active' : 'editor__icon'}
          title={preview ? tr("Редактировать") : tr("Просмотр (рендер markdown)")}
          aria-label={preview ? tr("Редактировать") : tr("Просмотр")}
          aria-pressed={preview}
          onClick={() => setPreview((v) => !v)}
        >
          <Icon name={preview ? 'pencil' : 'eye'} />
        </button>
        <button
          type="button"
          class={wysiwyg ? 'editor__icon editor__icon--wysiwyg is-active' : 'editor__icon editor__icon--wysiwyg'}
          title={
            wysiwyg
              ? tr("WYSIWYG: выключить форматированный вид")
              : tr("WYSIWYG: показывать форматирование без markdown-разметки")
          }
          aria-label={tr("WYSIWYG (форматированный вид)")}
          aria-pressed={wysiwyg}
          onClick={() => {
            setWysiwyg((v) => {
              const next = !v;
              writeBoolPref(WYSIWYG_STORAGE_KEY, next);
              return next;
            });
          }}
        >
          <span class="editor__wysiwyg-label" aria-hidden="true">
            Aa
          </span>
        </button>
        <button
          type="button"
          class="editor__icon"
          title={tr("Скачать страницу в Markdown")}
          aria-label={tr("Скачать страницу в Markdown")}
          onClick={() => downloadPageMd(page)}
        >
          <Icon name="download" />
        </button>
        <button
          type="button"
          class="editor__icon"
          title={tr("Печать / PDF")}
          aria-label={tr("Печать или PDF")}
          onClick={() => printPage(page)}
        >
          <Icon name="printer" />
        </button>
        <button
          type="button"
          class="editor__icon"
          title={tr("Скачать весь vault в ZIP")}
          aria-label={tr("Скачать весь vault в ZIP")}
          onClick={onExportZip}
        >
          <Icon name="archive" />
        </button>
        <button
          type="button"
          class="editor__icon"
          title={tr("Сниппеты: создать/редактировать библиотеку")}
          aria-label={tr("Сниппеты")}
          onClick={() => openSnippets()}
        >
          <Icon name="list" />
        </button>
        <button
          type="button"
          class="editor__icon"
          title={tr("История версий")}
          aria-label={tr("История версий")}
          onClick={onHistory}
        >
          <Icon name="history" />
        </button>
        {onToggleDock && (
          <button
            type="button"
            class={dockOpen ? 'editor__icon is-active' : 'editor__icon'}
            title={tr("Правая панель: комментарии, оглавление, связи, ИИ (Ctrl+Shift+D)")}
            aria-label={tr("Правая панель")}
            aria-pressed={!!dockOpen}
            onClick={onToggleDock}
          >
            <Icon name="panel-right" />
            {openCount > 0 && <span class="editor__badge">{openCount}</span>}
          </button>
        )}
      </div>

      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav class="crumbs" aria-label={tr("Путь страницы")}>
          {breadcrumbs.flatMap((p) => [
            <button
              type="button"
              key={`c-${keyOf(p)}`}
              class="crumbs__item"
              onClick={() => onOpenPage?.(p)}
            >
              {p.icon ? <PageIconView icon={p.icon} color={p.iconColor} size={14} /> : null}
              {p.title || tr("Без названия")}
            </button>,
            <span key={`s-${keyOf(p)}`} class="crumbs__sep" aria-hidden="true">
              →
            </span>,
          ])}
          <span class="crumbs__current">{page.title || tr("Без названия")}</span>
        </nav>
      )}

      <div class="title-row">
        <button
          type="button"
          ref={iconBtnRef}
          class={page.icon ? 'title-icon is-set' : 'title-icon'}
          title={tr("Иконка и цвет страницы")}
          aria-label={tr("Иконка страницы")}
          onClick={openIconPicker}
        >
          {page.icon ? (
            <PageIconView icon={page.icon} color={page.iconColor} size={22} />
          ) : (
            <Icon name="plus" size={16} />
          )}
        </button>
        <input
          class="editor__title"
          value={page.title}
          placeholder={tr("Без названия")}
          onInput={(e) => onChange({ ...page, title: e.currentTarget.value })}
        />
      </div>

      {iconPicker && (
        <PageIconPicker
          x={iconPicker.x}
          y={iconPicker.y}
          icon={page.icon}
          color={page.iconColor}
          onClose={() => setIconPicker(null)}
          onPick={(icon, color) => {
            const patch: Partial<Page> = { icon };
            if (color !== undefined) patch.iconColor = color;
            onChange({ ...page, ...patch });
          }}
        />
      )}
    </>
  );
}
