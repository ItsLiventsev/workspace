import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let instances: MockWorker[] = [];
let blobSources: string[] = [];
let urlSeq = 0;

class MockWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  posted: Array<Record<string, unknown>> = [];
  terminated = false;

  constructor(public url: string) {
    instances.push(this);
  }

  postMessage(data: Record<string, unknown>): void {
    this.posted.push(data);
  }

  terminate(): void {
    this.terminated = true;
  }

  emitMessage(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent);
  }

  emitError(message = 'worker error'): void {
    this.onerror?.({ message } as ErrorEvent);
  }
}

function stubBrowserWorkerEnv(): void {
  instances = [];
  blobSources = [];
  urlSeq = 0;
  vi.stubGlobal('Worker', MockWorker);
  vi.stubGlobal(
    'Blob',
    class {
      source: string;
      constructor(parts: string[]) {
        this.source = parts.join('');
        blobSources.push(this.source);
      }
    },
  );
  vi.stubGlobal('URL', {
    createObjectURL: vi.fn(() => `blob:mock-${++urlSeq}`),
    revokeObjectURL: vi.fn(),
  });
}

async function loadModule() {
  return await import('./highlightWorker');
}

beforeEach(() => {
  vi.resetModules();
  vi.useRealTimers();
  vi.restoreAllMocks();
  stubBrowserWorkerEnv();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('highlightWorker', () => {
  it('в Node/без Worker возвращает синхронную подсветку без потерь', async () => {
    vi.unstubAllGlobals();
    const { highlightCode } = await import('./highlight');
    const { highlightCodeInWorker } = await loadModule();
    const code = 'const x = 42; // комментарий';
    const html = await highlightCodeInWorker(code, 'ts');
    expect(html).toBe(highlightCode(code, 'ts'));
    expect(html).toContain('tok-kw');
    expect(instances).toHaveLength(0);
  });

  it('безопасно обрабатывает пустой ввод и неизвестный язык', async () => {
    vi.unstubAllGlobals();
    const { highlightCodeInWorker } = await loadModule();
    expect(await highlightCodeInWorker('', 'js')).toBe('');
    const html = await highlightCodeInWorker('<b>x</b>', 'unknown');
    expect(html).toContain('&lt;b&gt;');
  });

  it('лениво создаёт один Worker и переиспользует его для последовательных запросов', async () => {
    const { highlightCode } = await import('./highlight');
    const { highlightCodeInWorker } = await loadModule();
    expect(instances).toHaveLength(0);
    expect(blobSources).toHaveLength(0);

    const first = highlightCodeInWorker('const a = 1;', 'ts');
    expect(instances).toHaveLength(1);
    expect(blobSources).toHaveLength(1);
    const w = instances[0];
    const req1 = w.posted[0];
    const html1 = highlightCode('const a = 1;', 'ts');
    w.emitMessage({ id: req1.id, html: html1 });
    expect(await first).toBe(html1);

    const second = highlightCodeInWorker('let b = 2;', 'js');
    expect(instances).toHaveLength(1);
    expect(blobSources).toHaveLength(1);
    expect(urlSeq).toBe(1);
    expect(w.posted).toHaveLength(2);
    const req2 = w.posted[1];
    expect(req2.id).not.toBe(req1.id);
    const html2 = highlightCode('let b = 2;', 'js');
    w.emitMessage({ id: req2.id, html: html2 });
    expect(await second).toBe(html2);
    expect(w.terminated).toBe(false);
  });

  it('сопоставляет параллельные запросы по request id (ответы приходят в обратном порядке)', async () => {
    const { highlightCodeInWorker } = await loadModule();
    const p1 = highlightCodeInWorker('const a = 1;', 'js');
    const p2 = highlightCodeInWorker('SELECT * FROM t;', 'sql');
    expect(instances).toHaveLength(1);
    const w = instances[0];
    expect(w.posted).toHaveLength(2);
    const [req1, req2] = w.posted;
    expect(req1.id).not.toBe(req2.id);

    w.emitMessage({ id: req2.id, html: 'SQL_HTML' });
    w.emitMessage({ id: req1.id, html: 'JS_HTML' });
    expect(await p1).toBe('JS_HTML');
    expect(await p2).toBe('SQL_HTML');
  });

  it('воркер собран из того же ядра highlight.ts и даёт идентичный результат', async () => {
    const { highlightCode } = await import('./highlight');
    const { highlightCodeInWorker } = await loadModule();
    const code = '// коммент\nconst x: number = 42;\nfunction f() { return "a < b"; }';
    const pending = highlightCodeInWorker(code, 'ts');
    expect(blobSources).toHaveLength(1);
    const source = blobSources[0];
    expect(source).toContain('createHighlightCore');
    expect(source).not.toContain('workerHighlight');

    // Запускаем реальный скрипт воркера с поддельным self.
    const messages: Array<Record<string, unknown>> = [];
    const fakeSelf: Record<string, unknown> = {
      postMessage: (data: Record<string, unknown>) => messages.push(data),
    };
    new Function('self', source)(fakeSelf);
    (fakeSelf.onmessage as (e: { data: unknown }) => void)({ data: { id: 777, code, lang: 'ts' } });
    expect(messages).toHaveLength(1);
    expect(messages[0].id).toBe(777);
    expect(messages[0].html).toBe(highlightCode(code, 'ts'));

    const w = instances[0];
    const req = w.posted[0];
    w.emitMessage({ id: req.id, html: messages[0].html });
    expect(await pending).toBe(highlightCode(code, 'ts'));
  });

  it('при таймауте возвращает синхронный fallback и пересоздаёт Worker', async () => {
    vi.useFakeTimers();
    const { highlightCode } = await import('./highlight');
    const { highlightCodeInWorker } = await loadModule();
    const code = 'const x = 42;';

    const pending = highlightCodeInWorker(code, 'ts');
    expect(instances).toHaveLength(1);
    const first = instances[0];

    await vi.advanceTimersByTimeAsync(2100);
    expect(await pending).toBe(highlightCode(code, 'ts'));
    expect(first.terminated).toBe(true);

    const next = highlightCodeInWorker(code, 'js');
    expect(instances).toHaveLength(2);
    const second = instances[1];
    expect(second).not.toBe(first);
    const req = second.posted[0];
    const html = highlightCode(code, 'js');
    second.emitMessage({ id: req.id, html });
    expect(await next).toBe(html);
  });

  it('при ошибке Worker возвращает fallback и создаёт новый Worker для следующего запроса', async () => {
    const { highlightCode } = await import('./highlight');
    const { highlightCodeInWorker } = await loadModule();
    const code = 'const x = 42;';

    const pending = highlightCodeInWorker(code, 'ts');
    const first = instances[0];
    first.emitError('boom');
    expect(await pending).toBe(highlightCode(code, 'ts'));
    expect(first.terminated).toBe(true);

    const next = highlightCodeInWorker(code, 'js');
    expect(instances).toHaveLength(2);
    const second = instances[1];
    const req = second.posted[0];
    const html = highlightCode(code, 'js');
    second.emitMessage({ id: req.id, html });
    expect(await next).toBe(html);
  });

  it('при ошибке в ответе Worker возвращает синхронный fallback', async () => {
    const { highlightCode } = await import('./highlight');
    const { highlightCodeInWorker } = await loadModule();
    const code = 'const x = 42;';
    const pending = highlightCodeInWorker(code, 'ts');
    const w = instances[0];
    w.emitMessage({ id: w.posted[0].id, error: 'boom' });
    expect(await pending).toBe(highlightCode(code, 'ts'));
  });
});
