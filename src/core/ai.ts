import { tr } from './i18n';
/**
 * ИИ-помощник itsnotes: запросы к OpenAI-совместимому API (OpenAI, OpenRouter,
 * локальная Ollama и произвольные эндпоинты) через обычный fetch.
 * Модуль не зависит от браузерных глобальных объектов на верхнем уровне и
 * подходит для запуска в Node (тесты).
 */

import { extractDelta, makeSseParser, type SseEvent } from './aiEdit';

export type AiProvider = 'openai' | 'openrouter' | 'ollama' | 'custom';

export interface AiSettings {
  enabled: boolean;
  provider: AiProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature?: number;
  maxTokens?: number;
  systemPrompt?: string;
}

/** Короткий системный промпт по умолчанию для приложения заметок. */
export const DEFAULT_SYSTEM_PROMPT =
  tr("Ты — встроенный ИИ-помощник приложения заметок itsnotes. Помогай работать с текстом заметок: ") +
  tr("сокращай, улучшай, дополняй и структурируй его. Отвечай на русском языке, по делу и без лишних ") +
  tr("вступлений; сохраняй смысл и факты исходного текста, не выдумывай деталей.");

/** Настройки ИИ по умолчанию: выключено, OpenAI, модель gpt-4o-mini. */
export function defaultAiSettings(): AiSettings {
  return {
    enabled: false,
    provider: 'openai',
    baseUrl: defaultBaseUrl('openai'),
    apiKey: '',
    model: defaultModel('openai'),
    temperature: 0.4,
  };
}

/** Базовый адрес API для провайдера. */
export function defaultBaseUrl(provider: AiProvider): string {
  switch (provider) {
    case 'openai':
      return 'https://api.openai.com/v1';
    case 'openrouter':
      return 'https://openrouter.ai/api/v1';
    case 'ollama':
      return 'http://localhost:11434/v1';
    default:
      return '';
  }
}

/** Модель по умолчанию для провайдера. */
export function defaultModel(provider: AiProvider): string {
  switch (provider) {
    case 'openai':
      return 'gpt-4o-mini';
    case 'openrouter':
      return 'openai/gpt-4o-mini';
    case 'ollama':
      return 'llama3.1';
    default:
      return '';
  }
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export type AiActionId = 'summarize' | 'improve' | 'expand' | 'continue' | 'bullets' | 'translate';

export interface AiAction {
  id: AiActionId;
  label: string;
  hint: string;
  instruction: string;
}

/** Готовые действия ИИ-помощника над текстом заметки. */
export const AI_ACTIONS: AiAction[] = [
  {
    id: 'summarize',
    label: tr("Сводка"),
    hint: tr("Кратко пересказать заметку"),
    instruction:
      tr("Сделай краткую сводку текста ниже: выдели главные мысли и факты, 3–7 пунктов. Отвечай на русском языке."),
  },
  {
    id: 'improve',
    label: tr("Улучшить текст"),
    hint: tr("Исправить стиль и ошибки"),
    instruction:
      tr("Улучши текст ниже: исправь орфографию, пунктуацию и стиль, сохрани смысл и структуру. Верни только исправленный текст на русском языке."),
  },
  {
    id: 'expand',
    label: tr("Раскрыть"),
    hint: tr("Подробнее раскрыть мысли"),
    instruction:
      tr("Раскрой и дополни текст ниже: добавь пояснения и детали по смыслу, не искажая исходные факты. Пиши на русском языке."),
  },
  {
    id: 'continue',
    label: tr("Продолжить"),
    hint: tr("Продолжить текст с того же места"),
    instruction:
      tr("Продолжи текст ниже в том же стиле и тоне, логично развивая мысль. Пиши на русском языке. Верни только продолжение."),
  },
  {
    id: 'bullets',
    label: tr("Тезисы"),
    hint: tr("Разбить текст на пункты"),
    instruction:
      tr("Преобразуй текст ниже в список кратких тезисов (маркированный список). Отвечай на русском языке."),
  },
  {
    id: 'translate',
    label: tr("Перевести на английский"),
    hint: tr("Перевод текста на английский"),
    instruction:
      'Translate the text below into English. Preserve the meaning, formatting and tone. Return only the translation.',
  },
];

/** Найти действие по идентификатору. */
export function getAiAction(id: AiActionId): AiAction | undefined {
  return AI_ACTIONS.find((a) => a.id === id);
}

/**
 * Собрать массив сообщений для чата: системный промпт и пользовательский запрос
 * с инструкцией, текстом и необязательным дополнением.
 */
export function buildMessages(
  action: AiActionId,
  text: string,
  opts?: { systemPrompt?: string; extra?: string },
): ChatMessage[] {
  const system = opts?.systemPrompt?.trim() ? opts.systemPrompt : DEFAULT_SYSTEM_PROMPT;
  const act = getAiAction(action);
  const instruction = act ? act.instruction : '';
  const body = text ?? '';
  let user = instruction;
  if (body.trim()) {
    user = instruction ? tr("{0}\n\nТекст:\n{1}", instruction, body) : body;
  }
  const extra = opts?.extra?.trim();
  if (extra) {
    user = tr("{0}\n\nДополнительно: {1}", user, extra);
  }
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/** Построить URL эндпоинта chat/completions из базового адреса. */
export function chatUrl(baseUrl: string): string {
  const base = (baseUrl ?? '').trim().replace(/\/+$/, '');
  if (!base) return '';
  if (/\/chat\/completions$/.test(base)) return base;
  return `${base}/chat/completions`;
}

export interface RequestParts {
  url: string;
  init: {
    method: 'POST';
    headers: Record<string, string>;
    body: string;
  };
}

export interface ChatRequestOptions {
  /** Запросить потоковый ответ (SSE): в тело добавляется stream: true. */
  stream?: boolean;
}

/**
 * Собрать параметры fetch-запроса к chat/completions: заголовки, тело JSON,
 * температура в пределах 0..2 (по умолчанию 0.4).
 */
export function buildChatRequest(
  settings: AiSettings,
  messages: ChatMessage[],
  opts?: ChatRequestOptions,
): RequestParts {
  const url = chatUrl(settings.baseUrl);
  if (!url) throw new Error(tr("Не задан адрес API"));
  const model = (settings.model ?? '').trim();
  if (!model) throw new Error(tr("Не задана модель"));

  const rawTemp = settings.temperature;
  const temp =
    typeof rawTemp === 'number' && Number.isFinite(rawTemp)
      ? Math.min(2, Math.max(0, rawTemp))
      : 0.4;

  const payload: Record<string, unknown> = {
    model,
    messages,
    temperature: temp,
  };
  if (opts?.stream) payload.stream = true;
  if (typeof settings.maxTokens === 'number' && Number.isFinite(settings.maxTokens) && settings.maxTokens > 0) {
    payload.max_tokens = Math.floor(settings.maxTokens);
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const key = (settings.apiKey ?? '').trim();
  if (key) headers.Authorization = `Bearer ${key}`;

  return {
    url,
    init: {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    },
  };
}

export interface ChatResult {
  ok: boolean;
  content: string;
  error?: string;
}

function errorName(e: unknown): string {
  return e && typeof e === 'object' && 'name' in e ? String((e as { name: unknown }).name) : '';
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Разобрать тело обычного (не потокового) ответа chat/completions. */
function parseChatResponseBody(res: Response, raw: string): ChatResult {
  let parsed: unknown;
  let jsonOk = false;
  try {
    parsed = raw ? JSON.parse(raw) : undefined;
    jsonOk = parsed !== undefined;
  } catch {
    jsonOk = false;
  }

  if (!res.ok) {
    let message = res.statusText || '';
    if (jsonOk && parsed && typeof parsed === 'object') {
      const err = (parsed as { error?: unknown }).error;
      if (err && typeof err === 'object' && typeof (err as { message?: unknown }).message === 'string') {
        message = (err as { message: string }).message;
      } else if (typeof err === 'string') {
        message = err;
      }
    }
    if (!message) message = raw.slice(0, 200);
    return { ok: false, content: '', error: `HTTP ${res.status}: ${message}` };
  }

  if (!jsonOk) {
    return { ok: false, content: '', error: tr("Некорректный ответ API (не JSON)") };
  }

  const data = parsed as {
    choices?: Array<{ message?: { content?: unknown }; text?: unknown }>;
  };
  if (!data || !Array.isArray(data.choices) || data.choices.length === 0) {
    return { ok: false, content: '', error: tr("Не удалось разобрать ответ модели") };
  }
  const choice = data.choices[0];
  let content = '';
  if (choice?.message && typeof choice.message.content === 'string') {
    content = choice.message.content;
  } else if (typeof choice?.text === 'string') {
    content = choice.text;
  }
  return { ok: true, content: content.trim() };
}

/**
 * Выполнить запрос к chat/completions и вернуть текст ответа модели.
 * Никогда не бросает исключений: сетевые ошибки и отмена возвращаются в error.
 */
export async function runChat(
  settings: AiSettings,
  messages: ChatMessage[],
  fetchImpl?: typeof fetch,
  signal?: AbortSignal,
): Promise<ChatResult> {
  let parts: RequestParts;
  try {
    parts = buildChatRequest(settings, messages);
  } catch (e) {
    return { ok: false, content: '', error: e instanceof Error ? e.message : String(e) };
  }

  const f = fetchImpl ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch : undefined);
  if (!f) return { ok: false, content: '', error: tr("Fetch недоступен") };

  let res: Response;
  try {
    res = await f(parts.url, { ...parts.init, signal });
  } catch (e) {
    if (errorName(e) === 'AbortError' || signal?.aborted) {
      return { ok: false, content: '', error: tr("Запрос отменён") };
    }
    return { ok: false, content: '', error: errorMessage(e) };
  }

  let raw = '';
  try {
    raw = await res.text();
  } catch (e) {
    return { ok: false, content: '', error: errorMessage(e) };
  }

  return parseChatResponseBody(res, raw);
}

export interface RunChatStreamOptions {
  fetchImpl?: typeof fetch;
  /** Отмена запроса и чтения потока. */
  signal?: AbortSignal;
  /** Прирост текста: (дельта, весь накопленный текст). */
  onDelta?: (delta: string, content: string) => void;
  /** Запрашивать потоковый ответ (по умолчанию true). */
  stream?: boolean;
}

function contentTypesOf(res: Response): string[] {
  try {
    const headers = res.headers;
    if (!headers || typeof headers.get !== 'function') return [];
    const value = headers.get('content-type');
    return value ? String(value).toLowerCase().split(';').map((s) => s.trim()) : [];
  } catch {
    return [];
  }
}

function isAbortError(e: unknown, signal?: AbortSignal): boolean {
  return errorName(e) === 'AbortError' || !!signal?.aborted;
}

/**
 * Запрос к chat/completions с потоковым разбором SSE (OpenAI-совместимые
 * delta.content). Если сервер не отдал поток или стрим не дал текста —
 * автоматически переходит к обычному JSON-ответу. Никогда не бросает исключений.
 */
export async function runChatStream(
  settings: AiSettings,
  messages: ChatMessage[],
  options: RunChatStreamOptions = {},
): Promise<ChatResult> {
  const { fetchImpl, signal, onDelta, stream = true } = options;
  let parts: RequestParts;
  try {
    parts = buildChatRequest(settings, messages, { stream });
  } catch (e) {
    return { ok: false, content: '', error: errorMessage(e) };
  }

  const f = fetchImpl ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch : undefined);
  if (!f) return { ok: false, content: '', error: tr("Fetch недоступен") };

  const headers: Record<string, string> = { ...parts.init.headers };
  if (stream) headers.Accept = 'text/event-stream';

  let res: Response;
  try {
    res = await f(parts.url, { method: parts.init.method, headers, body: parts.init.body, signal });
  } catch (e) {
    if (isAbortError(e, signal)) return { ok: false, content: '', error: tr("Запрос отменён") };
    return { ok: false, content: '', error: errorMessage(e) };
  }

  const emitFallback = (result: ChatResult): ChatResult => {
    if (result.ok && result.content) onDelta?.(result.content, result.content);
    return result;
  };

  if (!stream) {
    let raw = '';
    try {
      raw = await res.text();
    } catch (e) {
      if (isAbortError(e, signal)) return { ok: false, content: '', error: tr("Запрос отменён") };
      return { ok: false, content: '', error: errorMessage(e) };
    }
    return emitFallback(parseChatResponseBody(res, raw));
  }

  // Ошибка HTTP: тело небольшое, читаем целиком и разбираем сообщение.
  if (!res.ok) {
    let raw = '';
    try {
      raw = await res.text();
    } catch {
      raw = '';
    }
    return parseChatResponseBody(res, raw);
  }

  const types = contentTypesOf(res);
  const looksJson = types.some((t) => t === 'application/json' || t.endsWith('+json'));
  if (looksJson) {
    let raw = '';
    try {
      raw = await res.text();
    } catch (e) {
      if (isAbortError(e, signal)) return { ok: false, content: '', error: tr("Запрос отменён") };
      return { ok: false, content: '', error: errorMessage(e) };
    }
    const fallback = parseChatResponseBody(res, raw);
    // Сервер проигнорировал stream и вернул обычный JSON.
    return emitFallback(fallback);
  }

  const body = res.body;
  if (body && typeof body.getReader === 'function') {
    const reader = body.getReader();
    const parser = makeSseParser();
    const decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;
    let raw = '';
    let full = '';
    let sawDone = false;
    let streamError: unknown = null;

    const processEvents = (events: SseEvent[]): void => {
      for (const ev of events) {
        if (sawDone) continue;
        if (ev.done) {
          sawDone = true;
          continue;
        }
        const delta = extractDelta(ev.data);
        if (delta) {
          full += delta;
          onDelta?.(delta, full);
        }
      }
    };

    try {
      while (!sawDone) {
        const chunk = await reader.read();
        if (chunk.done) break;
        const value = chunk.value;
        const text =
          typeof value === 'string'
            ? value
            : decoder
              ? decoder.decode(value, { stream: true })
              : String(value ?? '');
        if (!text) continue;
        raw += text;
        processEvents(parser.feed(text));
      }
      if (!sawDone) {
        const tail = decoder ? decoder.decode() : '';
        if (tail) {
          raw += tail;
          processEvents(parser.feed(tail));
        }
        processEvents(parser.flush());
      }
      if (sawDone && typeof reader.cancel === 'function') {
        try {
          await reader.cancel();
        } catch {
          /* поток уже закрыт */
        }
      }
    } catch (e) {
      streamError = e;
    }

    if (streamError) {
      if (isAbortError(streamError, signal)) {
        return { ok: false, content: full.trim(), error: tr("Запрос отменён") };
      }
      // Ошибка стрима: если текст уже пришёл — возвращаем его; иначе пробуем JSON.
      if (full.trim()) return { ok: true, content: full.trim() };
      let rawFallback = raw;
      if (!rawFallback) {
        try {
          rawFallback = await res.text();
        } catch {
          rawFallback = '';
        }
      }
      const fallback = parseChatResponseBody(res, rawFallback);
      if (fallback.ok) return emitFallback(fallback);
      return { ok: false, content: '', error: errorMessage(streamError) };
    }

    if (full.trim()) return { ok: true, content: full.trim() };

    // Поток не дал текста (сервер вернул JSON без content-type или пустой SSE) —
    // пробуем разобрать накопленный ответ как обычный JSON.
    return emitFallback(parseChatResponseBody(res, raw));
  }

  // Нет тела-потока (или Response без getReader): читаем целиком и пробуем SSE, затем JSON.
  let raw = '';
  try {
    raw = await res.text();
  } catch (e) {
    if (isAbortError(e, signal)) return { ok: false, content: '', error: tr("Запрос отменён") };
    return { ok: false, content: '', error: errorMessage(e) };
  }

  const parser = makeSseParser();
  const events = [...parser.feed(raw), ...parser.flush()];
  let full = '';
  for (const ev of events) {
    if (ev.done) break;
    const delta = extractDelta(ev.data);
    if (delta) {
      full += delta;
      onDelta?.(delta, full);
    }
  }
  if (full.trim()) return { ok: true, content: full.trim() };
  return emitFallback(parseChatResponseBody(res, raw));
}

/** Проверить подключение: отправить минимальный запрос и вернуть результат. */
export async function testAiConnection(settings: AiSettings, fetchImpl?: typeof fetch): Promise<ChatResult> {
  const messages: ChatMessage[] = [
    { role: 'system', content: settings.systemPrompt?.trim() ? settings.systemPrompt : DEFAULT_SYSTEM_PROMPT },
    { role: 'user', content: tr("Ответь одним словом: ок") },
  ];
  return runChat(settings, messages, fetchImpl);
}

/** Настроен ли ИИ: включён, есть адрес и модель, а для не-Ollama — ещё и ключ. */
export function isAiConfigured(settings: AiSettings): boolean {
  if (!settings.enabled) return false;
  if (!(settings.baseUrl ?? '').trim()) return false;
  if (!(settings.model ?? '').trim()) return false;
  if (settings.provider !== 'ollama' && !(settings.apiKey ?? '').trim()) return false;
  return true;
}
