import { tr } from '../core/i18n';
import { isBlockEdit, pendingCount, type ProposedEdit, type ReviewQueue, type ReviewQueueItem, type ReviewStatus } from '../core/aiEdit';

export interface AiReviewPanelProps {
  /** Очередь правок с принятием по одной. */
  queue: ReviewQueue;
  /** Ошибки разбора ответа модели (битые правки отброшены). */
  errors?: string[];
  /** Последняя ошибка применения (например, фрагмент не найден). */
  error?: string | null;
  busy?: boolean;
  /** Есть ли применённые правки, которые можно отменить одним undo. */
  canUndo: boolean;
  onAccept: (editId: string) => void;
  onReject: (editId: string) => void;
  onAcceptAll: () => void;
  onRejectAll: () => void;
  onUndo: () => void;
  onClose: () => void;
}

const STATUS_LABEL: Record<ReviewStatus, string> = {
  pending: tr("ждёт решения"),
  accepted: tr("принята"),
  rejected: tr("отклонена"),
};

function clip(text: string, max = 160): string {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1)}…`;
}

function blockTypeLabel(edit: Extract<ProposedEdit, { type: string }>): string {
  switch (edit.type) {
    case 'replace':
      return tr("Заменить блок");
    case 'insert':
      return tr("Вставить после блока");
    case 'delete':
      return tr("Удалить блок");
    default:
      return tr("Правка блока");
  }
}

function EditView({ item }: { item: ReviewQueueItem }) {
  const edit = item.edit;
  if (isBlockEdit(edit)) {
    const text = typeof edit.text === 'string' ? edit.text : edit.block?.text ?? '';
    const typeHint = edit.block?.type ? tr(" · тип {0}", edit.block.type) : '';
    return (
      <>
        <div class="ai-review__meta">
          {blockTypeLabel(edit)} <code>{edit.blockId}</code>
          {typeHint}
        </div>
        {edit.type !== 'delete' && (
          <div class="ai-review__line ai-review__line--replace">
            {clip(text) || <span class="ai-review__line--empty">{tr("пустой текст")}</span>}
          </div>
        )}
      </>
    );
  }
  return (
    <>
      {edit.blockId && (
        <div class="ai-review__meta">
          {tr("Фрагмент в блоке")} <code>{edit.blockId}</code>
        </div>
      )}
      <div class="ai-review__line ai-review__line--find">− {clip(edit.find)}</div>
      <div class="ai-review__line ai-review__line--replace">
        + {edit.replace ? clip(edit.replace) : <span class="ai-review__line--empty">{tr("(удалить фрагмент)")}</span>}
      </div>
    </>
  );
}

const REVIEW_CSS = `
.ai-review {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 6px 0 8px;
  padding: 8px;
  border: 1px solid var(--ws-accent);
  border-radius: var(--hn-r-sm);
  background: var(--hn-surface);
  font-size: 12.5px;
}
.ai-review__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
}
.ai-review__title { font-weight: 600; }
.ai-review__count { font-size: 11px; color: var(--hn-muted); }
.ai-review__actions { display: flex; flex-wrap: wrap; gap: 4px; }
.ai-review__btn {
  font: inherit;
  font-size: 11.5px;
  padding: 3px 8px;
  border-radius: 6px;
  border: 1px solid var(--hn-line);
  background: var(--hn-bg);
  color: var(--hn-ink);
  cursor: pointer;
}
.ai-review__btn:hover:not(:disabled) { border-color: var(--ws-accent); }
.ai-review__btn:disabled { opacity: 0.5; cursor: default; }
.ai-review__btn--primary { border-color: var(--ws-accent); background: var(--ws-accent); color: #fff; }
.ai-review__btn--danger { color: var(--ws-danger, var(--hn-clay)); }
.ai-review__list { display: flex; flex-direction: column; gap: 5px; }
.ai-review__item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 7px;
  border: 1px solid var(--hn-line);
  border-radius: 6px;
  background: var(--hn-bg);
}
.ai-review__item.is-accepted { border-color: #3a9d5d; }
.ai-review__item.is-rejected { opacity: 0.55; }
.ai-review__item-head {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.ai-review__num { font-weight: 600; font-size: 11.5px; }
.ai-review__status {
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 999px;
  border: 1px solid var(--hn-line);
  color: var(--hn-muted);
}
.ai-review__status--accepted { color: #2e7d4f; border-color: #3a9d5d; }
.ai-review__btns { display: flex; gap: 4px; margin-left: auto; }
.ai-review__meta { font-size: 11px; color: var(--hn-muted); }
.ai-review__meta code { font-size: 10.5px; }
.ai-review__line {
  padding: 3px 5px;
  border-radius: 4px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.4;
}
.ai-review__line--find { background: rgba(200, 60, 60, 0.12); }
.ai-review__line--replace { background: rgba(50, 150, 80, 0.12); }
.ai-review__line--empty { color: var(--hn-muted); font-style: italic; }
.ai-review__error { font-size: 11.5px; color: var(--ws-danger, var(--hn-clay)); }
`;

export function AiReviewPanel({
  queue,
  errors,
  error,
  busy,
  canUndo,
  onAccept,
  onReject,
  onAcceptAll,
  onRejectAll,
  onUndo,
  onClose,
}: AiReviewPanelProps) {
  const pending = pendingCount(queue);
  const accepted = queue.items.filter((i) => i.status === 'accepted').length;
  const rejected = queue.items.filter((i) => i.status === 'rejected').length;
  const parseErrors = Array.isArray(errors) ? errors : [];

  return (
    <section class="ai-review" aria-label={tr("Предложенные правки ИИ")}>
      <style>{REVIEW_CSS}</style>
      <header class="ai-review__head">
        <span class="ai-review__title">{tr("Предложенные правки")}</span>
        <span class="ai-review__count">
          {tr("ожидают:")} {pending} {tr("· принято:")} {accepted} {tr("· отклонено:")} {rejected}
        </span>
      </header>
      <div class="ai-review__actions">
        <button
          type="button"
          class="ai-review__btn ai-review__btn--primary"
          disabled={!!busy || pending === 0}
          onClick={onAcceptAll}
        >
          {tr("Принять все")} </button>
        <button
          type="button"
          class="ai-review__btn"
          disabled={!!busy || pending === 0}
          onClick={onRejectAll}
        >
          {tr("Отклонить все")} </button>
        {canUndo && (
          <button
            type="button"
            class="ai-review__btn ai-review__btn--danger"
            disabled={!!busy}
            onClick={onUndo}
          >
            {tr("Отменить ИИ-правки")} </button>
        )}
        <button type="button" class="ai-review__btn" disabled={!!busy} onClick={onClose}>
          {tr("Закрыть")} </button>
      </div>
      {parseErrors.length > 0 && (
        <div class="ai-review__error">
          {tr("Отброшено при разборе:")} {parseErrors.join(' ')}
        </div>
      )}
      {error && <div class="ai-review__error">{error}</div>}
      {queue.items.length === 0 && <div class="ai-review__meta">{tr("В ответе нет правок.")}</div>}
      <div class="ai-review__list">
        {queue.items.map((item, idx) => (
          <article key={item.id} class={`ai-review__item is-${item.status}`}>
            <div class="ai-review__item-head">
              <span class="ai-review__num">№{idx + 1}</span>
              <span class={`ai-review__status ai-review__status--${item.status}`}>
                {STATUS_LABEL[item.status]}
              </span>
              {item.status === 'pending' && (
                <span class="ai-review__btns">
                  <button
                    type="button"
                    class="ai-review__btn ai-review__btn--primary"
                    disabled={!!busy}
                    onClick={() => onAccept(item.id)}
                  >
                    {tr("Принять")} </button>
                  <button
                    type="button"
                    class="ai-review__btn"
                    disabled={!!busy}
                    onClick={() => onReject(item.id)}
                  >
                    {tr("Отклонить")} </button>
                </span>
              )}
            </div>
            <EditView item={item} />
          </article>
        ))}
      </div>
    </section>
  );
}
