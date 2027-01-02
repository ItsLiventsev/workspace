import { tr } from '../core/i18n';
import type { JSX } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Page } from '../core/types';
import { listTrash, type TrashEntry } from '../core/trash';
import { buildIcs, type Reminder, type ReminderPriority } from '../core/reminders';
import type { ToastKind } from '../core/toasts';
import { downloadPageMd, downloadText, downloadVaultZip } from '../core/export';
import { buildQuickCapture } from '../core/quickCapture';
import { isAiConfigured, type AiSettings } from '../core/ai';
import { loadSettings } from '../core/settings';
import { recognizeImage, type OcrMode } from '../core/ocr';
import { answerFromNotes } from '../core/askNotes';
import { generateCardsFromNotes } from '../core/cardsFromNotes';
import { createCard, type Card } from '../core/flashcards';
import {
  addCardToDeck,
  addedCardsMessage,
  deckStats,
  dueDeckCards,
  gradeDeckCard,
  importCardsToDeck,
  loadCards,
  removeCardFromDeck,
  saveCards,
} from '../core/flashcardsStore';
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
  /** Вкладка, открываемая при показе (по умолчанию «Корзина»). */
  initialTab?: ToolsTab;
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

export type ToolsTab =
  | 'trash' | 'capture' | 'import' | 'reminders' | 'crypto' | 'present' | 'cards'
  | 'ask' | 'ocr' | 'mcp';

const TABS: Array<{ id: ToolsTab; label: string }> = [
  { id: 'trash', label: tr("Корзина") },
  { id: 'capture', label: tr("Быстрый захват") },
  { id: 'import', label: tr("Импорт и экспорт") },
  { id: 'reminders', label: tr("Напоминания") },
  { id: 'crypto', label: tr("Шифрование") },
  { id: 'present', label: tr("Презентация") },
  { id: 'cards', label: tr("Карточки") },
  { id: 'ask', label: tr("Спросить по заметкам") },
  { id: 'ocr', label: tr("Сканы и OCR") },
  { id: 'mcp', label: 'MCP' },
];

const FIELD_STYLE = { display: 'flex', flexDirection: 'column', gap: '4px' } as const;

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Диалог «Инструменты»: точки входа для корзины, захвата, импорта/экспорта и др. */
export function ToolsDialog({
  open,
  initialTab,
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

  // Карточки (интервальное повторение SM-2)
  const [cards, setCards] = useState<Card[]>(() => loadCards());
  const [cardQuestion, setCardQuestion] = useState('');
  const [cardAnswer, setCardAnswer] = useState('');
  const [cardImport, setCardImport] = useState('');
  const [cardReveal, setCardReveal] = useState(false);
  const [cardError, setCardError] = useState<string | null>(null);
  const [cardSourceId, setCardSourceId] = useState('');
  const [cardAiBusy, setCardAiBusy] = useState(false);

  // RAG-ответы по заметкам
  const [askQuery, setAskQuery] = useState('');
  const [askAnswer, setAskAnswer] = useState('');
  const [askHits, setAskHits] = useState<Array<import('../core/rag').RagHit>>([]);
  const [askUsedAi, setAskUsedAi] = useState(false);
  const [askBusy, setAskBusy] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);

  // OCR сканов и рукописи
  const [ocrDataUrl, setOcrDataUrl] = useState('');
  const [ocrMode, setOcrMode] = useState<OcrMode>('print');
  const [ocrLanguage, setOcrLanguage] = useState('ru');
  const [ocrText, setOcrText] = useState('');
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);

  const toast = (text: string, kind: ToastKind = 'info') => onToast?.(text, kind);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab ?? 'trash');
    setConfirmTrashId(null);
    setCaptureError(null);
    setImportError(null);
    setReminderError(null);
    setCryptoBusy(false);
    setCards(loadCards());
    setCardReveal(false);
    setCardError(null);
    setCardSourceId(currentPage?.id ?? pages[0]?.id ?? '');
    setAskAnswer('');
    setAskHits([]);
    setAskError(null);
    setOcrError(null);
    setAskUsedAi(false);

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
      window.removeEventListener('keydown', onKey, true);
      if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
    };
  }, [open, initialTab]);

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

  const deck = useMemo(() => {
    const now = new Date();
    return { stats: deckStats(cards, now), due: dueDeckCards(cards, now) };
  }, [cards]);

  if (!open) return null;

  const updateCards = (next: Card[]) => {
    setCards(next);
    saveCards(next);
  };

  const addCard = () => {
    const res = addCardToDeck(cards, cardQuestion, cardAnswer);
    if (!res.card) {
      setCardError(tr("Введите вопрос и ответ"));
      return;
    }
    updateCards(res.cards);
    setCardQuestion('');
    setCardAnswer('');
    setCardError(null);
    toast(tr("Карточка добавлена"), 'success');
  };

  const importCards = () => {
    const res = importCardsToDeck(cards, cardImport);
    if (res.added === 0) {
      setCardError(tr("Не найдено карточек в тексте"));
      return;
    }
    updateCards(res.cards);
    setCardImport('');
    setCardError(null);
    toast(addedCardsMessage(res.added), 'success');
  };

  const reviewCurrent = (grade: number) => {
    const current = deck.due[0];
    if (!current) return;
    updateCards(gradeDeckCard(cards, current.id, grade));
    setCardReveal(false);
    toast(tr("Карточка повторена"), 'success');
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(tr("Скопировано"), 'success');
    } catch {
      toast(tr("Не удалось скопировать"), 'error');
    }
  };

  const generateCards = async () => {
    const source = pages.find((p) => p.id === cardSourceId) ?? currentPage ?? pages[0];
    if (!source) {
      setCardError(tr("Нет страниц для генерации карточек"));
      return;
    }
    const ai: AiSettings = loadSettings().ai;
    if (!isAiConfigured(ai)) {
      setCardError(tr("ИИ не настроен: включите его и укажите модель/ключ в настройках"));
      return;
    }
    setCardAiBusy(true);
    setCardError(null);
    try {
      const res = await generateCardsFromNotes(source, ai);
      if (!res.ok) {
        setCardError(res.error ?? tr("Не удалось сгенерировать карточки"));
        return;
      }
      const now = new Date();
      updateCards([...cards, ...res.cards.map((c) => createCard(c.question, c.answer, now))]);
      toast(addedCardsMessage(res.cards.length), 'success');
    } catch (e) {
      setCardError(errorMessage(e));
    } finally {
      setCardAiBusy(false);
    }
  };

  const runAsk = async () => {
    const q = askQuery.trim();
    if (!q) return;
    setAskBusy(true);
    setAskError(null);
    setAskAnswer('');
    try {
      const settings = loadSettings();
      const res = await answerFromNotes(q, pages, settings.ai);
      setAskAnswer(res.answer);
      setAskHits(res.hits);
      setAskUsedAi(res.usedAi);
      if (res.error) setAskError(res.error);
    } catch (e) {
      setAskError(errorMessage(e));
    } finally {
      setAskBusy(false);
    }
  };

  const openHit = (hit: import('../core/rag').RagHit) => {
    onOpenPage?.(hit.pageId || hit.pageKey);
    onClose();
    setTimeout(() => {
      try {
        document
          .querySelector(`[data-block-id="${hit.blockId}"]`)
          ?.scrollIntoView({ block: 'center' });
      } catch {
        /* прокрутка недоступна */
      }
    }, 300);
  };

  const runOcr = async () => {
    if (!ocrDataUrl) return;
    const ai: AiSettings = loadSettings().ai;
    setOcrBusy(true);
    setOcrError(null);
    try {
      const res = await recognizeImage(ocrDataUrl, ai, { mode: ocrMode, language: ocrLanguage });
      if (!res.ok) {
        setOcrError(res.error ?? tr("Не удалось распознать текст"));
        return;
      }
      setOcrText(res.text);
    } catch (e) {
      setOcrError(errorMessage(e));
    } finally {
      setOcrBusy(false);
    }
  };

  const createPageFromOcr = async () => {
    try {
      const page = pageFromDecryptedText(ocrText, new Date(), tr("Распознанный скан"));
      const saved = await onCreatePage(page);
      toast(tr("Создана страница «{0}»", saved?.title || page.title), 'success');
    } catch (e) {
      toast(tr("Не удалось создать страницу: {0}", errorMessage(e)), 'error');
    }
  };

  const restoreEntry = async (entry: TrashEntry) => {
    try {
      const restored = restoredPageFromEntry(entry, pages);
      const saved = await onCreatePage(restored);
      onTrashChange(trashAfterRemove(trash, entry.id));
      toast(tr("Страница «{0}» восстановлена", saved?.title || restored.title || 'Без названия'), 'success');
    } catch (e) {
      toast(tr("Не удалось восстановить страницу: {0}", errorMessage(e)), 'error');
    }
  };

  const purgeOldTrash = () => {
    const next = trashAfterPurge(trash, new Date());
    const removed = trash.length - next.length;
    onTrashChange(next);
    setConfirmTrashId(null);
    toast(
      removed > 0 ? tr("Удалено старых записей корзины: {0}", removed) : tr("Записей старше 30 дней нет"),
      removed > 0 ? 'success' : 'info',
    );
  };

  const createFromCapture = async () => {
    const res = capturePageFromText(captureText, new Date());
    if (!res.page) {
      const message = res.capture.error ?? tr("Не удалось создать заметку");
      setCaptureError(message);
      toast(message, 'error');
      return;
    }
    try {
      await onCreatePage(res.page);
      setCaptureText('');
      setCaptureError(null);
      toast(tr("Заметка «{0}» создана", res.page.title), 'success');
    } catch (e) {
      const message = tr("Не удалось сохранить заметку: {0}", errorMessage(e));
      setCaptureError(message);
      toast(message, 'error');
    }
  };

  const runImport = async () => {
    const res = importTextToPage(importText, importTitle, new Date());
    if (!res.page) {
      const message = res.error ?? tr("Не удалось импортировать текст");
      setImportError(message);
      toast(message, 'error');
      return;
    }
    try {
      const saved = await onCreatePage(res.page);
      setImportText('');
      setImportTitle('');
      setImportError(null);
      toast(tr("Импортирована страница «{0}»", saved?.title || res.page.title), 'success');
    } catch (e) {
      const message = tr("Не удалось сохранить страницу: {0}", errorMessage(e));
      setImportError(message);
      toast(message, 'error');
    }
  };

  const downloadCurrentHtml = () => {
    if (!currentPage) return;
    const html = exportCurrentPageHtml(currentPage);
    downloadText(html, `${safeFileBase(currentPage.title)}.html`, 'text/html;charset=utf-8');
    toast(tr("HTML текущей страницы скачан"), 'success');
  };

  const downloadCurrentMd = () => {
    if (!currentPage) return;
    downloadPageMd(currentPage);
    toast(tr("Markdown текущей страницы скачан"), 'success');
  };

  const downloadVaultJson = () => {
    const bundle = exportVaultBundle(pages, new Date());
    downloadText(bundle.json, 'itsnotes-vault.json', 'application/json;charset=utf-8');
    toast(tr("JSON всего vault скачан"), 'success');
  };

  const downloadVaultHtml = () => {
    const bundle = exportVaultBundle(pages, new Date());
    downloadText(bundle.html, 'itsnotes-vault.html', 'text/html;charset=utf-8');
    toast(tr("HTML-документ всех страниц скачан"), 'success');
  };

  const downloadVaultMarkdownZip = () => {
    const bundle = exportVaultBundle(pages, new Date());
    downloadVaultZip(bundle.markdownZip, 'itsnotes-markdown.zip');
    toast(tr("Markdown-архив (ZIP) скачан"), 'success');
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
      const message = res.error ?? tr("Не удалось создать напоминание");
      setReminderError(message);
      toast(message, 'error');
      return;
    }
    onRemindersChange(addReminder(reminders, res.reminder));
    setReminderText('');
    setReminderDue('');
    setReminderPriority('');
    setReminderError(null);
    toast(tr("Напоминание добавлено"), 'success');
  };

  const downloadIcs = () => {
    if (!reminders.length) return;
    downloadText(buildIcs(reminders), 'itsnotes-reminders.ics', 'text/calendar;charset=utf-8');
    toast(tr("Календарь ICS скачан"), 'success');
  };

  const encryptCurrent = async () => {
    if (!currentPage) return;
    if (!cryptoPass) {
      toast(tr("Введите парольную фразу"), 'error');
      return;
    }
    setCryptoBusy(true);
    try {
      const envelope = await encryptPageEnvelope(currentPage, cryptoPass);
      setCryptoText(envelope);
      toast(tr("Страница зашифрована — конверт готов"), 'success');
    } catch (e) {
      toast(tr("Не удалось зашифровать: {0}", errorMessage(e)), 'error');
    } finally {
      setCryptoBusy(false);
    }
  };

  const decryptCurrent = async () => {
    if (!cryptoText.trim()) return;
    if (!cryptoPass) {
      toast(tr("Введите парольную фразу"), 'error');
      return;
    }
    setCryptoBusy(true);
    try {
      const plain = await decryptEnvelopeText(cryptoText, cryptoPass);
      setCryptoText(plain);
      toast(tr("Текст расшифрован"), 'success');
    } catch (e) {
      toast(tr("Не удалось расшифровать: {0}", errorMessage(e)), 'error');
    } finally {
      setCryptoBusy(false);
    }
  };

  const createPageFromCryptoText = async () => {
    try {
      const page = pageFromDecryptedText(cryptoText, new Date());
      const saved = await onCreatePage(page);
      toast(tr("Создана страница «{0}»", saved?.title || page.title), 'success');
    } catch (e) {
      toast(tr("Не удалось создать страницу: {0}", errorMessage(e)), 'error');
    }
  };

  const downloadPresentation = () => {
    if (!presentation) return;
    downloadText(presentation.html, presentation.filename, 'text/html;charset=utf-8');
    toast(tr("Презентация сохранена (слайдов: {0})", presentation.slides), 'success');
  };

  const cryptoIsEnvelope = cryptoText.trim().startsWith('itsnote1.');
  const bucketRows: Array<{ key: keyof typeof buckets; label: string }> = [
    { key: 'overdue', label: tr("Просрочено") },
    { key: 'today', label: tr("Сегодня") },
    { key: 'soon', label: tr("Скоро (7 дней)") },
    { key: 'later', label: tr("Позже") },
    { key: 'done', label: tr("Выполнено") },
  ];

  return (
    <div class="search-backdrop" onMouseDown={onClose}>
      <div
        ref={dialogRef}
        class="search dialog"
        tabIndex={-1}
        {...(dialogAria({ label: tr("Инструменты") }) as unknown as Record<string, unknown>)}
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
          <strong>{tr("Инструменты")}</strong>
          <button type="button" class="editor__link" onClick={onClose} aria-label={tr("Закрыть")}>
            {tr("Закрыть")} </button>
        </div>

        <div
          class="settings__row"
          role="group"
          aria-label={tr("Разделы инструментов")}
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
                {tr("Удалённые страницы хранятся в корзине и могут быть восстановлены. Записи старше 30 дней удаляются очисткой.")} </p>
              <div class="settings__row" style={{ flexWrap: 'wrap' }}>
                <span class="search__hint">{tr("Записей в корзине:")} {trash.length}</span>
                <span style={{ flex: '1 1 auto' }} />
                <button
                  type="button"
                  class="btn"
                  disabled={trash.length === 0}
                  onClick={purgeOldTrash}
                >
                  {tr("Очистить старые (30 дней)")} </button>
              </div>
              {trashList.length === 0 && (
                <p class="search__hint">{tr("Корзина пуста — удалённые страницы появятся здесь.")}</p>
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
                      <strong>{entry.title || tr("Без названия")}</strong>
                      <span class="search__hint">
                        {tr("удалено:")} {formatReminderTime(entry.deletedAt) || entry.deletedAt}
                      </span>
                      <span style={{ flex: '1 1 auto' }} />
                      <button
                        type="button"
                        class="sketch__btn"
                        onClick={() => void restoreEntry(entry)}
                      >
                        {tr("Восстановить")} </button>
                      {confirmTrashId === entry.id ? (
                        <>
                          <button
                            type="button"
                            class="sketch__btn"
                            style={{ color: 'var(--ws-danger, #c33)' }}
                            onClick={() => {
                              onTrashChange(trashAfterRemove(trash, entry.id));
                              setConfirmTrashId(null);
                              toast(tr("Запись удалена из корзины навсегда"), 'info');
                            }}
                          >
                            {tr("Точно удалить?")} </button>
                          <button
                            type="button"
                            class="sketch__btn"
                            onClick={() => setConfirmTrashId(null)}
                          >
                            {tr("Отмена")} </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          class="sketch__btn"
                          onClick={() => setConfirmTrashId(entry.id)}
                        >
                          {tr("Удалить навсегда")} </button>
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
                {tr("Первая строка — заголовок. Токены:")} <code>{tr("#тег")}</code>, <code>{tr("@завтра 10:00")}</code>,{' '}
                <code>!high</code>, <code>{tr("//Раздел")}</code>{tr(". Следующие строки станут блоками заметки.")} </p>
              <label class="settings__field">
                <span>{tr("Текст быстрого захвата")}</span>
                <textarea
                  rows={5}
                  value={captureText}
                  spellcheck={false}
                  placeholder={tr("Купить молоко @завтра #дом !med\n- [ ] Хлеб\n- [ ] Молоко")}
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
                  {tr("Создать заметку")} </button>
                <button
                  type="button"
                  class="btn"
                  disabled={!captureText}
                  onClick={() => {
                    setCaptureText('');
                    setCaptureError(null);
                  }}
                >
                  {tr("Очистить")} </button>
              </div>
            </div>
          )}

          {tab === 'import' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <strong>{tr("Импорт Markdown / текста в новую страницу")}</strong>
                <label class="settings__field">
                  <span>{tr("Название страницы (необязательно)")}</span>
                  <input
                    type="text"
                    value={importTitle}
                    placeholder={tr("Например: Импорт из Obsidian")}
                    onInput={(e) => {
                      setImportTitle(e.currentTarget.value);
                      setImportError(null);
                    }}
                  />
                </label>
                <label class="settings__field">
                  <span>{tr("Текст заметки (Markdown или обычный текст)")}</span>
                  <textarea
                    rows={6}
                    value={importText}
                    spellcheck={false}
                    placeholder={tr("# Заголовок\n\nТекст заметки…\n\n- [ ] Задача")}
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
                    {tr("Импортировать в страницу")} </button>
                </div>
              </div>

              <hr style={{ border: 'none', borderTop: '1px solid var(--hn-border, #ddd)', margin: 0 }} />

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <strong>{tr("Экспорт")}</strong>
                <div class="settings__row" style={{ flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    class="btn"
                    disabled={!currentPage}
                    onClick={downloadCurrentHtml}
                  >
                    {tr("Текущая страница → HTML")} </button>
                  <button
                    type="button"
                    class="btn"
                    disabled={!currentPage}
                    onClick={downloadCurrentMd}
                  >
                    {tr("Текущая страница → .md")} </button>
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
                  <p class="search__hint">{tr("Откройте страницу в редакторе, чтобы экспортировать её.")}</p>
                )}
              </div>
            </div>
          )}

          {tab === 'reminders' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <p class="search__hint">
                  {tr("Напоминание привязывается к текущей странице:")}{' '}
                  {currentPage ? (
                    <strong>«{currentPage.title || tr("Без названия")}»</strong>
                  ) : (
                    tr("страница не открыта (напоминание будет без привязки)")
                  )}
                  {tr(". Срок: «завтра 10:00», «2027-02-01», «через 3 дня», «16:30».")} </p>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 180px 130px', gap: '8px' }}>
                  <label class="settings__field" style={FIELD_STYLE}>
                    <span>{tr("Текст")}</span>
                    <input
                      type="text"
                      value={reminderText}
                      placeholder={tr("Позвонить маме")}
                      onInput={(e) => {
                        setReminderText(e.currentTarget.value);
                        setReminderError(null);
                      }}
                    />
                  </label>
                  <label class="settings__field" style={FIELD_STYLE}>
                    <span>{tr("Когда")}</span>
                    <input
                      type="text"
                      value={reminderDue}
                      placeholder={tr("завтра 10:00")}
                      onInput={(e) => {
                        setReminderDue(e.currentTarget.value);
                        setReminderError(null);
                      }}
                    />
                  </label>
                  <label class="settings__field" style={FIELD_STYLE}>
                    <span>{tr("Приоритет")}</span>
                    <select
                      value={reminderPriority}
                      onChange={(e) =>
                        setReminderPriority(e.currentTarget.value as '' | ReminderPriority)
                      }
                    >
                      <option value="">—</option>
                      <option value="high">{tr("Высокий")}</option>
                      <option value="med">{tr("Средний")}</option>
                      <option value="low">{tr("Низкий")}</option>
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
                    {tr("Добавить напоминание")} </button>
                  <button
                    type="button"
                    class="btn"
                    disabled={reminders.length === 0}
                    onClick={downloadIcs}
                  >
                    {tr("Скачать ICS")} </button>
                  <span class="search__hint">{tr("всего:")} {reminders.length}</span>
                </div>
              </div>

              {reminders.length === 0 && (
                <p class="search__hint">{tr("Напоминаний пока нет — добавьте первое выше.")}</p>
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
                              aria-label={tr("Выполнено")}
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
                                {r.priority === 'high' ? tr("важно") : r.priority === 'med' ? tr("средне") : tr("низко")}
                              </span>
                            )}
                            <span class="search__hint">
                              {formatReminderTime(r.remindAt ?? r.due)}
                              {linked ? ` · ${linked.title || tr("Без названия")}` : ''}
                            </span>
                            {linked && onOpenPage && (
                              <button
                                type="button"
                                class="sketch__btn"
                                onClick={() => onOpenPage(r.pageId)}
                              >
                                {tr("Открыть")} </button>
                            )}
                            <button
                              type="button"
                              class="sketch__btn"
                              onClick={() => {
                                onRemindersChange(removeReminder(reminders, r.id));
                                toast(tr("Напоминание удалено"), 'info');
                              }}
                            >
                              {tr("Удалить")} </button>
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
                {tr("Страница шифруется парольной фразой (PBKDF2 + AES-256-GCM). Конверт")}{' '}
                <code>itsnote1.…</code> {tr("можно сохранить в файл, а затем расшифровать и открыть как новую страницу. Шифрование может занять пару секунд.")} </p>
              <label class="settings__field">
                <span>{tr("Парольная фраза")}</span>
                <input
                  type="password"
                  value={cryptoPass}
                  autoComplete="off"
                  placeholder={tr("Введите пароль")}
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
                  {cryptoBusy ? tr("Обработка…") : tr("Зашифровать текущую страницу")}
                </button>
                <button
                  type="button"
                  class="btn"
                  disabled={!cryptoText.trim() || !cryptoPass || cryptoBusy}
                  onClick={() => void decryptCurrent()}
                >
                  {tr("Расшифровать текст")} </button>
              </div>
              {!currentPage && (
                <p class="search__hint">
                  {tr("Чтобы зашифровать, откройте страницу в редакторе. Расшифровать конверт можно и без открытой страницы.")} </p>
              )}
              <label class="settings__field">
                <span>{tr("Конверт itsnote1… или расшифрованный текст")}</span>
                <textarea
                  rows={7}
                  value={cryptoText}
                  spellcheck={false}
                  placeholder={tr("Вставьте конверт itsnote1.… сюда")}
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
                    toast(tr("Файл .itsnote скачан"), 'success');
                  }}
                >
                  {tr("Скачать .itsnote")} </button>
                <button
                  type="button"
                  class="btn"
                  disabled={!cryptoText.trim() || cryptoIsEnvelope}
                  onClick={() => void createPageFromCryptoText()}
                >
                  {tr("Создать страницу из текста")} </button>
              </div>
            </div>
          )}

          {tab === 'cards' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <p class="search__hint">
                {tr("Колода хранится локально. Оценка 0–5 планирует следующий показ по SM-2: «Не помню», «Трудно», «Хорошо», «Легко».")} </p>
              <div class="settings__row" style={{ flexWrap: 'wrap', gap: '12px' }}>
                <span>{tr("Всего:")} <strong>{deck.stats.total}</strong></span>
                <span>{tr("К повторению:")} <strong>{deck.stats.due}</strong></span>
                <span>{tr("В изучении:")} <strong>{deck.stats.learning}</strong></span>
                <span>{tr("Освоено:")} <strong>{deck.stats.mature}</strong></span>
              </div>

              {deck.due[0] ? (
                <div
                  style={{
                    border: '1px solid var(--hn-border, #ddd)',
                    borderRadius: '8px',
                    padding: '12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <span class="search__hint">
                    {tr("К повторению сейчас:")} {deck.due.length}
                  </span>
                  <strong>{deck.due[0].question}</strong>
                  {cardReveal ? (
                    <>
                      <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{deck.due[0].answer}</p>
                      <div class="settings__row" style={{ flexWrap: 'wrap' }}>
                        <button type="button" class="sketch__btn" onClick={() => reviewCurrent(0)}>
                          {tr("Не помню")} </button>
                        <button type="button" class="sketch__btn" onClick={() => reviewCurrent(3)}>
                          {tr("Трудно")} </button>
                        <button type="button" class="btn btn--primary" onClick={() => reviewCurrent(4)}>
                          {tr("Хорошо")} </button>
                        <button type="button" class="sketch__btn" onClick={() => reviewCurrent(5)}>
                          {tr("Легко")} </button>
                      </div>
                    </>
                  ) : (
                    <div class="settings__row">
                      <button type="button" class="btn btn--primary" onClick={() => setCardReveal(true)}>
                        {tr("Показать ответ")} </button>
                    </div>
                  )}
                </div>
              ) : (
                <p class="search__hint">{tr("Нет карточек к повторению — загляните позже.")}</p>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '8px' }}>
                <label class="settings__field">
                  <span>{tr("Вопрос новой карточки")}</span>
                  <input
                    type="text"
                    value={cardQuestion}
                    placeholder="Q: …"
                    onInput={(e) => setCardQuestion(e.currentTarget.value)}
                  />
                </label>
                <label class="settings__field">
                  <span>{tr("Ответ новой карточки")}</span>
                  <input
                    type="text"
                    value={cardAnswer}
                    placeholder="A: …"
                    onInput={(e) => setCardAnswer(e.currentTarget.value)}
                  />
                </label>
              </div>
              <div class="settings__row">
                <button
                  type="button"
                  class="btn btn--primary"
                  disabled={!cardQuestion.trim() || !cardAnswer.trim()}
                  onClick={addCard}
                >
                  {tr("Добавить карточку")} </button>
              </div>

              <label class="settings__field">
                <span>{tr("Импорт карточек: Q: вопрос, A: ответ; несколько через пустую строку или ---")}</span>
                <textarea
                  rows={4}
                  value={cardImport}
                  spellcheck={false}
                  placeholder={'Q: 2 + 2 = ?\nA: 4\n\nQ: Capital of France?\nA: Paris'}
                  onInput={(e) => setCardImport(e.currentTarget.value)}
                />
              </label>
              <div class="settings__row">
                <button
                  type="button"
                  class="btn"
                  disabled={!cardImport.trim()}
                  onClick={importCards}
                >
                  {tr("Импортировать карточки")} </button>
              </div>

              {cardError && (
                <p class="search__hint" style={{ color: 'var(--ws-danger, #c33)' }}>
                  {cardError}
                </p>
              )}

              {cards.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {cards.map((c) => (
                    <div
                      key={c.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        borderTop: '1px solid var(--hn-border, #eee)',
                        paddingTop: '6px',
                      }}
                    >
                      <span
                        style={{
                          flex: '1 1 auto',
                          minWidth: 0,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                        title={c.question}
                      >
                        {c.question}
                      </span>
                      <span class="search__hint">
                        {tr("повтор:")} {c.due.slice(0, 10)}
                      </span>
                      <button
                        type="button"
                        class="sketch__btn"
                        onClick={() => updateCards(removeCardFromDeck(cards, c.id))}
                      >
                        {tr("Удалить")} </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'cards' && (
            <div class="settings__row" style={{ flexWrap: 'wrap', marginTop: '8px' }}>
              <label class="settings__field">
                <span>{tr("Источник карточек")}</span>
                <select value={cardSourceId} onChange={(e) => setCardSourceId(e.currentTarget.value)}>
                  {pages.map((p) => (
                    <option key={p.id} value={p.id}>{p.title || tr("Без названия")}</option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                class="btn"
                disabled={cardAiBusy || pages.length === 0}
                onClick={() => void generateCards()}
              >
                {cardAiBusy ? tr("Генерация…") : tr("Сгенерировать карточки из заметок (ИИ)")} </button>
            </div>
          )}

          {tab === 'ask' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <p class="search__hint">
                {tr("Поиск по всем страницам (BM25). Если ИИ настроен, ответ строится по найденным фрагментам с цитатами; иначе показывается офлайн-выжимка. Клик по источнику открывает страницу.")} </p>
              <label class="settings__field">
                <span>{tr("Вопрос по заметкам")}</span>
                <input
                  type="text"
                  value={askQuery}
                  placeholder={tr("Например: что я решил по проекту?")}
                  onInput={(e) => setAskQuery(e.currentTarget.value)}
                />
              </label>
              <div class="settings__row">
                <button
                  type="button"
                  class="btn btn--primary"
                  disabled={!askQuery.trim() || askBusy}
                  onClick={() => void runAsk()}
                >
                  {askBusy ? tr("Поиск…") : tr("Найти ответ")} </button>
              </div>
              {askError && <p class="search__hint" style={{ color: 'var(--ws-danger, #c33)' }}>{askError}</p>}
              {askAnswer && (
                <>
                  <div style={{ border: '1px solid var(--hn-border, #ddd)', borderRadius: '8px', padding: '10px 12px' }}>
                    <strong>{askUsedAi ? tr("Ответ ИИ с цитатами") : tr("Офлайн-выжимка из заметок")}</strong>
                    <p style={{ margin: '8px 0 0', whiteSpace: 'pre-wrap' }}>{askAnswer}</p>
                  </div>
                  {askHits.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <strong>{tr("Источники")}</strong>
                      {askHits.map((h, i) => (
                        <button
                          type="button"
                          key={h.chunk.id}
                          class="btn"
                          style={{ textAlign: 'left', display: 'flex', flexDirection: 'column', gap: '4px' }}
                          onClick={() => openHit(h)}
                        >
                          <span>[{i + 1}] {h.pageTitle || tr("Без названия")}</span>
                          <span class="search__hint" style={{ whiteSpace: 'normal' }}>{h.chunk.text.slice(0, 180)}…</span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {tab === 'ocr' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <p class="search__hint">
                {tr("Загрузите скан или фото рукописи. Распознавание работает через настроенную vision-модель ИИ (OpenAI-совместимый endpoint).")} </p>
              <label class="settings__field">
                <span>{tr("Файл изображения")}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const f = e.currentTarget.files?.[0];
                    if (!f) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      setOcrDataUrl(String(reader.result ?? ''));
                      setOcrText('');
                      setOcrError(null);
                    };
                    reader.readAsDataURL(f);
                  }}
                />
              </label>
              <div class="settings__row" style={{ flexWrap: 'wrap' }}>
                <label class="settings__field">
                  <span>{tr("Режим")}</span>
                  <select value={ocrMode} onChange={(e) => setOcrMode(e.currentTarget.value as OcrMode)}>
                    <option value="print">{tr("Печатный текст")}</option>
                    <option value="handwriting">{tr("Рукописный текст")}</option>
                  </select>
                </label>
                <label class="settings__field">
                  <span>{tr("Язык")}</span>
                  <input type="text" value={ocrLanguage} onInput={(e) => setOcrLanguage(e.currentTarget.value)} />
                </label>
              </div>
              {ocrDataUrl && (
                <img src={ocrDataUrl} alt={tr("Предпросмотр скана")} style={{ maxWidth: '100%', maxHeight: '220px', objectFit: 'contain', borderRadius: '8px' }} />
              )}
              <div class="settings__row">
                <button type="button" class="btn btn--primary" disabled={!ocrDataUrl || ocrBusy} onClick={() => void runOcr()}>
                  {ocrBusy ? tr("Распознавание…") : tr("Распознать текст")} </button>
                {ocrText && (
                  <button type="button" class="btn" onClick={() => void copyText(ocrText)}>
                    {tr("Скопировать текст")} </button>
                )}
              </div>
              {ocrError && <p class="search__hint" style={{ color: 'var(--ws-danger, #c33)' }}>{ocrError}</p>}
              <label class="settings__field">
                <span>{tr("Распознанный текст")}</span>
                <textarea rows={7} value={ocrText} onInput={(e) => setOcrText(e.currentTarget.value)} />
              </label>
              <div class="settings__row">
                <button type="button" class="btn" disabled={!ocrText.trim()} onClick={() => void createPageFromOcr()}>
                  {tr("Создать страницу из текста")} </button>
              </div>
            </div>
          )}

          {tab === 'mcp' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <p class="search__hint">
                {tr("Локальный stdio MCP-сервер даёт агентам доступ к vault: поиск, чтение страниц, обратные ссылки, теги и предложение правок (propose_edit) без записи на диск. Укажите путь к папке vault в аргументе --vault.")} </p>
              <label class="settings__field">
                <span>{tr("Запуск вручную")}</span>
                <textarea readOnly rows={2} value={tr('node dist/mcp-server.mjs --vault "<путь к папке vault>"')} />
              </label>
              <label class="settings__field">
                <span>{tr("Пример конфигурации MCP-клиента")}</span>
                <textarea
                  readOnly
                  rows={8}
                  value={tr('{\n  "mcpServers": {\n    "itsnotes": {\n      "command": "node",\n      "args": ["dist/mcp-server.mjs", "--vault", "<путь к папке vault>"]\n    }\n  }\n}')}
                />
              </label>
              <div class="settings__row">
                <button
                  type="button"
                  class="btn"
                  onClick={() => void copyText(tr('node dist/mcp-server.mjs --vault "<путь к папке vault>"'))}
                >
                  {tr("Скопировать команду")} </button>
              </div>
              <p class="search__hint">
                {tr("Сервер только читает заметки; propose_edit возвращает предложение и не изменяет файлы.")} </p>
            </div>
          )}

          {tab === 'present' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {!currentPage || !presentation ? (
                <p class="search__hint">
                  {tr("Откройте страницу в редакторе — презентация собирается из её заголовков h1/h2, разделителей и блоков.")} </p>
              ) : (
                <>
                  <p class="search__hint">
                    {tr("Страница")} <strong>«{currentPage.title || tr("Без названия")}»</strong> {tr("будет разбита на слайды по заголовкам h1/h2 и разделителям. Блоки-callout с подписью «notes»/«Заметки» или текстом «Заметки: …» станут заметками спикера.")} </p>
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
                      {tr("Слайдов:")} <strong>{presentation.slides}</strong>
                    </span>
                    <span>
                      {tr("Блоков:")} <strong>{presentation.stats.blocks}</strong>
                    </span>
                    <span>
                      {tr("Слов:")} <strong>{presentation.stats.words}</strong>
                    </span>
                    <span>
                      {tr("Длительность: ~")}<strong>{presentation.stats.estimatedMinutes} {tr("мин")}</strong>
                    </span>
                    {presentation.stats.slidesWithNotes > 0 && (
                      <span>
                        {tr("С заметками:")} <strong>{presentation.stats.slidesWithNotes}</strong>
                      </span>
                    )}
                  </div>
                  <div class="settings__row">
                    <button type="button" class="btn btn--primary" onClick={downloadPresentation}>
                      {tr("Скачать презентацию (HTML)")} </button>
                  </div>
                  <p class="search__hint">
                    {tr("Файл:")} <code>{presentation.filename}</code> {tr("— открывается в браузере, листается стрелками и печатается по слайду на страницу.")} </p>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
