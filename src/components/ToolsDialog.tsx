import type { JSX } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Page } from '../core/types';
import { listTrash, type TrashEntry } from '../core/trash';
import { buildIcs, type Reminder, type ReminderPriority } from '../core/reminders';
import type { ToastKind } from '../core/toasts';
import { downloadPageMd, downloadText, downloadVaultZip } from '../core/export';
import { buildQuickCapture } from '../core/quickCapture';
import { dialogAria, trapFocusKey } from '../core/a11y';
import {
  addReminder,
  buildPresentationExport,
  capturePageFromText,
  createReminderFromInput,
  decryptEnvelopeText,
  describeCapture,
  encryptPageEnvelope,
  exportCurrentPageHtml,
  exportVaultBundle,
  formatReminderTime,
  importTextToPage,
  pageFromDecryptedText,
  reminderBuckets,
  removeReminder,
  restoredPageFromEntry,
  safeFileBase,
  setReminderDone,
  trashAfterPurge,
  trashAfterRemove,
} from '../core/toolsUi';

export interface ToolsDialogProps {
  open: boolean;
  onClose: () => void;
  pages: Page[];
  /** Текущая открытая страница редактора (если он открыт). */
  currentPage: Page | null;
  trash: TrashEntry[];
  reminders: Reminder[];
  onTrashChange: (next: TrashEntry[]) => void;
  onRemindersChange: (next: Reminder[]) => void;
  /** Сохраняет новую страницу в стореж, перезагружает список и открывает её. */
  onCreatePage: (page: Page) => Promise<Page>;
  /** Открыть существующую страницу по id/pageKey (для перехода из напоминаний). */
  onOpenPage?: (pageId: string) => void;
  onToast?: (text: string, kind?: ToastKind) => void;
}

type ToolsTab = 'trash' | 'capture' | 'import' | 'reminders' | 'crypto' | 'present';

const TABS: Array<{ id: ToolsTab; label: string }> = [
  { id: 'trash', label: 'Корзина' },
  { id: 'capture', label: 'Быстрый захват' },
  { id: 'import', label: 'Импорт и экспорт' },
  { id: 'reminders', label: 'Напоминания' },
  { id: 'crypto', label: 'Шифрование' },
  { id: 'present', label: 'Презентация' },
];

const FIELD_STYLE = { display: 'flex', flexDirection: 'column', gap: '4px' } as const;

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Диалог «Инструменты»: точки входа для корзины, захвата, импорта/экспорта и др. */
export function ToolsDialog({
  open,
  onClose,
  pages,
  currentPage,
  trash,
  reminders,
  onTrashChange,
  onRemindersChange,
  onCreatePage,
  onOpenPage,
  onToast,
}: ToolsDialogProps): JSX.Element | null {
  const [tab, setTab] = useState<ToolsTab>('trash');
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // Корзина
  const [confirmTrashId, setConfirmTrashId] = useState<string | null>(null);

  // Быстрый захват
  const [captureText, setCaptureText] = useState('');
  const [captureError, setCaptureError] = useState<string | null>(null);

  // Импорт / экспорт
  const [importTitle, setImportTitle] = useState('');
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

  // Напоминания
  const [reminderText, setReminderText] = useState('');
  const [reminderDue, setReminderDue] = useState('');
  const [reminderPriority, setReminderPriority] = useState<'' | ReminderPriority>('');
  const [reminderError, setReminderError] = useState<string | null>(null);

  // Шифрование
  const [cryptoPass, setCryptoPass] = useState('');
  const [cryptoText, setCryptoText] = useState('');
  const [cryptoBusy, setCryptoBusy] = useState(false);

  const toast = (text: string, kind: ToastKind = 'info') => onToast?.(text, kind);

  useEffect(() => {
    if (!open) return;
    setTab('trash');
    setConfirmTrashId(null);
    setCaptureError(null);
    setImportError(null);
    setReminderError(null);
    setCryptoBusy(false);

    const prevFocus = document.activeElement as HTMLElement | null;
    const timer = setTimeout(() => dialogRef.current?.focus(), 20);
    // Escape закрывает диалог (в фазе перехвата, чтобы не сработали другие обработчики),
    // Tab удерживает фокус внутри диалога.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const root = dialogRef.current;
      if (!root) return;
      const nodes = Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null);
      if (!nodes.length) return;
      const indices = nodes.map((_, i) => i);
      const current = Math.max(0, nodes.indexOf(document.activeElement as HTMLElement));
      const next = trapFocusKey(e.key, current, indices, { shift: e.shiftKey, loop: true });
      if (next >= 0) {
        e.preventDefault();
        nodes[next]?.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKey, true);
      if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
    };
  }, [open]);

  const trashList = useMemo(() => listTrash(trash, { sort: 'newest' }), [trash]);

  const capturePreview = useMemo(() => {
    if (!captureText.trim()) return '';
    return describeCapture(buildQuickCapture(captureText, new Date()));
  }, [captureText]);

  const buckets = useMemo(() => reminderBuckets(reminders, new Date()), [reminders]);

  const presentation = useMemo(
    () => (currentPage ? buildPresentationExport(currentPage) : null),
    [currentPage],
  );

  if (!open) return null;

  const restoreEntry = async (entry: TrashEntry) => {
    try {
      const restored = restoredPageFromEntry(entry, pages);
      const saved = await onCreatePage(restored);
      onTrashChange(trashAfterRemove(trash, entry.id));
      toast(`Страница «${saved?.title || restored.title || 'Без названия'}» восстановлена`, 'success');
    } catch (e) {
      toast(`Не удалось восстановить страницу: ${errorMessage(e)}`, 'error');
    }
  };

  const purgeOldTrash = () => {
    const next = trashAfterPurge(trash, new Date());
    const removed = trash.length - next.length;
    onTrashChange(next);
    setConfirmTrashId(null);
    toast(
      removed > 0 ? `Удалено старых записей корзины: ${removed}` : 'Записей старше 30 дней нет',
      removed > 0 ? 'success' : 'info',
    );
  };

  const createFromCapture = async () => {
    const res = capturePageFromText(captureText, new Date());
    if (!res.page) {
      const message = res.capture.error ?? 'Не удалось создать заметку';
      setCaptureError(message);
      toast(message, 'error');
      return;
    }
    try {
      await onCreatePage(res.page);
      setCaptureText('');
      setCaptureError(null);
      toast(`Заметка «${res.page.title}» создана`, 'success');
    } catch (e) {
      const message = `Не удалось сохранить заметку: ${errorMessage(e)}`;
      setCaptureError(message);
      toast(message, 'error');
    }
  };

  const runImport = async () => {
    const res = importTextToPage(importText, importTitle, new Date());
    if (!res.page) {
      const message = res.error ?? 'Не удалось импортировать текст';
      setImportError(message);
      toast(message, 'error');
      return;
    }
    try {
      const saved = await onCreatePage(res.page);
      setImportText('');
      setImportTitle('');
      setImportError(null);
      toast(`Импортирована страница «${saved?.title || res.page.title}»`, 'success');
    } catch (e) {
      const message = `Не удалось сохранить страницу: ${errorMessage(e)}`;
      setImportError(message);
      toast(message, 'error');
    }
  };

  const downloadCurrentHtml = () => {
    if (!currentPage) return;
    const html = exportCurrentPageHtml(currentPage);
    downloadText(html, `${safeFileBase(currentPage.title)}.html`, 'text/html;charset=utf-8');
    toast('HTML текущей страницы скачан', 'success');
  };

  const downloadCurrentMd = () => {
    if (!currentPage) return;
    downloadPageMd(currentPage);
    toast('Markdown текущей страницы скачан', 'success');
  };

  const downloadVaultJson = () => {
    const bundle = exportVaultBundle(pages, new Date());
    downloadText(bundle.json, 'itsnotes-vault.json', 'application/json;charset=utf-8');
    toast('JSON всего vault скачан', 'success');
  };

  const downloadVaultHtml = () => {
    const bundle = exportVaultBundle(pages, new Date());
    downloadText(bundle.html, 'itsnotes-vault.html', 'text/html;charset=utf-8');
    toast('HTML-документ всех страниц скачан', 'success');
  };

  const downloadVaultMarkdownZip = () => {
    const bundle = exportVaultBundle(pages, new Date());
    downloadVaultZip(bundle.markdownZip, 'itsnotes-markdown.zip');
    toast('Markdown-архив (ZIP) скачан', 'success');
  };

  const submitReminder = () => {
    const res = createReminderFromInput(
      {
        text: reminderText,
        due: reminderDue,
        pageId: currentPage?.id ?? '',
        ...(reminderPriority ? { priority: reminderPriority } : {}),
      },
      new Date(),
    );
    if (!res.reminder) {
      const message = res.error ?? 'Не удалось создать напоминание';
      setReminderError(message);
      toast(message, 'error');
      return;
    }
    onRemindersChange(addReminder(reminders, res.reminder));
    setReminderText('');
    setReminderDue('');
    setReminderPriority('');
    setReminderError(null);
    toast('Напоминание добавлено', 'success');
  };

  const downloadIcs = () => {
    if (!reminders.length) return;
    downloadText(buildIcs(reminders), 'itsnotes-reminders.ics', 'text/calendar;charset=utf-8');
    toast('Календарь ICS скачан', 'success');
  };

  const encryptCurrent = async () => {
    if (!currentPage) return;
    if (!cryptoPass) {
      toast('Введите парольную фразу', 'error');
      return;
    }
    setCryptoBusy(true);
    try {
      const envelope = await encryptPageEnvelope(currentPage, cryptoPass);
      setCryptoText(envelope);
      toast('Страница зашифрована — конверт готов', 'success');
    } catch (e) {
      toast(`Не удалось зашифровать: ${errorMessage(e)}`, 'error');
    } finally {
      setCryptoBusy(false);
    }
  };

  const decryptCurrent = async () => {
    if (!cryptoText.trim()) return;
    if (!cryptoPass) {
      toast('Введите парольную фразу', 'error');
      return;
    }
    setCryptoBusy(true);
    try {
      const plain = await decryptEnvelopeText(cryptoText, cryptoPass);
      setCryptoText(plain);
      toast('Текст расшифрован', 'success');
    } catch (e) {
      toast(`Не удалось расшифровать: ${errorMessage(e)}`, 'error');
    } finally {
      setCryptoBusy(false);
    }
  };

  const createPageFromCryptoText = async () => {
    try {
      const page = pageFromDecryptedText(cryptoText, new Date());
      const saved = await onCreatePage(page);
      toast(`Создана страница «${saved?.title || page.title}»`, 'success');
    } catch (e) {
      toast(`Не удалось создать страницу: ${errorMessage(e)}`, 'error');
    }
  };

  const downloadPresentation = () => {
    if (!presentation) return;
    downloadText(presentation.html, presentation.filename, 'text/html;charset=utf-8');
    toast(`Презентация сохранена (слайдов: ${presentation.slides})`, 'success');
  };

  const cryptoIsEnvelope = cryptoText.trim().startsWith('itsnote1.');
  const bucketRows: Array<{ key: keyof typeof buckets; label: string }> = [
    { key: 'overdue', label: 'Просрочено' },
    { key: 'today', label: 'Сегодня' },
    { key: 'soon', label: 'Скоро (7 дней)' },
    { key: 'later', label: 'Позже' },
    { key: 'done', label: 'Выполнено' },
  ];

  return (
    <div class="search-backdrop" onMouseDown={onClose}>
      <div
        ref={dialogRef}
        class="search dialog"
        tabIndex={-1}
        {...(dialogAria({ label: 'Инструменты' }) as unknown as Record<string, unknown>)}
        style={{
          width: 'min(94vw, 820px)',
          maxWidth: '820px',
          maxHeight: '88vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div class="history__head">
          <strong>Инструменты</strong>
          <button type="button" class="editor__link" onClick={onClose} aria-label="Закрыть">
            Закрыть
          </button>
        </div>

        <div
          class="settings__row"
          role="group"
          aria-label="Разделы инструментов"
          style={{ flexWrap: 'wrap', gap: '6px', padding: '4px 0 8px' }}
        >
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              class={tab === t.id ? 'btn btn--primary' : 'btn'}
              aria-pressed={tab === t.id}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div style={{ overflow: 'auto', padding: '4px 2px 8px' }}>
          {tab === 'trash' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <p class="search__hint">
                Удалённые страницы хранятся в корзине и могут быть восстановлены. Записи старше 30
                дней удаляются очисткой.
              </p>
              <div class="settings__row" style={{ flexWrap: 'wrap' }}>
                <span class="search__hint">Записей в корзине: {trash.length}</span>
                <span style={{ flex: '1 1 auto' }} />
                <button
                  type="button"
                  class="btn"
                  disabled={trash.length === 0}
                  onClick={purgeOldTrash}
                >
                  Очистить старые (30 дней)
                </button>
              </div>
              {trashList.length === 0 && (
                <p class="search__hint">Корзина пуста — удалённые страницы появятся здесь.</p>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {trashList.map((entry) => (
                  <div
                    key={entry.id}
                    style={{
                      border: '1px solid var(--hn-border, #ddd)',
                      borderRadius: '8px',
                      padding: '10px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <strong>{entry.title || 'Без названия'}</strong>
                      <span class="search__hint">
                        удалено: {formatReminderTime(entry.deletedAt) || entry.deletedAt}
                      </span>
                      <span style={{ flex: '1 1 auto' }} />
                      <button
                        type="button"
                        class="sketch__btn"
                        onClick={() => void restoreEntry(entry)}
                      >
                        Восстановить
                      </button>
                      {confirmTrashId === entry.id ? (
                        <>
                          <button
                            type="button"
                            class="sketch__btn"
                            style={{ color: 'var(--ws-danger, #c33)' }}
                            onClick={() => {
                              onTrashChange(trashAfterRemove(trash, entry.id));
                              setConfirmTrashId(null);
                              toast('Запись удалена из корзины навсегда', 'info');
                            }}
                          >
                            Точно удалить?
                          </button>
                          <button
                            type="button"
                            class="sketch__btn"
                            onClick={() => setConfirmTrashId(null)}
                          >
                            Отмена
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          class="sketch__btn"
                          onClick={() => setConfirmTrashId(entry.id)}
                        >
                          Удалить навсегда
                        </button>
                      )}
                    </div>
                    <div class="search__hint">
                      <code>{entry.pageKey}</code>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'capture' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <p class="search__hint">
                Первая строка — заголовок. Токены: <code>#тег</code>, <code>@завтра 10:00</code>,{' '}
                <code>!high</code>, <code>//Раздел</code>. Следующие строки станут блоками заметки.
              </p>
              <label class="settings__field">
                <span>Текст быстрого захвата</span>
                <textarea
                  rows={5}
                  value={captureText}
                  spellcheck={false}
                  placeholder={'Купить молоко @завтра #дом !med\n- [ ] Хлеб\n- [ ] Молоко'}
                  style={{ width: '100%', resize: 'vertical' }}
                  onInput={(e) => {
                    setCaptureText(e.currentTarget.value);
                    setCaptureError(null);
                  }}
                />
              </label>
              {capturePreview && (
                <p class="search__hint" style={captureError ? { color: 'var(--ws-danger, #c33)' } : undefined}>
                  {capturePreview}
                </p>
              )}
              {captureError && !capturePreview && (
                <p class="search__hint" style={{ color: 'var(--ws-danger, #c33)' }}>
                  {captureError}
                </p>
              )}
              <div class="settings__row">
                <button
                  type="button"
                  class="btn btn--primary"
                  disabled={!captureText.trim()}
                  onClick={() => void createFromCapture()}
                >
                  Создать заметку
                </button>
                <button
                  type="button"
                  class="btn"
                  disabled={!captureText}
                  onClick={() => {
                    setCaptureText('');
                    setCaptureError(null);
                  }}
                >
                  Очистить
                </button>
              </div>
            </div>
          )}

          {tab === 'import' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <strong>Импорт Markdown / текста в новую страницу</strong>
                <label class="settings__field">
                  <span>Название страницы (необязательно)</span>
                  <input
                    type="text"
                    value={importTitle}
                    placeholder="Например: Импорт из Obsidian"
                    onInput={(e) => {
                      setImportTitle(e.currentTarget.value);
                      setImportError(null);
                    }}
                  />
                </label>
                <label class="settings__field">
                  <span>Текст заметки (Markdown или обычный текст)</span>
                  <textarea
                    rows={6}
                    value={importText}
                    spellcheck={false}
                    placeholder={'# Заголовок\n\nТекст заметки…\n\n- [ ] Задача'}
                    style={{ width: '100%', resize: 'vertical', fontFamily: 'var(--hn-mono, monospace)' }}
                    onInput={(e) => {
                      setImportText(e.currentTarget.value);
                      setImportError(null);
                    }}
                  />
                </label>
                {importError && (
                  <p class="search__hint" style={{ color: 'var(--ws-danger, #c33)' }}>
                    {importError}
                  </p>
                )}
                <div class="settings__row">
                  <button
                    type="button"
                    class="btn btn--primary"
                    disabled={!importText.trim()}
                    onClick={() => void runImport()}
                  >
                    Импортировать в страницу
                  </button>
                </div>
              </div>

              <hr style={{ border: 'none', borderTop: '1px solid var(--hn-border, #ddd)', margin: 0 }} />

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <strong>Экспорт</strong>
                <div class="settings__row" style={{ flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    class="btn"
                    disabled={!currentPage}
                    onClick={downloadCurrentHtml}
                  >
                    Текущая страница → HTML
                  </button>
                  <button
                    type="button"
                    class="btn"
                    disabled={!currentPage}
                    onClick={downloadCurrentMd}
                  >
                    Текущая страница → .md
                  </button>
                </div>
                <div class="settings__row" style={{ flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    class="btn"
                    disabled={pages.length === 0}
                    onClick={downloadVaultJson}
                  >
                    Vault → JSON
                  </button>
                  <button
                    type="button"
                    class="btn"
                    disabled={pages.length === 0}
                    onClick={downloadVaultHtml}
                  >
                    Vault → HTML
                  </button>
                  <button
                    type="button"
                    class="btn"
                    disabled={pages.length === 0}
                    onClick={downloadVaultMarkdownZip}
                  >
                    Vault → Markdown ZIP
                  </button>
                </div>
                {!currentPage && (
                  <p class="search__hint">Откройте страницу в редакторе, чтобы экспортировать её.</p>
                )}
              </div>
            </div>
          )}

          {tab === 'reminders' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <p class="search__hint">
                  Напоминание привязывается к текущей странице:{' '}
                  {currentPage ? (
                    <strong>«{currentPage.title || 'Без названия'}»</strong>
                  ) : (
                    'страница не открыта (напоминание будет без привязки)'
                  )}
                  . Срок: «завтра 10:00», «2027-02-01», «через 3 дня», «16:30».
                </p>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 180px 130px', gap: '8px' }}>
                  <label class="settings__field" style={FIELD_STYLE}>
                    <span>Текст</span>
                    <input
                      type="text"
                      value={reminderText}
                      placeholder="Позвонить маме"
                      onInput={(e) => {
                        setReminderText(e.currentTarget.value);
                        setReminderError(null);
                      }}
                    />
                  </label>
                  <label class="settings__field" style={FIELD_STYLE}>
                    <span>Когда</span>
                    <input
                      type="text"
                      value={reminderDue}
                      placeholder="завтра 10:00"
                      onInput={(e) => {
                        setReminderDue(e.currentTarget.value);
                        setReminderError(null);
                      }}
                    />
                  </label>
                  <label class="settings__field" style={FIELD_STYLE}>
                    <span>Приоритет</span>
                    <select
                      value={reminderPriority}
                      onChange={(e) =>
                        setReminderPriority(e.currentTarget.value as '' | ReminderPriority)
                      }
                    >
                      <option value="">—</option>
                      <option value="high">Высокий</option>
                      <option value="med">Средний</option>
                      <option value="low">Низкий</option>
                    </select>
                  </label>
                </div>
                {reminderError && (
                  <p class="search__hint" style={{ color: 'var(--ws-danger, #c33)' }}>
                    {reminderError}
                  </p>
                )}
                <div class="settings__row">
                  <button
                    type="button"
                    class="btn btn--primary"
                    disabled={!reminderText.trim() || !reminderDue.trim()}
                    onClick={submitReminder}
                  >
                    Добавить напоминание
                  </button>
                  <button
                    type="button"
                    class="btn"
                    disabled={reminders.length === 0}
                    onClick={downloadIcs}
                  >
                    Скачать ICS
                  </button>
                  <span class="search__hint">всего: {reminders.length}</span>
                </div>
              </div>

              {reminders.length === 0 && (
                <p class="search__hint">Напоминаний пока нет — добавьте первое выше.</p>
              )}

              {reminders.length > 0 &&
                bucketRows.map(({ key, label }) => {
                  const list = buckets[key];
                  if (!list.length) return null;
                  return (
                    <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <strong style={{ fontSize: '13px' }}>{label}</strong>
                      {list.map((r) => {
                        const linked = r.pageId
                          ? pages.find((p) => p.id === r.pageId || p.fileName === r.pageId)
                          : undefined;
                        return (
                          <div
                            key={r.id}
                            style={{
                              border: '1px solid var(--hn-border, #ddd)',
                              borderRadius: '8px',
                              padding: '8px 10px',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              flexWrap: 'wrap',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={r.done}
                              aria-label="Выполнено"
                              onChange={(e) => {
                                onRemindersChange(setReminderDone(reminders, r.id, e.currentTarget.checked));
                              }}
                            />
                            <span
                              style={{
                                textDecoration: r.done ? 'line-through' : 'none',
                                flex: '1 1 160px',
                              }}
                            >
                              {r.text}
                            </span>
                            {r.priority && (
                              <span class="tag-chip" style={{ fontSize: '11px' }}>
                                {r.priority === 'high' ? 'важно' : r.priority === 'med' ? 'средне' : 'низко'}
                              </span>
                            )}
                            <span class="search__hint">
                              {formatReminderTime(r.remindAt ?? r.due)}
                              {linked ? ` · ${linked.title || 'Без названия'}` : ''}
                            </span>
                            {linked && onOpenPage && (
                              <button
                                type="button"
                                class="sketch__btn"
                                onClick={() => onOpenPage(r.pageId)}
                              >
                                Открыть
                              </button>
                            )}
                            <button
                              type="button"
                              class="sketch__btn"
                              onClick={() => {
                                onRemindersChange(removeReminder(reminders, r.id));
                                toast('Напоминание удалено', 'info');
                              }}
                            >
                              Удалить
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
            </div>
          )}

          {tab === 'crypto' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <p class="search__hint">
                Страница шифруется парольной фразой (PBKDF2 + AES-256-GCM). Конверт{' '}
                <code>itsnote1.…</code> можно сохранить в файл, а затем расшифровать и открыть как
                новую страницу. Шифрование может занять пару секунд.
              </p>
              <label class="settings__field">
                <span>Парольная фраза</span>
                <input
                  type="password"
                  value={cryptoPass}
                  autoComplete="off"
                  placeholder="Введите пароль"
                  onInput={(e) => setCryptoPass(e.currentTarget.value)}
                />
              </label>
              <div class="settings__row" style={{ flexWrap: 'wrap' }}>
                <button
                  type="button"
                  class="btn btn--primary"
                  disabled={!currentPage || !cryptoPass || cryptoBusy}
                  onClick={() => void encryptCurrent()}
                >
                  {cryptoBusy ? 'Обработка…' : 'Зашифровать текущую страницу'}
                </button>
                <button
                  type="button"
                  class="btn"
                  disabled={!cryptoText.trim() || !cryptoPass || cryptoBusy}
                  onClick={() => void decryptCurrent()}
                >
                  Расшифровать текст
                </button>
              </div>
              {!currentPage && (
                <p class="search__hint">
                  Чтобы зашифровать, откройте страницу в редакторе. Расшифровать конверт можно и без
                  открытой страницы.
                </p>
              )}
              <label class="settings__field">
                <span>Конверт itsnote1… или расшифрованный текст</span>
                <textarea
                  rows={7}
                  value={cryptoText}
                  spellcheck={false}
                  placeholder="Вставьте конверт itsnote1.… сюда"
                  style={{ width: '100%', resize: 'vertical', fontFamily: 'var(--hn-mono, monospace)', fontSize: '12px' }}
                  onInput={(e) => setCryptoText(e.currentTarget.value)}
                />
              </label>
              <div class="settings__row" style={{ flexWrap: 'wrap' }}>
                <button
                  type="button"
                  class="btn"
                  disabled={!cryptoText.trim()}
                  onClick={() => {
                    downloadText(cryptoText, 'itsnotes-note.itsnote', 'text/plain;charset=utf-8');
                    toast('Файл .itsnote скачан', 'success');
                  }}
                >
                  Скачать .itsnote
                </button>
                <button
                  type="button"
                  class="btn"
                  disabled={!cryptoText.trim() || cryptoIsEnvelope}
                  onClick={() => void createPageFromCryptoText()}
                >
                  Создать страницу из текста
                </button>
              </div>
            </div>
          )}

          {tab === 'present' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {!currentPage || !presentation ? (
                <p class="search__hint">
                  Откройте страницу в редакторе — презентация собирается из её заголовков h1/h2,
                  разделителей и блоков.
                </p>
              ) : (
                <>
                  <p class="search__hint">
                    Страница <strong>«{currentPage.title || 'Без названия'}»</strong> будет разбита
                    на слайды по заголовкам h1/h2 и разделителям. Блоки-callout с подписью
                    «notes»/«Заметки» или текстом «Заметки: …» станут заметками спикера.
                  </p>
                  <div
                    style={{
                      border: '1px solid var(--hn-border, #ddd)',
                      borderRadius: '8px',
                      padding: '10px 12px',
                      display: 'flex',
                      gap: '16px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span>
                      Слайдов: <strong>{presentation.slides}</strong>
                    </span>
                    <span>
                      Блоков: <strong>{presentation.stats.blocks}</strong>
                    </span>
                    <span>
                      Слов: <strong>{presentation.stats.words}</strong>
                    </span>
                    <span>
                      Длительность: ~<strong>{presentation.stats.estimatedMinutes} мин</strong>
                    </span>
                    {presentation.stats.slidesWithNotes > 0 && (
                      <span>
                        С заметками: <strong>{presentation.stats.slidesWithNotes}</strong>
                      </span>
                    )}
                  </div>
                  <div class="settings__row">
                    <button type="button" class="btn btn--primary" onClick={downloadPresentation}>
                      Скачать презентацию (HTML)
                    </button>
                  </div>
                  <p class="search__hint">
                    Файл: <code>{presentation.filename}</code> — открывается в браузере, листается
                    стрелками и печатается по слайду на страницу.
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
