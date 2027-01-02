import { highlightCode } from './highlight';

/**
 * Самодостаточный лёгкий токенизатор для фонового воркера:
 * строки, комментарии, числа, ключевые слова; безопасно экранирует HTML.
 * Полная синхронная подсветка (highlight.ts) остаётся fallback-путём.
 */
function workerHighlight(code: string, lang?: string | null): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const src = code ?? '';
  if (!src) return '';
  const id = String(lang ?? '').trim().toLowerCase().split(/\s+/)[0].replace(/`/g, '');
  const keywords = new Set(
    'const let var function return if else for while class import from export default async await new try catch finally throw switch case break continue typeof instanceof in of this null undefined true false def None and or not elif lambda pass yield with as SELECT FROM WHERE INSERT UPDATE DELETE JOIN ON ORDER BY GROUP LIMIT CREATE TABLE'.split(
      ' ',
    ),
  );
  const re = /(\/\/[^\n]*|#[^\n]*|--[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_$][\w$-]*)\b/g;
  let out = '';
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    if (m.index > last) out += esc(src.slice(last, m.index));
    if (m[1]) out += `<span class="tok-com">${esc(m[1])}</span>`;
    else if (m[2]) out += `<span class="tok-str">${esc(m[2])}</span>`;
    else if (m[3]) out += `<span class="tok-num">${esc(m[3])}</span>`;
    else if (m[4] && keywords.has(m[4])) out += `<span class="tok-kw">${esc(m[4])}</span>`;
    else out += esc(m[0]);
    last = m.index + m[0].length;
  }
  if (last < src.length) out += esc(src.slice(last));
  return out;
}

let seq = 0;

/**
 * Подсветка кода в Web Worker (Blob URL), чтобы не блокировать UI на длинных блоках.
 * При отсутствии Worker/Blob/URL или ошибке возвращает синхронный highlightCode.
 */
export function highlightCodeInWorker(code: string, lang?: string | null): Promise<string> {
  const fallback = () => highlightCode(code, lang);
  if (!code) return Promise.resolve('');
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return Promise.resolve(fallback());
  }
  try {
    const source = `const workerHighlight = ${workerHighlight.toString()};
self.onmessage = (e) => { self.postMessage({ id: e.data.id, html: workerHighlight(e.data.code, e.data.lang) }); };`;
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const worker = new Worker(url);
    const id = ++seq;
    return new Promise<string>((resolve) => {
      let settled = false;
      const finish = (html: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          worker.terminate();
        } catch {
          /* уже завершён */
        }
        URL.revokeObjectURL(url);
        resolve(html);
      };
      const timer = setTimeout(() => finish(fallback()), 2000);
      worker.onmessage = (e: MessageEvent) => {
        const data = e.data as { id?: number; html?: string } | null;
        finish(data && data.id === id && typeof data.html === 'string' ? data.html : fallback());
      };
      worker.onerror = () => finish(fallback());
      worker.postMessage({ id, code, lang: lang ?? '' });
    });
  } catch {
    return Promise.resolve(fallback());
  }
}
