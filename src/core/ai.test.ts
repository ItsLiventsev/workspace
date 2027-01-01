import { describe, expect, it } from 'vitest';
import {
  AI_ACTIONS,
  DEFAULT_SYSTEM_PROMPT,
  buildChatRequest,
  buildMessages,
  chatUrl,
  defaultAiSettings,
  defaultBaseUrl,
  defaultModel,
  getAiAction,
  isAiConfigured,
  runChat,
  runChatStream,
  testAiConnection,
} from './ai';
import type { AiSettings, ChatMessage } from './ai';

function fakeResponse(status: number, body: string, statusText = ''): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    text: async () => body,
  } as unknown as Response;
}

function settings(over: Partial<AiSettings> = {}): AiSettings {
  return { ...defaultAiSettings(), enabled: true, apiKey: 'sk-test', ...over };
}

describe('настройки ИИ по умолчанию', () => {
  it('defaultAiSettings возвращает выключенный OpenAI gpt-4o-mini', () => {
    const s = defaultAiSettings();
    expect(s.enabled).toBe(false);
    expect(s.provider).toBe('openai');
    expect(s.baseUrl).toBe('https://api.openai.com/v1');
    expect(s.apiKey).toBe('');
    expect(s.model).toBe('gpt-4o-mini');
    expect(s.temperature).toBe(0.4);
  });

  it('defaultBaseUrl для всех провайдеров', () => {
    expect(defaultBaseUrl('openai')).toBe('https://api.openai.com/v1');
    expect(defaultBaseUrl('openrouter')).toBe('https://openrouter.ai/api/v1');
    expect(defaultBaseUrl('ollama')).toBe('http://localhost:11434/v1');
    expect(defaultBaseUrl('custom')).toBe('');
  });

  it('defaultModel для всех провайдеров', () => {
    expect(defaultModel('openai')).toBe('gpt-4o-mini');
    expect(defaultModel('openrouter')).toBe('openai/gpt-4o-mini');
    expect(defaultModel('ollama')).toBe('llama3.1');
    expect(defaultModel('custom')).toBe('');
  });
});

describe('действия и сообщения', () => {
  it('getAiAction находит действие по id', () => {
    const a = getAiAction('summarize');
    expect(a?.label).toBe('Сводка');
    expect(AI_ACTIONS).toHaveLength(6);
    expect(getAiAction('translate')?.label).toContain('Перевести');
  });

  it('AI_ACTIONS содержит все идентификаторы', () => {
    const ids = AI_ACTIONS.map((a) => a.id).sort();
    expect(ids).toEqual(['bullets', 'continue', 'expand', 'improve', 'summarize', 'translate']);
  });

  it('buildMessages: системный и пользовательский промпт', () => {
    const msgs = buildMessages('improve', 'Текст заметки', { extra: 'короче' });
    expect(msgs).toHaveLength(2);
    expect(msgs[0]).toEqual({ role: 'system', content: DEFAULT_SYSTEM_PROMPT });
    expect(msgs[1].role).toBe('user');
    expect(msgs[1].content).toContain(getAiAction('improve')!.instruction);
    expect(msgs[1].content).toContain('Текст заметки');
    expect(msgs[1].content).toContain('короче');
  });

  it('buildMessages: пустой текст и свой systemPrompt не бросают', () => {
    const msgs = buildMessages('summarize', '   ', { systemPrompt: 'Свой промпт' });
    expect(msgs[0].content).toBe('Свой промпт');
    expect(msgs[1].content.length).toBeGreaterThan(0);
  });
});

describe('chatUrl', () => {
  it('добавляет /chat/completions и убирает лишние слэши', () => {
    expect(chatUrl('https://api.openai.com/v1')).toBe('https://api.openai.com/v1/chat/completions');
    expect(chatUrl('https://api.openai.com/v1///')).toBe('https://api.openai.com/v1/chat/completions');
    expect(chatUrl(' https://api.openai.com/v1/ ')).toBe('https://api.openai.com/v1/chat/completions');
  });

  it('не дублирует /chat/completions', () => {
    expect(chatUrl('https://x.test/v1/chat/completions/')).toBe('https://x.test/v1/chat/completions');
  });

  it('пустой адрес даёт пустую строку', () => {
    expect(chatUrl('')).toBe('');
    expect(chatUrl('   ')).toBe('');
  });
});

describe('buildChatRequest', () => {
  const messages: ChatMessage[] = [{ role: 'user', content: 'привет' }];

  it('собирает POST, JSON и заголовок Authorization при ключе', () => {
    const p = buildChatRequest(settings({ model: 'gpt-4o-mini', temperature: 0.7, maxTokens: 100 }), messages);
    expect(p.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(p.init.method).toBe('POST');
    expect(p.init.headers['Content-Type']).toBe('application/json');
    expect(p.init.headers.Authorization).toBe('Bearer sk-test');
    const body = JSON.parse(p.init.body);
    expect(body.model).toBe('gpt-4o-mini');
    expect(body.messages).toEqual(messages);
    expect(body.temperature).toBe(0.7);
    expect(body.max_tokens).toBe(100);
  });

  it('без ключа не ставит Authorization (Ollama)', () => {
    const p = buildChatRequest(
      settings({ provider: 'ollama', baseUrl: 'http://localhost:11434/v1', apiKey: '' }),
      messages,
    );
    expect(p.init.headers.Authorization).toBeUndefined();
    expect(JSON.parse(p.init.body).model).toBe('gpt-4o-mini');
  });

  it('не включает max_tokens, если не задан', () => {
    const body = JSON.parse(buildChatRequest(settings(), messages).init.body);
    expect('max_tokens' in body).toBe(false);
  });

  it('ограничивает температуру диапазоном 0..2 и подставляет 0.4', () => {
    expect(JSON.parse(buildChatRequest(settings({ temperature: 5 }), messages).init.body).temperature).toBe(2);
    expect(JSON.parse(buildChatRequest(settings({ temperature: -1 }), messages).init.body).temperature).toBe(0);
    expect(JSON.parse(buildChatRequest(settings({ temperature: undefined }), messages).init.body).temperature).toBe(0.4);
  });

  it('бросает ошибку при пустом базовом адресе', () => {
    expect(() => buildChatRequest(settings({ baseUrl: '' }), messages)).toThrow('Не задан адрес API');
  });

  it('бросает ошибку при пустой модели', () => {
    expect(() => buildChatRequest(settings({ model: '  ' }), messages)).toThrow('Не задана модель');
  });
});

describe('runChat', () => {
  const messages: ChatMessage[] = [{ role: 'user', content: 'привет' }];

  it('разбирает choices[0].message.content', async () => {
    const fetchImpl = (async () =>
      fakeResponse(
        200,
        JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'Ответ модели' } }] }),
      )) as unknown as typeof fetch;
    const r = await runChat(settings(), messages, fetchImpl);
    expect(r).toEqual({ ok: true, content: 'Ответ модели' });
  });

  it('терпит choices[0].text', async () => {
    const fetchImpl = (async () =>
      fakeResponse(200, JSON.stringify({ choices: [{ text: 'Старый формат' }] }))) as unknown as typeof fetch;
    const r = await runChat(settings(), messages, fetchImpl);
    expect(r.ok).toBe(true);
    expect(r.content).toBe('Старый формат');
  });

  it('возвращает ошибку HTTP с сообщением из JSON', async () => {
    const fetchImpl = (async () =>
      fakeResponse(401, JSON.stringify({ error: { message: 'Invalid API key' } }), 'Unauthorized')) as unknown as typeof fetch;
    const r = await runChat(settings(), messages, fetchImpl);
    expect(r).toEqual({ ok: false, content: '', error: 'HTTP 401: Invalid API key' });
  });

  it('возвращает ошибку HTTP со statusText, если тела с сообщением нет', async () => {
    const fetchImpl = (async () => fakeResponse(500, 'boom', 'Internal Server Error')) as unknown as typeof fetch;
    const r = await runChat(settings(), messages, fetchImpl);
    expect(r.ok).toBe(false);
    expect(r.error).toBe('HTTP 500: Internal Server Error');
  });

  it('перехватывает сетевую ошибку без исключения', async () => {
    const fetchImpl = (async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch;
    const r = await runChat(settings(), messages, fetchImpl);
    expect(r).toEqual({ ok: false, content: '', error: 'network down' });
  });

  it('возвращает «Запрос отменён» при AbortError', async () => {
    const fetchImpl = (async () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    }) as unknown as typeof fetch;
    const r = await runChat(settings(), messages, fetchImpl);
    expect(r.error).toBe('Запрос отменён');
  });

  it('возвращает ошибку при невалидном JSON', async () => {
    const fetchImpl = (async () => fakeResponse(200, '<html>не json</html>')) as unknown as typeof fetch;
    const r = await runChat(settings(), messages, fetchImpl);
    expect(r.ok).toBe(false);
    expect(r.content).toBe('');
    expect(r.error).toBeTruthy();
  });

  it('возвращает ошибку при отсутствии choices', async () => {
    const fetchImpl = (async () => fakeResponse(200, JSON.stringify({ foo: 1 }))) as unknown as typeof fetch;
    const r = await runChat(settings(), messages, fetchImpl);
    expect(r.ok).toBe(false);
    expect(r.error).toBeTruthy();
  });

  it('возвращает ошибку конфигурации без вызова fetch', async () => {
    let called = false;
    const fetchImpl = (async () => {
      called = true;
      return fakeResponse(200, '{}');
    }) as unknown as typeof fetch;
    const r = await runChat(settings({ model: '' }), messages, fetchImpl);
    expect(called).toBe(false);
    expect(r).toEqual({ ok: false, content: '', error: 'Не задана модель' });
  });
});

function streamResponse(chunks: string[], opts: { contentType?: string; status?: number; statusText?: string } = {}): Response {
  const encoder = new TextEncoder();
  const status = opts.status ?? 200;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: opts.statusText ?? '',
    headers: new Headers({ 'content-type': opts.contentType ?? 'text/event-stream' }),
    body,
    text: async () => chunks.join(''),
  } as unknown as Response;
}

describe('buildChatRequest: режим потокового ответа', () => {
  const messages: ChatMessage[] = [{ role: 'user', content: 'привет' }];

  it('без опции stream не добавляет поле stream', () => {
    const body = JSON.parse(buildChatRequest(settings(), messages).init.body);
    expect('stream' in body).toBe(false);
  });

  it('с stream: true добавляет stream: true', () => {
    const body = JSON.parse(buildChatRequest(settings(), messages, { stream: true }).init.body);
    expect(body.stream).toBe(true);
  });
});

describe('runChatStream (SSE и fallback)', () => {
  const messages: ChatMessage[] = [{ role: 'user', content: 'привет' }];

  it('собирает потоковые дельты, вызывает onDelta и возвращает полный текст', async () => {
    let sentBody = '';
    let acceptHeader: string | undefined;
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      sentBody = String(init?.body ?? '');
      acceptHeader = (init?.headers as Record<string, string>)?.Accept;
      return streamResponse([
        'data: {"choices":[{"delta":{"content":"При"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"вет"}}]}\n\n',
        'data: [DONE]\n\n',
      ]);
    }) as unknown as typeof fetch;
    const deltas: Array<[string, string]> = [];
    const r = await runChatStream(settings(), messages, {
      fetchImpl,
      onDelta: (delta, full) => deltas.push([delta, full]),
    });
    expect(r).toEqual({ ok: true, content: 'Привет' });
    expect(deltas).toEqual([
      ['При', 'При'],
      ['вет', 'Привет'],
    ]);
    expect(JSON.parse(sentBody).stream).toBe(true);
    expect(acceptHeader).toBe('text/event-stream');
  });

  it('склеивает событие, разорванное между чанками, и пропускает служебные чанки', async () => {
    const fetchImpl = (async () =>
      streamResponse([
        'data: {"choices":[{"delta":{"role":"assistant"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"Hello"',
        '}}]}\n\ndata: {"choices":[{"delta":{"content":" world"}}]}\n\n',
      ])) as unknown as typeof fetch;
    const deltas: string[] = [];
    const r = await runChatStream(settings(), messages, { fetchImpl, onDelta: (d) => deltas.push(d) });
    expect(r).toEqual({ ok: true, content: 'Hello world' });
    expect(deltas).toEqual(['Hello', ' world']);
  });

  it('делает fallback на обычный JSON, если сервер вернул application/json', async () => {
    const fetchImpl = (async () =>
      streamResponse(
        [JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'Обычный ответ' } }] })],
        { contentType: 'application/json; charset=utf-8' },
      )) as unknown as typeof fetch;
    const deltas: Array<[string, string]> = [];
    const r = await runChatStream(settings(), messages, {
      fetchImpl,
      onDelta: (delta, full) => deltas.push([delta, full]),
    });
    expect(r).toEqual({ ok: true, content: 'Обычный ответ' });
    expect(deltas).toEqual([['Обычный ответ', 'Обычный ответ']]);
  });

  it('fallback на JSON при неизвестном content-type и отсутствии SSE-событий', async () => {
    const fetchImpl = (async () =>
      streamResponse(
        [JSON.stringify({ choices: [{ message: { content: 'Без event-stream' } }] })],
        { contentType: 'text/plain' },
      )) as unknown as typeof fetch;
    const deltas: string[] = [];
    const r = await runChatStream(settings(), messages, {
      fetchImpl,
      onDelta: (d) => deltas.push(d),
    });
    expect(r).toEqual({ ok: true, content: 'Без event-stream' });
    expect(deltas).toEqual(['Без event-stream']);
  });

  it('fallback на JSON, если у Response нет тела-потока', async () => {
    const fetchImpl = (async () =>
      fakeResponse(200, JSON.stringify({ choices: [{ message: { content: 'Только text()' } }] }))) as unknown as typeof fetch;
    const deltas: string[] = [];
    const r = await runChatStream(settings(), messages, {
      fetchImpl,
      onDelta: (d) => deltas.push(d),
    });
    expect(r).toEqual({ ok: true, content: 'Только text()' });
    expect(deltas).toEqual(['Только text()']);
  });

  it('читает SSE из text(), если getReader недоступен', async () => {
    const fetchImpl = (async () =>
      fakeResponse(
        200,
        'data: {"choices":[{"delta":{"content":"раз"}}]}\n\ndata: {"choices":[{"delta":{"content":" два"}}]}\n\ndata: [DONE]\n\n',
      )) as unknown as typeof fetch;
    const r = await runChatStream(settings(), messages, { fetchImpl });
    expect(r).toEqual({ ok: true, content: 'раз два' });
  });

  it('отдаёт ошибку HTTP с сообщением из JSON', async () => {
    const fetchImpl = (async () =>
      fakeResponse(401, JSON.stringify({ error: { message: 'Invalid API key' } }), 'Unauthorized')) as unknown as typeof fetch;
    const r = await runChatStream(settings(), messages, { fetchImpl });
    expect(r).toEqual({ ok: false, content: '', error: 'HTTP 401: Invalid API key' });
  });

  it('возвращает «Запрос отменён» при AbortError до получения ответа', async () => {
    const fetchImpl = (async () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    }) as unknown as typeof fetch;
    const ctrl = new AbortController();
    const r = await runChatStream(settings(), messages, { fetchImpl, signal: ctrl.signal });
    expect(r).toEqual({ ok: false, content: '', error: 'Запрос отменён' });
  });

  it('отмена посреди потока возвращает накопленный текст и ошибку отмены', async () => {
    const encoder = new TextEncoder();
    const ctrl = new AbortController();
    let step = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (step === 0) {
          step += 1;
          controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Часть"}}]}\n\n'));
        } else {
          const err = new Error('aborted');
          err.name = 'AbortError';
          controller.error(err);
        }
      },
    });
    const res = {
      ok: true,
      status: 200,
      statusText: '',
      headers: new Headers({ 'content-type': 'text/event-stream' }),
      body,
      text: async () => '',
    } as unknown as Response;
    const fetchImpl = (async () => res) as unknown as typeof fetch;
    const r = await runChatStream(settings(), messages, {
      fetchImpl,
      signal: ctrl.signal,
      onDelta: () => ctrl.abort(),
    });
    expect(r).toEqual({ ok: false, content: 'Часть', error: 'Запрос отменён' });
  });

  it('при ошибке стрима без полученного текста пробует fallback на JSON', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new Error('stream broke'));
      },
    });
    const res = {
      ok: true,
      status: 200,
      statusText: '',
      headers: new Headers({ 'content-type': 'text/event-stream' }),
      body,
      text: async () => JSON.stringify({ choices: [{ message: { content: 'JSON после сбоя' } }] }),
    } as unknown as Response;
    const fetchImpl = (async () => res) as unknown as typeof fetch;
    const r = await runChatStream(settings(), messages, { fetchImpl });
    expect(r).toEqual({ ok: true, content: 'JSON после сбоя' });
  });

  it('ошибка стрима при уже полученных дельтах возвращает накопленный текст', async () => {
    const encoder = new TextEncoder();
    let step = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (step === 0) {
          step += 1;
          controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Уже есть"}}]}\n\n'));
        } else {
          controller.error(new Error('network reset'));
        }
      },
    });
    const res = {
      ok: true,
      status: 200,
      statusText: '',
      headers: new Headers({ 'content-type': 'text/event-stream' }),
      body,
      text: async () => '',
    } as unknown as Response;
    const fetchImpl = (async () => res) as unknown as typeof fetch;
    const r = await runChatStream(settings(), messages, { fetchImpl });
    expect(r).toEqual({ ok: true, content: 'Уже есть' });
  });

  it('без конфигурации не вызывает fetch', async () => {
    let called = false;
    const fetchImpl = (async () => {
      called = true;
      return streamResponse([]);
    }) as unknown as typeof fetch;
    const r = await runChatStream(settings({ model: '' }), messages, { fetchImpl });
    expect(called).toBe(false);
    expect(r).toEqual({ ok: false, content: '', error: 'Не задана модель' });
  });
});

describe('testAiConnection', () => {
  it('возвращает ok и текст при успешном ответе', async () => {
    let sentBody = '';
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      sentBody = String(init?.body ?? '');
      return fakeResponse(200, JSON.stringify({ choices: [{ message: { content: 'ок' } }] }));
    }) as unknown as typeof fetch;
    const r = await testAiConnection(settings(), fetchImpl);
    expect(r).toEqual({ ok: true, content: 'ок' });
    expect(sentBody).toContain('Ответь одним словом: ок');
  });

  it('пробрасывает ошибку соединения', async () => {
    const fetchImpl = (async () =>
      fakeResponse(403, JSON.stringify({ error: { message: 'Forbidden' } }))) as unknown as typeof fetch;
    const r = await testAiConnection(settings(), fetchImpl);
    expect(r.ok).toBe(false);
    expect(r.error).toBe('HTTP 403: Forbidden');
  });
});

describe('isAiConfigured', () => {
  it('true для включённого OpenAI с ключом', () => {
    expect(isAiConfigured(settings())).toBe(true);
  });

  it('false, если выключено', () => {
    expect(isAiConfigured(settings({ enabled: false }))).toBe(false);
  });

  it('false для OpenAI без ключа', () => {
    expect(isAiConfigured(settings({ apiKey: '' }))).toBe(false);
  });

  it('Ollama без ключа считается настроенной', () => {
    expect(
      isAiConfigured(settings({ provider: 'ollama', baseUrl: 'http://localhost:11434/v1', apiKey: '' })),
    ).toBe(true);
  });

  it('false без адреса или модели', () => {
    expect(isAiConfigured(settings({ baseUrl: '' }))).toBe(false);
    expect(isAiConfigured(settings({ model: '   ' }))).toBe(false);
  });

  it('custom требует ключ', () => {
    const s = settings({ provider: 'custom', baseUrl: 'https://my.proxy/v1', apiKey: '' });
    expect(isAiConfigured(s)).toBe(false);
    expect(isAiConfigured({ ...s, apiKey: 'k' })).toBe(true);
  });
});
