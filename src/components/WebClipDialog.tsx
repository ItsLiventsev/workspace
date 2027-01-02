import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Page } from '../core/types';
import { clipHtmlToPage } from '../core/webClipper';
import { useModal } from './Modal';

export interface WebClipDialogProps {
  open: boolean;
  onClose: () => void;
  onImport: (page: Page) => void | Promise<void>;
}

/** Диалог веб-клипера: вставьте HTML статьи (или возьмите из буфера) и сохраните как страницу. */
export function WebClipDialog({ open, onClose, onImport }: WebClipDialogProps): JSX.Element | null {
  const [url, setUrl] = useState('');
  const [html, setHtml] = useState('');
  const [error, setError] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setUrl('');
    setHtml('');
    setError('');
    setWarnings([]);
    setBusy(false);
  }, [open]);

  const { panelRef, dialogProps } = useModal<HTMLDivElement>({
    open,
    onClose,
    label: tr("Веб-клипер"),
  });

  if (!open) return null;

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard?.readText?.();
      if (!text) {
        setError(tr("В буфере обмена нет текста"));
        return;
      }
      setHtml(text);
      setError('');
    } catch {
      setError(tr("Не удалось прочитать буфер обмена — вставьте HTML вручную"));
    }
  };

  const runImport = async () => {
    if (!html.trim()) {
      setError(tr("Вставьте HTML-код статьи"));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = clipHtmlToPage(html, {
        url: url.trim() || 'https://example.invalid/',
        now: new Date().toISOString(),
      });
      setWarnings(res.warnings);
      await onImport(res.page);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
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
          <strong>{tr("Веб-клипер")}</strong>
          <button type="button" class="editor__link" aria-label={tr("Закрыть")} onClick={onClose}>
            ×
          </button>
        </div>
        <p class="search__hint">
          {tr("Вставьте HTML статьи — клипер извлечёт заголовок, метаданные и основные блоки без сети.")} </p>
        <label class="settings__field">
          <span>{tr("URL статьи")}</span>
          <input
            type="url"
            placeholder="https://example.org/article"
            value={url}
            onInput={(e) => setUrl(e.currentTarget.value)}
          />
        </label>
        <label class="settings__field">
          <span>{tr("HTML статьи")}</span>
          <textarea
            value={html}
            rows={12}
            placeholder="<article>…</article>"
            style={{ fontFamily: 'var(--hn-mono, monospace)', minHeight: '180px' }}
            onInput={(e) => setHtml(e.currentTarget.value)}
          />
        </label>
        {error && <p class="search__hint" style={{ color: 'var(--ws-danger, #c33)' }}>{error}</p>}
        {warnings.length > 0 && (
          <p class="search__hint">{tr("Предупреждения:")} {warnings.slice(0, 3).join('; ')}</p>
        )}
        <div class="settings__row">
          <button type="button" class="btn" onClick={() => void pasteFromClipboard()}>
            {tr("Из буфера")} </button>
          <button type="button" class="btn" onClick={onClose}>
            {tr("Отмена")} </button>
          <button type="button" class="btn btn--primary" disabled={busy} onClick={() => void runImport()}>
            {busy ? tr("Импортирую…") : tr("Импортировать страницу")}
          </button>
        </div>
      </div>
    </div>
  );
}
