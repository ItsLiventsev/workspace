import { tr } from '../core/i18n';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useModal } from './Modal';
import type { Block } from '../core/types';
import { parseMarkdown, serializeBlock } from '../core/md';
import {
  cloneSnippet,
  createSnippet,
  filterSnippets,
  removeSnippet,
  snippetPreview,
  upsertSnippet,
  type Snippet,
} from '../core/snippets';

export interface SnippetsDialogProps {
  open: boolean;
  snippets: Snippet[];
  /** Блоки для предзаполнения нового сниппета (текущий блок или выделение). */
  sourceBlocks?: Block[];
  onClose: () => void;
  /** Вызывается после создания/изменения/удаления; app.tsx сохраняет библиотеку. */
  onChange: (next: Snippet[]) => void;
  onToast?: (text: string, kind?: 'info' | 'success' | 'error') => void;
}

/** Превращает блоки (сниппета/страницы) в markdown для редактирования в форме. */
function blocksToMarkdown(blocks: Snippet['blocks']): string {
  const parts: string[] = [];
  for (const b of blocks ?? []) {
    try {
      const md = serializeBlock({ ...b, id: 'snippet-preview' } as Block);
      if (md && md.trim()) parts.push(md);
    } catch {
      if (b.text) parts.push(b.text);
    }
  }
  return parts.join('\n\n');
}

/** Простой диалог библиотеки сниппетов: список, создание, редактирование, удаление. */
export function SnippetsDialog({
  open,
  snippets,
  sourceBlocks,
  onClose,
  onChange,
  onToast,
}: SnippetsDialogProps) {
  const [query, setQuery] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [hint, setHint] = useState('');
  const [category, setCategory] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setFormOpen(false);
    setEditingId(null);
    setError(null);
    setDeleteId(null);
  }, [open]);

  const { panelRef, dialogProps } = useModal<HTMLDivElement>({
    open,
    onClose,
    label: tr("Сниппеты"),
  });

  const filtered = useMemo(() => {
    const q = query.trim();
    if (!q) return snippets;
    return filterSnippets(snippets, q);
  }, [snippets, query]);

  const startNew = (seed?: Block[]) => {
    const md = seed && seed.length ? blocksToMarkdown(seed) : '';
    setEditingId(null);
    setName('');
    setHint('');
    setCategory('');
    setTagsText('');
    setBody(md || tr("Новый блок сниппета"));
    setError(null);
    setDeleteId(null);
    setFormOpen(true);
  };

  const startEdit = (s: Snippet) => {
    setEditingId(s.id);
    setName(s.name);
    setHint(s.hint ?? '');
    setCategory(s.category ?? '');
    setTagsText(s.tags.join(', '));
    setBody(blocksToMarkdown(s.blocks));
    setError(null);
    setDeleteId(null);
    setFormOpen(true);
  };

  const duplicate = (s: Snippet) => {
    const copy = cloneSnippet(s);
    setEditingId(null);
    setName(tr("{0} (копия)", copy.name));
    setHint(copy.hint ?? '');
    setCategory(copy.category ?? '');
    setTagsText(copy.tags.join(', '));
    setBody(blocksToMarkdown(copy.blocks));
    setError(null);
    setDeleteId(null);
    setFormOpen(true);
  };

  const save = () => {
    const title = name.trim();
    if (!title) {
      setError(tr("Укажите название сниппета"));
      return;
    }
    const blocks = parseMarkdown(body);
    const snippet = createSnippet({
      ...(editingId ? { id: editingId } : {}),
      name: title,
      hint: hint.trim(),
      category: category.trim(),
      tags: tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      blocks,
      builtin: false,
    });
    onChange(upsertSnippet(snippets, snippet));
    onToast?.(editingId ? tr("Сниппет обновлён") : tr("Сниппет создан"), 'success');
    setFormOpen(false);
    setEditingId(null);
    setError(null);
  };

  const confirmDelete = (id: string) => {
    onChange(removeSnippet(snippets, id));
    setDeleteId(null);
    if (editingId === id) {
      setFormOpen(false);
      setEditingId(null);
    }
    onToast?.(tr("Сниппет удалён"), 'info');
  };

  if (!open) return null;

  return (
    <div class="search-backdrop" onMouseDown={onClose}>
      <div
        ref={panelRef}
        class="search dialog"
        tabIndex={-1}
        {...dialogProps}
        style={{
          width: 'min(94vw, 780px)',
          maxWidth: '780px',
          maxHeight: '86vh',
          overflow: 'auto',
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div class="history__head">
          <strong>{formOpen ? (editingId ? tr("Редактирование сниппета") : tr("Новый сниппет")) : tr("Сниппеты")}</strong>
          <button type="button" class="editor__link" onClick={onClose} aria-label={tr("Закрыть")}>
            {tr("Закрыть")} </button>
        </div>

        {formOpen ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '12px 4px' }}>
            <label class="settings__field">
              <span>{tr("Название")}</span>
              <input
                type="text"
                value={name}
                placeholder={tr("Например: План встречи")}
                onInput={(e) => setName(e.currentTarget.value)}
              />
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <label class="settings__field">
                <span>{tr("Категория")}</span>
                <input
                  type="text"
                  value={category}
                  placeholder={tr("встречи, чек-листы…")}
                  onInput={(e) => setCategory(e.currentTarget.value)}
                />
              </label>
              <label class="settings__field">
                <span>{tr("Теги (через запятую)")}</span>
                <input
                  type="text"
                  value={tagsText}
                  placeholder={tr("встреча, план")}
                  onInput={(e) => setTagsText(e.currentTarget.value)}
                />
              </label>
            </div>
            <label class="settings__field">
              <span>{tr("Подсказка для меню")}</span>
              <input
                type="text"
                value={hint}
                placeholder={tr("Короткое описание")}
                onInput={(e) => setHint(e.currentTarget.value)}
              />
            </label>
            <label class="settings__field">
              <span>{tr("Содержимое (Markdown)")}</span>
              <textarea
                value={body}
                rows={10}
                spellcheck={false}
                style={{
                  width: '100%',
                  minHeight: '220px',
                  resize: 'vertical',
                  fontFamily: 'var(--hn-mono, monospace)',
                  fontSize: '13px',
                  lineHeight: '1.5',
                }}
                onInput={(e) => setBody(e.currentTarget.value)}
              />
            </label>
            <p class="search__hint">
              {tr("Поддерживаются markdown-блоки и плейсхолдеры")} <code>{'{{date}}'}</code>,{' '}
              <code>{'{{time}}'}</code>, <code>{'{{title}}'}</code>, <code>{tr("{{имя}}")}</code>.
            </p>
            {error && (
              <div class="settings__check" style={{ color: 'var(--ws-danger, #c33)' }}>
                {error}
              </div>
            )}
            <div class="settings__row">
              <button type="button" class="btn btn--primary" onClick={save}>
                {tr("Сохранить сниппет")} </button>
              <button
                type="button"
                class="btn"
                onClick={() => {
                  setFormOpen(false);
                  setEditingId(null);
                  setError(null);
                }}
              >
                {tr("Назад к списку")} </button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '12px 4px' }}>
            <div class="settings__row" style={{ flexWrap: 'wrap' }}>
              <button type="button" class="btn btn--primary" onClick={() => startNew()}>
                {tr("+ Новый сниппет")} </button>
              {sourceBlocks && sourceBlocks.length > 0 && (
                <button type="button" class="btn" onClick={() => startNew(sourceBlocks)}>
                  {tr("Из выделения (")}{sourceBlocks.length})
                </button>
              )}
              <input
                type="search"
                placeholder={tr("Поиск по сниппетам…")}
                value={query}
                aria-label={tr("Поиск по сниппетам")}
                onInput={(e) => setQuery(e.currentTarget.value)}
                style={{ flex: '1 1 200px', minWidth: '160px' }}
              />
            </div>

            {filtered.length === 0 && (
              <p class="search__hint">
                {query.trim()
                  ? tr("Ничего не найдено. Измените запрос или создайте новый сниппет.")
                  : tr("Сниппетов пока нет. Создайте первый.")}
              </p>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {filtered.map((s) => (
                <div
                  key={s.id}
                  style={{
                    border: '1px solid var(--hn-border, #ddd)',
                    borderRadius: '8px',
                    padding: '10px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <strong>{s.name}</strong>
                    {s.builtin && (
                      <span class="tag-chip" style={{ fontSize: '11px' }}>
                        {tr("встроенный")} </span>
                    )}
                    {s.category && <span class="search__hint">#{s.category}</span>}
                    {s.tags.map((t) => (
                      <span key={t} class="search__hint">
                        #{t}
                      </span>
                    ))}
                    <span style={{ flex: '1 1 auto' }} />
                    {!s.builtin && (
                      <button type="button" class="sketch__btn" onClick={() => startEdit(s)}>
                        {tr("Редактировать")} </button>
                    )}
                    <button type="button" class="sketch__btn" onClick={() => duplicate(s)}>
                      {tr("Дублировать")} </button>
                    {!s.builtin &&
                      (deleteId === s.id ? (
                        <>
                          <button
                            type="button"
                            class="sketch__btn"
                            style={{ color: 'var(--ws-danger, #c33)' }}
                            onClick={() => confirmDelete(s.id)}
                          >
                            {tr("Точно удалить?")} </button>
                          <button type="button" class="sketch__btn" onClick={() => setDeleteId(null)}>
                            {tr("Отмена")} </button>
                        </>
                      ) : (
                        <button type="button" class="sketch__btn" onClick={() => setDeleteId(s.id)}>
                          {tr("Удалить")} </button>
                      ))}
                  </div>
                  {s.hint && <div class="search__hint">{s.hint}</div>}
                  <div class="search__hint" style={{ fontFamily: 'var(--hn-mono, monospace)' }}>
                    {snippetPreview(s, 120)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
