import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Page } from '../core/types';
import { buildPublishSite } from '../core/publish';
import { downloadText, downloadVaultZip } from '../core/export';
import { useModal } from './Modal';

export interface PublishDialogProps {
  open: boolean;
  pages: Page[];
  onClose: () => void;
}

/** Диалог публикации: собирает автономный статический сайт и отдаёт архив/манифест. */
export function PublishDialog({ open, pages, onClose }: PublishDialogProps): JSX.Element | null {
  const [title, setTitle] = useState(tr("Мои заметки"));
  const [tags, setTags] = useState('');
  const [includePrivate, setIncludePrivate] = useState(false);
  const [includeToc, setIncludeToc] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
  }, [open]);

  const { panelRef, dialogProps } = useModal<HTMLDivElement>({
    open,
    onClose,
    label: tr("Публикация сайта"),
  });

  const result = useMemo(() => {
    if (!open) return null;
    try {
      return buildPublishSite(pages, {
        title: title.trim() || undefined,
        tags: tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        includePrivate,
        includeToc,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    }
  }, [open, pages, title, tags, includePrivate, includeToc]);

  if (!open) return null;

  const downloadZip = () => {
    if (!result) return;
    const files: Record<string, string> = {};
    for (const f of result.files) files[f.path] = f.content;
    downloadVaultZip(files, 'itsnotes-site.zip');
  };

  const downloadManifest = () => {
    if (!result) return;
    downloadText(JSON.stringify(result.manifest, null, 2), 'manifest.json', 'application/json;charset=utf-8');
  };

  return (
    <div class="search-backdrop" onMouseDown={onClose}>
      <div
        ref={panelRef}
        class="search dialog"
        tabIndex={-1}
        {...dialogProps}
        style={{ width: 'min(760px, 96vw)' }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div class="history__head">
          <strong>{tr("Публикация сайта")}</strong>
          <button type="button" class="editor__link" aria-label={tr("Закрыть")} onClick={onClose}>
            ×
          </button>
        </div>
        <label class="settings__field">
          <span>{tr("Название сайта")}</span>
          <input type="text" value={title} onInput={(e) => setTitle(e.currentTarget.value)} />
        </label>
        <label class="settings__field">
          <span>{tr("Только теги (через запятую, необязательно)")}</span>
          <input
            type="text"
            placeholder={tr("работа, проект")}
            value={tags}
            onInput={(e) => setTags(e.currentTarget.value)}
          />
        </label>
        <div class="settings__row">
          <label class="settings__radio">
            <input
              type="checkbox"
              checked={includePrivate}
              onChange={(e) => setIncludePrivate(e.currentTarget.checked)}
            />
            {tr("Включать приватные и черновики")} </label>
          <label class="settings__radio">
            <input
              type="checkbox"
              checked={includeToc}
              onChange={(e) => setIncludeToc(e.currentTarget.checked)}
            />
            {tr("Оглавление страниц")} </label>
        </div>
        {error && <p class="search__hint" style={{ color: 'var(--ws-danger, #c33)' }}>{error}</p>}
        {result && (
          <>
            <p class="search__hint">
              {tr("Страниц:")} <strong>{result.manifest.pageCount}</strong>{tr(", файлов:")} <strong>{result.files.length}</strong>
              {result.warnings.length > 0 ? tr(", предупреждений: {0}", result.warnings.length) : ''}
            </p>
            <ul class="search__hint" style={{ maxHeight: '140px', overflow: 'auto', paddingLeft: '18px' }}>
              {result.files.map((f) => (
                <li key={f.path}>
                  <code>{f.path}</code>
                </li>
              ))}
            </ul>
            {result.warnings.length > 0 && (
              <p class="search__hint">{tr("Предупреждения:")} {result.warnings.slice(0, 3).join('; ')}</p>
            )}
          </>
        )}
        <div class="settings__row">
          <button type="button" class="btn" onClick={onClose}>
            {tr("Закрыть")} </button>
          <button type="button" class="btn" disabled={!result} onClick={downloadManifest}>
            manifest.json
          </button>
          <button type="button" class="btn btn--primary" disabled={!result} onClick={downloadZip}>
            {tr("Скачать сайт (ZIP)")} </button>
        </div>
      </div>
    </div>
  );
}
