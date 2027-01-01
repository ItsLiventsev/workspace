import { useEffect, useState } from 'preact/hooks';
import type { Page } from '../core/types';
import { parseMarkdown } from '../core/md';
import {
  AI_ACTIONS,
  buildMessages,
  isAiConfigured,
  runChat,
  type AiActionId,
  type AiSettings,
} from '../core/ai';

export interface AiPanelProps {
  open: boolean;
  ai: AiSettings;
  page: Page;
  /** Если задан — обрабатывается текст этого блока вместо всей страницы. */
  textOverride?: string;
  /** Встроенный режим: панель рендерится внутри правого дока, без модальной подложки. */
  embedded?: boolean;
  onClose: () => void;
  onApply: (next: Page) => void;
  onOpenSettings: () => void;
}

function pageText(page: Page): string {
  const lines = page.blocks.map((b) => (b.text ?? '').trim()).filter(Boolean);
  return [page.title, '', ...lines].join('\n').trim();
}

export function AiPanel({
  open,
  ai,
  page,
  textOverride,
  embedded,
  onClose,
  onApply,
  onOpenSettings,
}: AiPanelProps) {
  const [busy, setBusy] = useState(false);
  const [actionId, setActionId] = useState<AiActionId | null>(null);
  const [result, setResult] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setBusy(false);
      setActionId(null);
      setResult('');
      setError(null);
      setCopied(false);
    }
  }, [open, textOverride]);

  if (!open) return null;

  const configured = isAiConfigured(ai);

  const run = async (id: AiActionId) => {
    if (!configured) {
      setError('ИИ не включён или не настроен — откройте настройки.');
      return;
    }
    const text = textOverride && textOverride.trim() ? textOverride.trim() : pageText(page);
    if (!text) {
      setError('Страница пуста — нечего обрабатывать.');
      return;
    }
    setActionId(id);
    setBusy(true);
    setError(null);
    setResult('');
    setCopied(false);
    try {
      const messages = buildMessages(id, text, { systemPrompt: ai.systemPrompt });
      const res = await runChat(ai, messages);
      if (res.ok) setResult(res.content);
      else setError(res.error || 'Ошибка запроса');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const apply = (mode: 'append' | 'replace') => {
    const parsed = parseMarkdown(result);
    if (!parsed.length) {
      setError('Пустой ответ — нечего вставлять.');
      return;
    }
    const next: Page =
      mode === 'replace'
        ? { ...page, blocks: parsed }
        : { ...page, blocks: [...page.blocks, ...parsed] };
    onApply(next);
    onClose();
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(result);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError('Не удалось скопировать в буфер обмена.');
    }
  };

  const activeLabel = actionId ? AI_ACTIONS.find((a) => a.id === actionId)?.label ?? '' : '';

  const body = (
    <>
      <div class={embedded ? 'ai-panel__head' : 'history__head'}>
        <strong>ИИ-помощник</strong>
        {!embedded && (
          <button type="button" class="editor__link" onClick={onClose}>
            Закрыть
          </button>
        )}
      </div>

        {textOverride && textOverride.trim() ? (
          <div class="ai-hint">Источник: выбранный блок.</div>
        ) : null}

        {!configured && (
          <div class="ai-hint">
            ИИ ещё не включён или не настроен.{' '}
            <button type="button" class="editor__link" onClick={onOpenSettings}>
              Открыть настройки
            </button>
          </div>
        )}

        <div class="ai-actions">
          {AI_ACTIONS.map((a) => (
            <button
              type="button"
              key={a.id}
              class="ai-action"
              disabled={busy}
              title={a.hint}
              onClick={() => void run(a.id)}
            >
              <span class="ai-action__label">{a.label}</span>
              <span class="ai-action__hint">{a.hint}</span>
            </button>
          ))}
        </div>

        {busy && <div class="ai-status">Запрос к модели{activeLabel ? `: ${activeLabel}` : ''}…</div>}
        {error && <div class="ai-error">{error}</div>}

        {result !== '' && (
          <>
            <textarea
              class="ai-result"
              spellcheck={false}
              value={result}
              onInput={(e) => setResult(e.currentTarget.value)}
            />
            <div class="settings__row">
              <button type="button" class="btn btn--primary" onClick={() => apply('append')}>
                Вставить в конец
              </button>
              <button type="button" class="btn" onClick={() => apply('replace')}>
                Заменить страницу
              </button>
              <button type="button" class="btn" onClick={() => void copy()}>
                {copied ? 'Скопировано' : 'Копировать'}
              </button>
            </div>
          </>
        )}
    </>
  );

  if (embedded) {
    return (
      <div class="ai-panel ai-panel--dock" onMouseDown={(e) => e.stopPropagation()}>
        {body}
      </div>
    );
  }

  return (
    <div class="search-backdrop" onMouseDown={onClose}>
      <div class="search ai-panel" onMouseDown={(e) => e.stopPropagation()}>
        {body}
      </div>
    </div>
  );
}
