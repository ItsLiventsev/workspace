import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { isAiConfigured, runChat, type AiSettings } from '../core/ai';
import {
  generatePluginDraft,
  generatePluginDraftWithAi,
  validateGeneratedPlugin,
  type PluginDraft,
} from '../core/pluginGenerator';
import { downloadText, downloadVaultZip } from '../core/export';
import { useModal } from './Modal';

export interface PluginGeneratorDialogProps {
  open: boolean;
  ai?: AiSettings;
  onClose: () => void;
}

type GeneratorTab = 'preview' | 'manifest.json' | 'main.js' | 'main.test.js';

const TABS: GeneratorTab[] = ['preview', 'manifest.json', 'main.js', 'main.test.js'];

const GEN_CSS = `
.plugin-gen__input {
  width: 100%;
  box-sizing: border-box;
  resize: vertical;
  min-height: 72px;
  padding: 6px 8px;
  font: inherit;
  font-size: 13px;
  line-height: 1.45;
  border: 1px solid var(--hn-line);
  border-radius: var(--hn-r-sm);
  background: var(--hn-bg);
  color: var(--hn-ink);
  outline: none;
}
.plugin-gen__input:focus { border-color: var(--hn-control-line, var(--ws-accent)); }
.plugin-gen__ai { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; }
.plugin-gen__ok { color: var(--hn-ok, #2e7d32); font-size: 12.5px; margin: 4px 0; }
.plugin-gen__warnings { margin: 4px 0; padding-left: 18px; }
.plugin-gen__tabs { display: flex; flex-wrap: wrap; gap: 4px; margin: 8px 0; }
.plugin-gen__tab { font-size: 12px; padding: 3px 9px; }
.plugin-gen__preview {
  width: 100%;
  height: 260px;
  border: 1px solid var(--hn-line);
  border-radius: var(--hn-r-sm);
  background: #fff;
}
.plugin-gen__code {
  max-height: 240px;
  overflow: auto;
  margin: 0;
  padding: 8px;
  border: 1px solid var(--hn-line);
  border-radius: var(--hn-r-sm);
  background: var(--hn-bg);
  color: var(--hn-ink);
  font-size: 12px;
  line-height: 1.45;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
`;

/** Доступен ли запуск new Function в текущей среде (в собранном HTML его блокирует CSP). */
function runtimeEvalAvailable(): boolean {
  if (typeof document === 'undefined') return true;
  const metas = Array.from(
    document.querySelectorAll<HTMLMetaElement>('meta[http-equiv="Content-Security-Policy"]'),
  );
  if (metas.length === 0) return true;
  const csp = metas.map((m) => m.content || '').join(';');
  const scriptSrc = csp
    .split(';')
    .map((s) => s.trim())
    .find((s) => /^script-src\b/i.test(s));
  if (!scriptSrc) return true;
  return /'unsafe-eval'/.test(scriptSrc);
}

/**
 * Диалог AI Plugin Generator: «опиши блок» → детерминированный (или через ИИ)
 * черновик плагина с manifest.json, main.js, тестом, валидацией и превью.
 */
export function PluginGeneratorDialog({
  open,
  ai,
  onClose,
}: PluginGeneratorDialogProps): JSX.Element | null {
  const [description, setDescription] = useState('');
  const [useAi, setUseAi] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<PluginDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<GeneratorTab>('preview');
  const [runtimeCheck] = useState(runtimeEvalAvailable);

  const { panelRef, dialogProps } = useModal<HTMLDivElement>({
    open,
    onClose,
    label: tr("Генератор плагинов"),
  });

  if (!open) return null;

  const aiReady = !!ai && isAiConfigured(ai);
  const validation = draft ? validateGeneratedPlugin(draft, { runtime: runtimeCheck }) : null;

  const generate = async () => {
    const text = description.trim();
    if (!text) {
      setError(tr("Опишите блок, для которого нужен плагин."));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      let next: PluginDraft;
      if (useAi && aiReady && ai) {
        next = await generatePluginDraftWithAi(
          text,
          async (messages) => {
            const res = await runChat(ai, messages);
            return res.ok ? res.content : '';
          },
          { runtimeCheck },
        );
      } else {
        next = generatePluginDraft(text);
      }
      setDraft(next);
      setTab('preview');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const downloadZip = () => {
    if (!draft) return;
    downloadVaultZip({ ...draft.files }, `${draft.id}.zip`);
  };

  const downloadFile = (name: 'manifest.json' | 'main.js' | 'main.test.js') => {
    if (!draft) return;
    const mime =
      name === 'manifest.json' ? 'application/json;charset=utf-8' : 'text/javascript;charset=utf-8';
    downloadText(draft.files[name], `${draft.id}-${name}`, mime);
  };

  return (
    <div class="search-backdrop" onMouseDown={onClose}>
      <style>{GEN_CSS}</style>
      <div
        ref={panelRef}
        class="search dialog plugin-gen"
        tabIndex={-1}
        {...dialogProps}
        style={{ width: 'min(760px, 96vw)' }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div class="history__head">
          <strong>{tr("Генератор плагинов")}</strong>
          <button type="button" class="editor__link" aria-label={tr("Закрыть")} onClick={onClose}>
            ×
          </button>
        </div>
        <p class="search__hint">
          {tr("Опишите блок — генератор соберёт manifest.json, main.js, тест и превью плагина. Без ИИ используется детерминированный шаблон.")}
        </p>
        <label class="settings__field">
          <span>{tr("Описание блока")}</span>
          <textarea
            class="plugin-gen__input"
            rows={3}
            placeholder={tr("Например: «счётчик слов» или «таймер помодоро»")}
            aria-label={tr("Описание блока")}
            value={description}
            onInput={(e) => setDescription(e.currentTarget.value)}
          />
        </label>
        <div class="settings__row">
          <label class="plugin-gen__ai">
            <input
              type="checkbox"
              checked={useAi && aiReady}
              disabled={!aiReady}
              onChange={(e) => setUseAi(e.currentTarget.checked)}
            />
            <span>{tr("Сгенерировать с ИИ")}</span>
          </label>
          {!aiReady && (
            <span class="search__hint">{tr("ИИ не настроен — будет использован детерминированный генератор.")}</span>
          )}
        </div>
        <div class="settings__row">
          <button
            type="button"
            class="btn btn--primary"
            disabled={busy || !description.trim()}
            onClick={() => void generate()}
          >
            {busy ? tr("Генерирую…") : tr("Сгенерировать")}
          </button>
          <button type="button" class="btn" onClick={onClose}>
            {tr("Закрыть")}
          </button>
        </div>

        {error && (
          <div class="ai-error" role="alert">
            {error}
          </div>
        )}

        {draft && validation && (
          <div class="plugin-gen__result">
            <p class="search__hint">
              <strong>{draft.name}</strong> · <code>{draft.id}</code> · {tr("Шаблон: {0}", draft.template)}
            </p>
            <p class={validation.ok ? 'plugin-gen__ok' : 'ai-error'} role="status">
              {validation.ok ? tr("Плагин валиден") : tr("Ошибки: {0}", validation.errors.join('; '))}
            </p>
            {draft.warnings.length > 0 && (
              <ul class="search__hint plugin-gen__warnings">
                {draft.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}
            <div class="plugin-gen__tabs" role="tablist" aria-label={tr("Файлы плагина")}>
              {TABS.map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  class={tab === t ? 'btn btn--primary plugin-gen__tab' : 'btn plugin-gen__tab'}
                  onClick={() => setTab(t)}
                >
                  {t === 'preview' ? tr("Предпросмотр") : t}
                </button>
              ))}
            </div>
            {tab === 'preview' ? (
              <iframe
                class="plugin-gen__preview"
                title={tr("Предпросмотр плагина")}
                sandbox="allow-scripts"
                srcDoc={draft.previewHtml}
              />
            ) : (
              <pre class="plugin-gen__code">
                <code>{draft.files[tab]}</code>
              </pre>
            )}
            <div class="settings__row">
              <button type="button" class="btn btn--primary" onClick={downloadZip}>
                {tr("Скачать ZIP")}
              </button>
              <button type="button" class="btn" onClick={() => downloadFile('manifest.json')}>
                manifest.json
              </button>
              <button type="button" class="btn" onClick={() => downloadFile('main.js')}>
                main.js
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
