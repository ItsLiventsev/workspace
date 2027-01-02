import { tr } from './i18n';
import { chatUrl, isAiConfigured, type AiSettings } from './ai';
import { DEFAULT_MAX_ASSET_BYTES, isSafeAssetMime, parseDataUrl } from './assetStore';

/** Режим OCR: печатный текст или рукопись. */
export type OcrMode = 'print' | 'handwriting';

export interface OcrOptions {
  mode?: OcrMode;
  /** Язык распознавания (подсказка модели). */
  language?: string;
  maxBytes?: number;
  signal?: AbortSignal;
}

export interface OcrResult {
  ok: boolean;
  text: string;
  error?: string;
}

/** Промпт для vision-модели. */
export function buildOcrPrompt(mode: OcrMode = 'print', language = 'ru'): string {
  const lang = (language ?? '').trim() || 'ru';
  if (mode === 'handwriting') {
    return tr(
      "Распознай рукописный текст на изображении. Язык: {0}. Сохрани переносы строк и структуру списков; верни только распознанный текст без пояснений.",
      lang,
    );
  }
  return tr(
    "Распознай печатный текст на изображении (OCR). Язык: {0}. Сохрани переносы строк, таблицы и списки; верни только распознанный текст без пояснений.",
    lang,
  );
}

/** Проверяет data URL изображения; возвращает текст ошибки или null. */
export function validateOcrImage(dataUrl: string, maxBytes = DEFAULT_MAX_ASSET_BYTES): string | null {
  if (typeof dataUrl !== 'string' || !/^data:image\//i.test(dataUrl.trim())) {
    return tr("Нужно изображение скана или рукописи (PNG/JPEG/WebP)");
  }
  try {
    const parsed = parseDataUrl(dataUrl.trim());
    if (!parsed.mime.startsWith('image/') || !isSafeAssetMime(parsed.mime)) {
      return tr("Нужно изображение скана или рукописи (PNG/JPEG/WebP)");
    }
    if (parsed.bytes.length === 0) return tr("Пустое изображение");
    if (parsed.bytes.length > maxBytes) return tr("Изображение слишком большое для распознавания");
    return null;
  } catch {
    return tr("Некорректный файл изображения");
  }
}

export interface OcrRequestParts {
  url: string;
  init: {
    method: 'POST';
    headers: Record<string, string>;
    body: string;
  };
}

/** Собирает OpenAI-совместимый vision-запрос (content с image_url). */
export function buildOcrRequest(
  settings: AiSettings,
  imageDataUrl: string,
  mode: OcrMode = 'print',
  language = 'ru',
): OcrRequestParts {
  const url = chatUrl(settings.baseUrl);
  if (!url) throw new Error(tr("Не задан адрес API"));
  const model = (settings.model ?? '').trim();
  if (!model) throw new Error(tr("Не задана модель"));
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const key = (settings.apiKey ?? '').trim();
  if (key) headers.Authorization = `Bearer ${key}`;
  const body = JSON.stringify({
    model,
    temperature: 0,
    messages: [
      {
        role: 'system',
        content: tr("Ты — OCR-помощник. Распознавай текст с изображений точно и без выдумок."),
      },
      {
        role: 'user',
        content: [
          { type: 'text', text: buildOcrPrompt(mode, language) },
          { type: 'image_url', image_url: { url: imageDataUrl.trim() } },
        ],
      },
    ],
  });
  return { url, init: { method: 'POST', headers, body } };
}

/** Убирает обрамляющие code fences и лишние пробелы из ответа OCR. */
export function parseOcrText(content: string): string {
  let t = String(content ?? '').trim();
  const fence = /^```[a-zA-Z0-9_-]*\n([\s\S]*?)\n```$/.exec(t);
  if (fence) t = fence[1].trim();
  return t;
}

function extractErrorMessage(raw: string): string {
  try {
    const data = JSON.parse(raw) as { error?: { message?: string } | string };
    if (typeof data?.error === 'string') return data.error;
    if (data?.error && typeof data.error === 'object' && typeof data.error.message === 'string') {
      return data.error.message;
    }
  } catch {
    /* не JSON */
  }
  return raw.slice(0, 200);
}

/** Распознаёт изображение через настроенную vision-модель. */
export async function recognizeImage(
  imageDataUrl: string,
  settings: AiSettings,
  opts: OcrOptions = {},
  fetchImpl: typeof fetch = fetch,
): Promise<OcrResult> {
  const invalid = validateOcrImage(imageDataUrl, opts.maxBytes);
  if (invalid) return { ok: false, text: '', error: invalid };
  if (!isAiConfigured(settings)) {
    return {
      ok: false,
      text: '',
      error: tr("ИИ не настроен: включите его и укажите модель/ключ в настройках"),
    };
  }
  let parts: OcrRequestParts;
  try {
    parts = buildOcrRequest(settings, imageDataUrl, opts.mode ?? 'print', opts.language ?? 'ru');
  } catch (e) {
    return { ok: false, text: '', error: e instanceof Error ? e.message : String(e) };
  }
  try {
    const res = await fetchImpl(parts.url, { ...parts.init, signal: opts.signal });
    const raw = await res.text();
    if (!res.ok) {
      return {
        ok: false,
        text: '',
        error: tr("Ошибка запроса OCR: {0} {1}", res.status, extractErrorMessage(raw)),
      };
    }
    let content = '';
    try {
      const data = JSON.parse(raw) as {
        choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
      };
      const msg = data?.choices?.[0]?.message?.content;
      if (typeof msg === 'string') content = msg;
      else if (Array.isArray(msg)) content = msg.map((p) => p?.text ?? '').join('');
    } catch {
      return { ok: false, text: '', error: tr("Некорректный ответ OCR API") };
    }
    const text = parseOcrText(content);
    if (!text) return { ok: false, text: '', error: tr("Не удалось распознать текст на изображении") };
    return { ok: true, text };
  } catch (e) {
    return {
      ok: false,
      text: '',
      error: tr("Ошибка запроса OCR: {0}", e instanceof Error ? e.message : String(e)),
    };
  }
}
