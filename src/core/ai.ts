/**
 * ИИ-помощник itsnotes: запросы к OpenAI-совместимому API (OpenAI, OpenRouter,
 * локальная Ollama и произвольные эндпоинты) через обычный fetch.
 * Модуль не зависит от браузерных глобальных объектов на верхнем уровне и
 * подходит для запуска в Node (тесты).
 */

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
  'Ты — встроенный ИИ-помощник приложения заметок itsnotes. Помогай работать с текстом заметок: ' +
  'сокращай, улучшай, дополняй и структурируй его. Отвечай на русском языке, по делу и без лишних ' +
  'вступлений; сохраняй смысл и факты исходного текста, не выдумывай деталей.';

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
    label: 'Сводка',
    hint: 'Кратко пересказать заметку',
    instruction:
      'Сделай краткую сводку текста ниже: выдели главные мысли и факты, 3–7 пунктов. Отвечай на русском языке.',
  },
  {
    id: 'improve',
    label: 'Улучшить текст',
    hint: 'Исправить стиль и ошибки',
    instruction:
      'Улучши текст ниже: исправь орфографию, пунктуацию и стиль, сохрани смысл и структуру. Верни только исправленный текст на русском языке.',
  },
  {
    id: 'expand',
    label: 'Раскрыть',
    hint: 'Подробнее раскрыть мысли',
    instruction:
      'Раскрой и дополни текст ниже: добавь пояснения и детали по смыслу, не искажая исходные факты. Пиши на русском языке.',
  },
  {
    id: 'continue',
    label: 'Продолжить',
    hint: 'Продолжить текст с того же места',
    instruction:
      'Продолжи текст ниже в том же стиле и тоне, логично развивая мысль. Пиши на русском языке. Верни только продолжение.',
  },
  {
    id: 'bullets',
    label: 'Тезисы',
    hint: 'Разбить текст на пункты',
    instruction:
      'Преобразуй текст ниже в список кратких тезисов (маркированный список). Отвечай на русском языке.',
  },
  {
    id: 'translate',
    label: 'Перевести на английский',
    hint: 'Перевод текста на английский',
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
    user = instruction ? `${instruction}\n\nТекст:\n${body}` : body;
  }
  const extra = opts?.extra?.trim();
  if (extra) {
    user = `${user}\n\nДополнительно: ${extra}`;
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

/**
 * Собрать параметры fetch-запроса к chat/completions: заголовки, тело JSON,
 * температура в пределах 0..2 (по умолчанию 0.4).
 */
export function buildChatRequest(settings: AiSettings, messages: ChatMessage[]): RequestParts {
  const url = chatUrl(settings.baseUrl);
  if (!url) throw new Error('Не задан адрес API');
  const model = (settings.model ?? '').trim();
  if (!model) throw new Error('Не задана модель');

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
  if (!f) return { ok: false, content: '', error: 'Fetch недоступен' };

  let res: Response;
  try {
    res = await f(parts.url, { ...parts.init, signal });
  } catch (e) {
    const name = e && typeof e === 'object' && 'name' in e ? String((e as { name: unknown }).name) : '';
    if (name === 'AbortError' || signal?.aborted) {
      return { ok: false, content: '', error: 'Запрос отменён' };
    }
    return { ok: false, content: '', error: e instanceof Error ? e.message : String(e) };
  }

  let raw = '';
  try {
    raw = await res.text();
  } catch (e) {
    return { ok: false, content: '', error: e instanceof Error ? e.message : String(e) };
  }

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
    return { ok: false, content: '', error: 'Некорректный ответ API (не JSON)' };
  }

  const data = parsed as {
    choices?: Array<{ message?: { content?: unknown }; text?: unknown }>;
  };
  if (!data || !Array.isArray(data.choices) || data.choices.length === 0) {
    return { ok: false, content: '', error: 'Не удалось разобрать ответ модели' };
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

/** Проверить подключение: отправить минимальный запрос и вернуть результат. */
export async function testAiConnection(settings: AiSettings, fetchImpl?: typeof fetch): Promise<ChatResult> {
  const messages: ChatMessage[] = [
    { role: 'system', content: settings.systemPrompt?.trim() ? settings.systemPrompt : DEFAULT_SYSTEM_PROMPT },
    { role: 'user', content: 'Ответь одним словом: ок' },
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
