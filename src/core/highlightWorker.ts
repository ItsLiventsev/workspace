import { createHighlightCore, highlightCode } from './highlight';

const WORKER_TIMEOUT_MS = 2000;

interface PendingHighlight {
  resolve: (html: string) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

let highlightWorker: Worker | null = null;
let highlightWorkerUrl: string | null = null;
let requestSeq = 0;
const pendingHighlight = new Map<number, PendingHighlight>();

function disposeHighlightWorker(reason: Error): void {
  const w = highlightWorker;
  const url = highlightWorkerUrl;
  highlightWorker = null;
  highlightWorkerUrl = null;
  if (w) {
    try {
      w.terminate();
    } catch {
      /* уже завершён */
    }
  }
  if (url) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      /* URL уже отозван */
    }
  }
  const entries = Array.from(pendingHighlight.values());
  pendingHighlight.clear();
  for (const entry of entries) {
    clearTimeout(entry.timer);
    entry.reject(reason);
  }
}

function ensureHighlightWorker(): Worker {
  if (highlightWorker) return highlightWorker;
  // Единый источник правды: в воркер сериализуется то же ядро, что
  // используется синхронным highlightCode на главном потоке.
  const source = `const createHighlightCore = ${createHighlightCore.toString()};
const core = createHighlightCore();
self.onmessage = function (e) {
  var data = e && e.data;
  if (!data || typeof data !== 'object') return;
  try {
    self.postMessage({ id: data.id, html: core.highlightCode(data.code, data.lang) });
  } catch (err) {
    self.postMessage({ id: data.id, error: String(err && err.message ? err.message : err) });
  }
};`;
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  let w: Worker;
  try {
    w = new Worker(url);
  } catch (err) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      /* URL уже отозван */
    }
    throw err;
  }
  highlightWorker = w;
  highlightWorkerUrl = url;
  w.onmessage = (e: MessageEvent) => {
    if (highlightWorker !== w) return;
    const data = e.data as { id?: number; html?: string; error?: string } | null;
    if (!data || typeof data !== 'object' || typeof data.id !== 'number') {
      disposeHighlightWorker(new Error('highlight worker: invalid response'));
      return;
    }
    const entry = pendingHighlight.get(data.id);
    if (!entry) return;
    pendingHighlight.delete(data.id);
    clearTimeout(entry.timer);
    if (typeof data.html === 'string') entry.resolve(data.html);
    else if (typeof data.error === 'string') entry.reject(new Error(data.error));
    else entry.reject(new Error('highlight worker: invalid data'));
  };
  w.onerror = (ev: ErrorEvent) => {
    if (highlightWorker !== w) return;
    const message =
      ev && typeof ev.message === 'string' && ev.message
        ? ev.message
        : 'highlight worker error';
    disposeHighlightWorker(new Error(message));
  };
  return w;
}

function requestHighlight(code: string, lang?: string | null): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    let w: Worker;
    try {
      w = ensureHighlightWorker();
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
      return;
    }
    const id = ++requestSeq;
    const timer = setTimeout(() => {
      if (highlightWorker === w) disposeHighlightWorker(new Error('highlight worker: timeout'));
    }, WORKER_TIMEOUT_MS);
    pendingHighlight.set(id, { resolve, reject, timer });
    try {
      w.postMessage({ id, code, lang: lang ?? '' });
    } catch (err) {
      if (highlightWorker === w) {
        disposeHighlightWorker(err instanceof Error ? err : new Error(String(err)));
      }
    }
  });
}

/**
 * Подсветка кода в переиспользуемом Web Worker (Blob URL), чтобы не блокировать
 * UI на длинных блоках. Воркер создаётся лениво и переживает последующие
 * вызовы; запросы сопоставляются по id. При отсутствии Worker/Blob/URL,
 * ошибке или таймауте возвращает синхронный highlightCode.
 */
export function highlightCodeInWorker(code: string, lang?: string | null): Promise<string> {
  const fallback = () => highlightCode(code, lang);
  if (!code) return Promise.resolve('');
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return Promise.resolve(fallback());
  }
  try {
    return requestHighlight(code, lang).then(
      (html) => (typeof html === 'string' ? html : fallback()),
      () => fallback(),
    );
  } catch {
    return Promise.resolve(fallback());
  }
}
