import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import type { Page } from '../core/types';
import { pagesToGitFiles } from '../core/gitBackend';
import { downloadText, downloadVaultZip } from '../core/export';
import { useModal } from './Modal';

export interface GitExportDialogProps {
  open: boolean;
  pages: Page[];
  onClose: () => void;
}

/** Диалог Git-экспорта: Markdown с frontmatter и manifest для синхронизации с репозиторием. */
export function GitExportDialog({ open, pages, onClose }: GitExportDialogProps): JSX.Element | null {
  const [folder, setFolder] = useState('pages');
  const { panelRef, dialogProps } = useModal<HTMLDivElement>({
    open,
    onClose,
    label: tr("Git-экспорт"),
  });

  const result = useMemo(() => {
    if (!open) return null;
    try {
      return pagesToGitFiles(pages, { folder: folder.trim() || undefined });
    } catch {
      return null;
    }
  }, [open, pages, folder]);

  if (!open) return null;

  const downloadZip = () => {
    if (!result) return;
    const files: Record<string, string> = {};
    for (const f of result.files) files[f.path] = f.content;
    downloadVaultZip(files, 'itsnotes-git.zip');
  };

  const downloadManifest = () => {
    if (!result) return;
    downloadText(
      JSON.stringify(result.manifest, null, 2),
      'git-manifest.json',
      'application/json;charset=utf-8',
    );
  };

  return (
    <div class="search-backdrop" onMouseDown={onClose}>
      <div
        ref={panelRef}
        class="search dialog"
        tabIndex={-1}
        {...dialogProps}
        style={{ width: 'min(720px, 96vw)' }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div class="history__head">
          <strong>{tr("Git-экспорт")}</strong>
          <button type="button" class="editor__link" aria-label={tr("Закрыть")} onClick={onClose}>
            ×
          </button>
        </div>
        <p class="search__hint">
          {tr("Страницы выгружаются в Markdown с YAML-frontmatter и стабильными хэшами — архив можно положить в Git-репозиторий и использовать для синхронизации.")} </p>
        <label class="settings__field">
          <span>{tr("Папка в репозитории")}</span>
          <input
            type="text"
            placeholder="pages"
            value={folder}
            onInput={(e) => setFolder(e.currentTarget.value)}
          />
        </label>
        {result && (
          <>
            <p class="search__hint">
              {tr("Файлов:")} <strong>{result.files.length}</strong>
            </p>
            <ul class="search__hint" style={{ maxHeight: '160px', overflow: 'auto', paddingLeft: '18px' }}>
              {result.files.slice(0, 30).map((f) => (
                <li key={f.path}>
                  <code>{f.path}</code> · {f.size} {tr("Б")} </li>
              ))}
              {result.files.length > 30 && <li>{tr("… и ещё")} {result.files.length - 30}</li>}
            </ul>
          </>
        )}
        <div class="settings__row">
          <button type="button" class="btn" onClick={onClose}>
            {tr("Закрыть")} </button>
          <button type="button" class="btn" disabled={!result} onClick={downloadManifest}>
            manifest.json
          </button>
          <button type="button" class="btn btn--primary" disabled={!result} onClick={downloadZip}>
            {tr("Скачать Git-архив (ZIP)")} </button>
        </div>
      </div>
    </div>
  );
}
