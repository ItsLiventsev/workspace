import { tr } from '../core/i18n';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Page } from '../core/types';
import { parseMarkdown } from '../core/md';
import {
  AI_ACTIONS,
  DEFAULT_SYSTEM_PROMPT,
  buildMessages,
  isAiConfigured,
  runChatStream,
  type AiActionId,
  type AiSettings,
  type ChatMessage as ApiChatMessage,
} from '../core/ai';
import {
  acceptAllEdits,
  acceptEdit,
  applyUndoOnStack,
  applyUndoRecord,
  createChatStore,
  createReviewQueue,
  createUndoRecord,
  createUndoStack,
  parseProposedEdits,
  pushUndo,
  rejectEdit,
  type ChatMessage as ChatEntry,
  type ChatStore,
  type ProposedEdit,
  type ReviewQueue,
  type UndoStack,
} from '../core/aiEdit';
import { AiReviewPanel } from './AiReviewPanel';
import type { AIPlugin } from '../core/aiPlugins';
import { aiPluginsForPoint, aiPluginVariables, runAiPluginWithChat } from './app/aiPluginsUi';

export interface AiPluginRequest {
  pluginId: string;
  nonce: number;
}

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
  /**
   * Необязательный обработчик полной замены страницы (кнопка «Заменить страницу»).
   * Если не задан, используется onApply. Точечные правки Review всегда идут через onApply.
   */
  onReplace?: (next: Page) => void;
  /** Необязательный ключ истории чата (по умолчанию — id страницы). */
  chatStorageKey?: string;
  /** AI-плагины: плагины с uiHook.point === 'ai-action' показываются кнопками. */
  plugins?: AIPlugin[];
  /** Запрос на запуск AI-плагина из палитры/меню (nonce защищает от повтора). */
  pluginRequest?: AiPluginRequest | null;
  /** Вызывается после обработки pluginRequest, чтобы приложение сбросило запрос. */
  onPluginRequestHandled?: () => void;
}

type ChatMode = 'write' | 'review';

interface ReviewState {
  messageId: string | null;
  queue: ReviewQueue;
  errors: string[];
  error: string | null;
  undoStack: UndoStack<Page>;
  /** Страница до первой принятой правки текущей сессии ревью (для одного undo). */
  baseline: Page | null;
  page: Page;
}

const CHAT_STORAGE_PREFIX = 'itsnotes.ai.chat.';
/** Хранилища чата в памяти на время жизни страницы (переживают перемонтирование панели). */
const chatStores = new Map<string, ChatStore>();

function chatKey(pageId: string, custom?: string): string {
  return custom && custom.trim() ? custom.trim() : pageId || 'default';
}

function loadChatJson(key: string): string | null {
  try {
    if (typeof sessionStorage !== 'undefined') return sessionStorage.getItem(CHAT_STORAGE_PREFIX + key);
  } catch {
    /* хранилище недоступно */
  }
  return null;
}

function getChatStore(pageId: string, custom?: string): ChatStore {
  const key = chatKey(pageId, custom);
  let store = chatStores.get(key);
  if (!store) {
    store = createChatStore(100);
    const saved = loadChatJson(key);
    if (saved) store.load(saved);
    chatStores.set(key, store);
  }
  return store;
}

function saveChatStore(pageId: string, store: ChatStore, custom?: string): void {
  const key = chatKey(pageId, custom);
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(CHAT_STORAGE_PREFIX + key, store.save());
    }
  } catch {
    /* хранилище переполнено или недоступно */
  }
}

function pageText(page: Page): string {
  const lines = page.blocks.map((b) => (b.text ?? '').trim()).filter(Boolean);
  return [page.title, '', ...lines].join('\n').trim();
}

function pageContextText(page: Page, textOverride?: string): string {
  if (textOverride && textOverride.trim()) {
    return tr("Текст выбранного блока:\n{0}", textOverride.trim());
  }
  const blocks = (page.blocks ?? []).map(
    (b) => `- [${b.id}] (${b.type}): ${(b.text ?? '').replace(/\n/g, ' ')}`,
  );
  return tr("Заголовок: {0}\nБлоки страницы:\n{1}", page.title || 'Без названия', blocks.length ? blocks.join('\n') : '(блоков нет)');
}

function chatSystemPrompt(ai: AiSettings, mode: ChatMode, page: Page, textOverride?: string): string {
  const base = ai.systemPrompt?.trim() ? ai.systemPrompt : DEFAULT_SYSTEM_PROMPT;
  const ctx = pageContextText(page, textOverride);
  if (mode === 'review') {
    return (
      `${base}\n\n` +
      tr("Режим Review: предложи точечные правки заметки по протоколу propose_edit. ") +
      tr("Верни ТОЛЬКО JSON-массив правок, без пояснений вокруг:\n") +
      tr("- замена фрагмента: {\"blockId\":\"<id>\",\"find\":\"точный фрагмент\",\"replace\":\"новый текст\"};\n") +
      tr("- замена блока: {\"type\":\"replace\",\"blockId\":\"<id>\",\"text\":\"новый текст\"};\n") +
      tr("- вставка после блока: {\"type\":\"insert\",\"blockId\":\"<id или end>\",\"text\":\"текст\"};\n") +
      tr("- удаление блока: {\"type\":\"delete\",\"blockId\":\"<id>\"}.\n") +
      tr("Используй только id блоков из контекста; find должен точно встречаться в тексте блока; ") +
      tr("replace — строка (пустая удаляет фрагмент).\n\n") +
      ctx
    );
  }
  return (
    `${base}\n\n` +
    tr("Контекст текущей заметки (используй для ответа, не пересказывай целиком):\n{0}", ctx)
  );
}

const PANEL_CSS = `
.ai-chat {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 8px 0 10px;
}
.ai-chat__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.ai-chat__title { font-weight: 600; font-size: 13px; }
.ai-chat__modes {
  display: inline-flex;
  border: 1px solid var(--hn-line);
  border-radius: 999px;
  overflow: hidden;
  background: var(--hn-bg);
}
.ai-chat__mode {
  border: 0;
  background: transparent;
  color: var(--hn-muted);
  font: inherit;
  font-size: 11.5px;
  padding: 2px 9px;
  cursor: pointer;
}
.ai-chat__mode.is-active { background: var(--ws-accent); color: #fff; }
.ai-chat__hint { font-size: 11.5px; color: var(--hn-muted); }
.ai-chat__scroll {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 260px;
  overflow-y: auto;
  padding: 5px;
  border: 1px solid var(--hn-line);
  border-radius: var(--hn-r-sm);
  background: var(--hn-bg);
}
.ai-chat__empty { font-size: 12px; color: var(--hn-muted); padding: 4px 2px; }
.ai-chat__msg { display: flex; flex-direction: column; gap: 3px; align-items: flex-start; }
.ai-chat__msg--user { align-items: flex-end; }
.ai-chat__bubble {
  max-width: 92%;
  padding: 6px 9px;
  border-radius: 10px;
  border: 1px solid var(--hn-line);
  background: var(--hn-surface);
  color: var(--hn-ink);
  font-size: 12.5px;
  line-height: 1.45;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.ai-chat__msg--user .ai-chat__bubble { border-color: var(--ws-accent); }
.ai-chat__msg--system .ai-chat__bubble {
  width: 100%;
  max-width: 100%;
  border-style: dashed;
  background: transparent;
  color: var(--hn-muted);
  font-size: 11.5px;
}
.ai-chat__msg.is-streaming .ai-chat__bubble::after {
  content: '▍';
  opacity: 0.6;
  margin-left: 2px;
  animation: ai-chat-blink 1s steps(2) infinite;
}
@keyframes ai-chat-blink {
  50% { opacity: 0; }
}
.ai-chat__open-review {
  align-self: flex-start;
  font: inherit;
  font-size: 11.5px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--ws-accent);
  background: transparent;
  color: var(--ws-accent);
  cursor: pointer;
}
.ai-chat__input-row { display: flex; gap: 6px; align-items: flex-end; }
.ai-chat__input {
  flex: 1;
  min-width: 0;
  resize: vertical;
  min-height: 38px;
  max-height: 120px;
  border: 1px solid var(--hn-line);
  border-radius: var(--hn-r-sm);
  background: var(--hn-bg);
  color: var(--hn-ink);
  padding: 6px 8px;
  font: inherit;
  font-size: 12.5px;
  line-height: 1.4;
  outline: none;
}
.ai-chat__input:focus { border-color: var(--hn-control-line, var(--ws-accent)); }
.ai-chat__tools { display: flex; justify-content: flex-end; }
.ai-chat__tools button:disabled { opacity: 0.5; cursor: default; }
.ai-chat__divider { border: 0; border-top: 1px solid var(--hn-line); margin: 8px 0; }
.ai-plugins { margin: 6px 0 2px; }
.ai-plugins__title {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--hn-muted);
  margin-bottom: 4px;
}
`;

export function AiPanel({
  open,
  ai,
  page,
  textOverride,
  embedded,
  onClose,
  onApply,
  onOpenSettings,
  onReplace,
  chatStorageKey,
  plugins,
  pluginRequest,
  onPluginRequestHandled,
}: AiPanelProps) {
  const [busy, setBusy] = useState(false);
  const [actionId, setActionId] = useState<AiActionId | null>(null);
  const [pluginId, setPluginId] = useState<string | null>(null);
  const [result, setResult] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [mode, setMode] = useState<ChatMode>('write');
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);

  const [workingPage, setWorkingPage] = useState<Page>(page);
  const [review, setReview] = useState<ReviewState | null>(null);

  const actionAbortRef = useRef<AbortController | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const pageIdRef = useRef(page.id);
  pageIdRef.current = page.id;
  const runPluginRef = useRef<(plugin: AIPlugin) => Promise<void>>(async () => {});
  const lastPluginRequestRef = useRef(0);

  // Esc закрывает модальную панель ИИ (в доке панель закрывает общий обработчик).
  useEffect(() => {
    if (embedded || !open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [embedded, open, onClose]);

  // Отмена запросов при размонтировании панели (например, при переключении вкладки дока).
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      actionAbortRef.current?.abort();
      chatAbortRef.current?.abort();
    };
  }, []);

  // Сброс состояния быстрых действий при открытии/смене источника.
  useEffect(() => {
    if (open) {
      actionAbortRef.current?.abort();
      actionAbortRef.current = null;
      setBusy(false);
      setActionId(null);
      setPluginId(null);
      setResult('');
      setError(null);
      setCopied(false);
    }
  }, [open, textOverride]);

  // Запрос на запуск AI-плагина из палитры/меню: срабатывает один раз на nonce.
  useEffect(() => {
    if (!open || !pluginRequest) return;
    if (lastPluginRequestRef.current === pluginRequest.nonce) return;
    lastPluginRequestRef.current = pluginRequest.nonce;
    const plugin = (plugins ?? []).find((p) => p.id === pluginRequest.pluginId);
    if (plugin) void runPluginRef.current(plugin);
    onPluginRequestHandled?.();
  }, [open, pluginRequest, plugins, onPluginRequestHandled]);

  // Смена страницы: загружаем её историю чата, сбрасываем ревью и активные запросы.
  useEffect(() => {
    actionAbortRef.current?.abort();
    chatAbortRef.current?.abort();
    actionAbortRef.current = null;
    chatAbortRef.current = null;
    setBusy(false);
    setActionId(null);
    setPluginId(null);
    setResult('');
    setError(null);
    setCopied(false);
    setSending(false);
    setStreamingId(null);
    setChatError(null);
    setInput('');
    setReview(null);
    setWorkingPage(page);
    const store = getChatStore(page.id, chatStorageKey);
    setMessages(store.list());
    // page намеренно не в зависимостях: синхронизация при правках — отдельным эффектом.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page.id, chatStorageKey]);

  // Вне активного ревью рабочая страница следует за пропсом page.
  useEffect(() => {
    if (!review) setWorkingPage(page);
  }, [page, review]);

  if (!open) return null;

  const configured = isAiConfigured(ai);
  const activePage = review ? review.page : workingPage;

  const stopAction = () => {
    actionAbortRef.current?.abort();
  };

  const stopChat = () => {
    chatAbortRef.current?.abort();
  };

  const run = async (id: AiActionId) => {
    if (!configured) {
      setError(tr("ИИ не включён или не настроен — откройте настройки."));
      return;
    }
    const text = textOverride && textOverride.trim() ? textOverride.trim() : pageText(page);
    if (!text) {
      setError(tr("Страница пуста — нечего обрабатывать."));
      return;
    }
    setActionId(id);
    setBusy(true);
    setError(null);
    setResult('');
    setCopied(false);
    const ctrl = new AbortController();
    actionAbortRef.current = ctrl;
    try {
      const apiMessages = buildMessages(id, text, { systemPrompt: ai.systemPrompt });
      const res = await runChatStream(ai, apiMessages, {
        signal: ctrl.signal,
        onDelta: (_delta, full) => {
          if (mountedRef.current) setResult(full);
        },
      });
      if (res.ok) {
        if (mountedRef.current) setResult(res.content);
      } else if (res.error === tr("Запрос отменён") && res.content) {
        if (mountedRef.current) {
          setResult(res.content);
          setError(tr("Запрос отменён"));
        }
      } else if (mountedRef.current) {
        setError(res.error || tr("Ошибка запроса"));
      }
    } catch (e) {
      if (mountedRef.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (actionAbortRef.current === ctrl) actionAbortRef.current = null;
      if (mountedRef.current) setBusy(false);
    }
  };

  const runPlugin = async (plugin: AIPlugin) => {
    if (!configured) {
      setError(tr("ИИ не включён или не настроен — откройте настройки."));
      return;
    }
    const text = textOverride && textOverride.trim() ? textOverride.trim() : pageText(page);
    if (!text) {
      setError(tr("Страница пуста — нечего обрабатывать."));
      return;
    }
    setPluginId(plugin.id);
    setActionId(null);
    setBusy(true);
    setError(null);
    setResult('');
    setCopied(false);
    const ctrl = new AbortController();
    actionAbortRef.current = ctrl;
    try {
      const res = await runAiPluginWithChat(
        plugin,
        ai,
        { variables: aiPluginVariables(text, page.title || '') },
        { signal: ctrl.signal },
      );
      if (mountedRef.current) {
        if (res.ok) setResult(res.text);
        else if (res.error !== tr("Запрос отменён")) setError(res.error || tr("Ошибка запроса"));
      }
    } catch (e) {
      if (mountedRef.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (actionAbortRef.current === ctrl) actionAbortRef.current = null;
      if (mountedRef.current) setBusy(false);
    }
  };

  runPluginRef.current = runPlugin;

  const applyActionResult = (applyMode: 'append' | 'replace') => {
    const parsed = parseMarkdown(result);
    if (!parsed.length) {
      setError(tr("Пустой ответ — нечего вставлять."));
      return;
    }
    const next: Page =
      applyMode === 'replace'
        ? { ...page, blocks: parsed }
        : { ...page, blocks: [...page.blocks, ...parsed] };
    if (applyMode === 'replace' && onReplace) onReplace(next);
    else onApply(next);
    onClose();
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(result);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError(tr("Не удалось скопировать в буфер обмена."));
    }
  };

  const syncMessagePending = (messageId: string | null, queue: ReviewQueue, pageId: string): void => {
    if (!messageId) return;
    const store = getChatStore(pageId, chatStorageKey);
    const pending: ProposedEdit[] = queue.items
      .filter((it) => it.status === 'pending')
      .map((it) => it.edit);
    store.update(messageId, { pendingEdits: pending });
    saveChatStore(pageId, store, chatStorageKey);
    if (mountedRef.current && pageIdRef.current === pageId) setMessages(store.list());
  };

  const openReviewFromMessage = (msg: ChatEntry) => {
    if (!msg.pendingEdits || msg.pendingEdits.length === 0) return;
    const base = review ? review.page : workingPage;
    setReview({
      messageId: msg.id,
      queue: createReviewQueue(msg.pendingEdits),
      errors: [],
      error: null,
      undoStack: createUndoStack<Page>(10),
      baseline: null,
      page: base,
    });
    setChatError(null);
  };

  const send = async () => {
    const text = input.trim();
    if (!text || sending) return;
    if (!configured) {
      setChatError(tr("ИИ не включён или не настроен — откройте настройки."));
      return;
    }
    const pageId = page.id;
    setChatError(null);
    const store = getChatStore(pageId, chatStorageKey);
    const history = store
      .list()
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.text.trim())
      .slice(-16)
      .map((m) => ({ role: m.role, content: m.text }) as ApiChatMessage);
    const system = chatSystemPrompt(ai, mode, activePage, textOverride);
    const apiMessages: ApiChatMessage[] = [
      { role: 'system', content: system },
      ...history,
      { role: 'user', content: text },
    ];
    store.add({ role: 'user', text });
    const assistant = store.add({ role: 'assistant', text: '' });
    saveChatStore(pageId, store, chatStorageKey);
    if (mountedRef.current && pageIdRef.current === pageId) setMessages(store.list());
    setInput('');
    setSending(true);
    setStreamingId(assistant.id);

    const ctrl = new AbortController();
    chatAbortRef.current = ctrl;
    let streamed = '';
    try {
      const res = await runChatStream(ai, apiMessages, {
        signal: ctrl.signal,
        onDelta: (_delta, full) => {
          streamed = full;
          store.update(assistant.id, { text: full });
          if (mountedRef.current && pageIdRef.current === pageId) setMessages(store.list());
        },
      });
      if (res.ok) {
        const finalText = res.content || streamed;
        store.update(assistant.id, { text: finalText });
        if (mode === 'review') {
          const parsed = parseProposedEdits(finalText);
          if (parsed.edits.length > 0) {
            store.update(assistant.id, { text: finalText, pendingEdits: parsed.edits });
            if (mountedRef.current && pageIdRef.current === pageId) {
              setReview({
                messageId: assistant.id,
                queue: createReviewQueue(parsed.edits),
                errors: parsed.errors,
                error: null,
                undoStack: createUndoStack<Page>(10),
                baseline: null,
                page: activePage,
              });
            }
          } else if (mountedRef.current) {
            setChatError(parsed.errors[0] || tr("Модель не предложила правок в формате Review."));
          }
        }
      } else {
        const errText = res.error === tr("Запрос отменён") ? null : res.error || tr("Ошибка запроса");
        if (streamed.trim()) {
          store.update(assistant.id, { text: streamed });
        } else if (res.error === tr("Запрос отменён")) {
          store.update(assistant.id, { role: 'system', text: tr("Запрос отменён.") });
        } else {
          store.update(assistant.id, {
            role: 'system',
            text: tr("Ошибка: {0}", res.error || 'Ошибка запроса'),
          });
        }
        if (mountedRef.current) setChatError(errText);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      store.update(assistant.id, { role: 'system', text: tr("Ошибка: {0}", msg) });
      if (mountedRef.current) setChatError(msg);
    } finally {
      saveChatStore(pageId, store, chatStorageKey);
      if (chatAbortRef.current === ctrl) chatAbortRef.current = null;
      if (mountedRef.current) {
        if (pageIdRef.current === pageId) {
          setMessages(store.list());
          setSending(false);
          setStreamingId(null);
        }
      }
    }
  };

  const clearChat = () => {
    if (sending) return;
    const store = getChatStore(page.id, chatStorageKey);
    store.clear();
    saveChatStore(page.id, store, chatStorageKey);
    setMessages([]);
    setReview(null);
    setChatError(null);
  };

  // --- Ревью предложенных правок ---
  const handleAccept = (editId: string) => {
    const cur = review;
    if (!cur) return;
    const res = acceptEdit(cur.page, cur.queue, editId);
    if (!res.applied) {
      setReview({ ...cur, error: res.reason || tr("Правка не применилась.") });
      return;
    }
    let undoStack = cur.undoStack;
    let baseline = cur.baseline;
    if (!baseline) {
      baseline = cur.page;
      undoStack = pushUndo(undoStack, cur.page);
    }
    syncMessagePending(cur.messageId, res.queue, page.id);
    setWorkingPage(res.page);
    onApply(res.page);
    setReview({ ...cur, queue: res.queue, page: res.page, baseline, undoStack, error: null });
  };

  const handleReject = (editId: string) => {
    const cur = review;
    if (!cur) return;
    const queue = rejectEdit(cur.queue, editId);
    syncMessagePending(cur.messageId, queue, page.id);
    setReview({ ...cur, queue, error: null });
  };

  const handleAcceptAll = () => {
    const cur = review;
    if (!cur) return;
    const res = acceptAllEdits(cur.page, cur.queue);
    let undoStack = cur.undoStack;
    let baseline = cur.baseline;
    if (res.applied > 0) {
      if (!baseline) {
        baseline = cur.page;
        undoStack = pushUndo(undoStack, cur.page);
      }
      setWorkingPage(res.page);
      onApply(res.page);
    }
    syncMessagePending(cur.messageId, res.queue, page.id);
    const failText = res.failed.length
      ? res.failed.map((f) => f.reason).join('; ')
      : res.applied > 0
        ? null
        : cur.error || tr("Ни одна правка не применилась.");
    setReview({ ...cur, queue: res.queue, page: res.page, baseline, undoStack, error: failText });
  };

  const handleRejectAll = () => {
    const cur = review;
    if (!cur) return;
    let queue = cur.queue;
    for (const it of cur.queue.items) {
      if (it.status === 'pending') queue = rejectEdit(queue, it.id);
    }
    syncMessagePending(cur.messageId, queue, page.id);
    setReview({ ...cur, queue, error: null });
  };

  const handleUndo = () => {
    const cur = review;
    if (!cur) return;
    if (!cur.baseline) {
      setReview({ ...cur, error: tr("Нет применённых ИИ-правок для отмены.") });
      return;
    }
    const u = applyUndoOnStack(cur.undoStack, cur.page);
    if (!u.changed || !u.state) return;
    const restored = u.state;
    // Один undo на всю пачку принятых ИИ-правок.
    const rec = createUndoRecord(restored, cur.page, tr("ИИ-правка"));
    const target = applyUndoRecord(rec);
    const restoredQueue: ReviewQueue = {
      items: cur.queue.items.map((it) =>
        it.status === 'accepted' ? { ...it, status: 'pending' as const } : it,
      ),
    };
    syncMessagePending(cur.messageId, restoredQueue, page.id);
    setWorkingPage(target);
    onApply(target);
    setReview(null);
  };

  const handleCloseReview = () => {
    setReview(null);
  };

  const pluginActions = aiPluginsForPoint(plugins, 'ai-action');
  const activeLabel = actionId
    ? (AI_ACTIONS.find((a) => a.id === actionId)?.label ?? '')
    : pluginId
      ? ((plugins ?? []).find((p) => p.id === pluginId)?.uiHook?.label ||
        (plugins ?? []).find((p) => p.id === pluginId)?.name ||
        '')
      : '';

  const body = (
    <>
      <style>{PANEL_CSS}</style>
      <div class={embedded ? 'ai-panel__head' : 'history__head'}>
        <strong>{tr("ИИ-помощник")}</strong>
        {!embedded && (
          <button type="button" class="editor__link" onClick={onClose}>
            {tr("Закрыть")} </button>
        )}
      </div>

      {textOverride && textOverride.trim() ? (
        <div class="ai-hint">{tr("Источник: выбранный блок.")}</div>
      ) : null}

      {!configured && (
        <div class="ai-hint">
          {tr("ИИ ещё не включён или не настроен.")}{' '}
          <button type="button" class="editor__link" onClick={onOpenSettings}>
            {tr("Открыть настройки")} </button>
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

      {pluginActions.length > 0 && (
        <section class="ai-plugins" aria-label={tr("AI-плагины")}>
          <div class="ai-plugins__title">{tr("AI-плагины")}</div>
          <div class="ai-actions">
            {pluginActions.map((p) => (
              <button
                type="button"
                key={p.id}
                class="ai-action ai-plugin-action"
                data-ai-plugin={p.id}
                disabled={busy}
                title={p.description}
                onClick={() => void runPlugin(p)}
              >
                <span class="ai-action__label">{p.uiHook?.label || p.name}</span>
                <span class="ai-action__hint">{p.description}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {busy && (
        <div class="ai-status">
          {tr("Запрос к модели")}{activeLabel ? `: ${activeLabel}` : ''}…{' '}
          <button type="button" class="editor__link" onClick={stopAction}>
            {tr("Остановить")} </button>
        </div>
      )}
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
            <button type="button" class="btn btn--primary" onClick={() => applyActionResult('append')}>
              {tr("Вставить в конец")} </button>
            <button type="button" class="btn" onClick={() => applyActionResult('replace')}>
              {tr("Заменить страницу")} </button>
            <button type="button" class="btn" onClick={() => void copy()}>
              {copied ? tr("Скопировано") : tr("Копировать")}
            </button>
          </div>
        </>
      )}

      <hr class="ai-chat__divider" />

      <section class="ai-chat" aria-label={tr("Чат с ИИ")}>
        <div class="ai-chat__head">
          <span class="ai-chat__title">{tr("Чат с ИИ")}</span>
          <div class="ai-chat__modes" role="group" aria-label={tr("Режим ИИ")}>
            <button
              type="button"
              class={mode === 'write' ? 'ai-chat__mode is-active' : 'ai-chat__mode'}
              title={tr("Write: обычный ответ по заметке")}
              aria-pressed={mode === 'write'}
              onClick={() => setMode('write')}
            >
              Write
            </button>
            <button
              type="button"
              class={mode === 'review' ? 'ai-chat__mode is-active' : 'ai-chat__mode'}
              title={tr("Review: модель предложит правки с принятием по одной")}
              aria-pressed={mode === 'review'}
              onClick={() => setMode('review')}
            >
              Review
            </button>
          </div>
        </div>
        <div class="ai-chat__hint">
          {mode === 'review'
            ? tr("Review: правки придут списком — примите по одной или все, с одним undo.")
            : tr("Write: задайте вопрос по заметке.")}
        </div>

        <div class="ai-chat__scroll">
          {messages.length === 0 && (
            <div class="ai-chat__empty">
              {tr("История чата пуста. Спросите что-нибудь о заметке или попросите её улучшить.")} </div>
          )}
          {messages.map((m) => (
            <div
              key={m.id}
              class={`ai-chat__msg ai-chat__msg--${m.role}${streamingId === m.id ? ' is-streaming' : ''}`}
            >
              <div class="ai-chat__bubble">
                {m.text || (streamingId === m.id ? '…' : '')}
              </div>
              {m.pendingEdits && m.pendingEdits.length > 0 && (
                <button
                  type="button"
                  class="ai-chat__open-review"
                  onClick={() => openReviewFromMessage(m)}
                >
                  {tr("Разобрать правки (")}{m.pendingEdits.length})
                </button>
              )}
            </div>
          ))}
        </div>

        {review && (
          <AiReviewPanel
            queue={review.queue}
            errors={review.errors}
            error={review.error}
            busy={sending}
            canUndo={!!review.baseline}
            onAccept={handleAccept}
            onReject={handleReject}
            onAcceptAll={handleAcceptAll}
            onRejectAll={handleRejectAll}
            onUndo={handleUndo}
            onClose={handleCloseReview}
          />
        )}

        {chatError && <div class="ai-error">{chatError}</div>}

        <div class="ai-chat__input-row">
          <textarea
            class="ai-chat__input"
            rows={2}
            placeholder={tr("Вопрос или указание для ИИ… (Enter — отправить, Shift+Enter — новая строка)")}
            aria-label={tr("Сообщение для ИИ")}
            spellcheck={false}
            value={input}
            disabled={sending}
            onInput={(e) => setInput(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
          />
          {sending ? (
            <button type="button" class="btn" onClick={stopChat}>
              {tr("Остановить")} </button>
          ) : (
            <button
              type="button"
              class="btn btn--primary"
              disabled={!input.trim() || !configured}
              onClick={() => void send()}
            >
              {tr("Отправить")} </button>
          )}
        </div>
        <div class="ai-chat__tools">
          <button
            type="button"
            class="editor__link"
            disabled={sending || messages.length === 0}
            onClick={clearChat}
          >
            {tr("Очистить историю")} </button>
        </div>
      </section>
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
