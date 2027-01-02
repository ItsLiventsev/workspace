import { describe, expect, it } from 'vitest';
import type { AiSettings } from './ai';
import {
  buildOcrPrompt,
  buildOcrRequest,
  parseOcrText,
  recognizeImage,
  validateOcrImage,
} from './ocr';

const PNG_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3];
const PNG_URL = `data:image/png;base64,${Buffer.from(PNG_BYTES).toString('base64')}`;

const ai: AiSettings = {
  enabled: true,
  provider: 'openai',
  baseUrl: 'https://api.example.test/v1',
  apiKey: 'sk-test',
  model: 'vision-test',
  temperature: 0.2,
};

describe('ocr', () => {
  it('строит разные промпты для печати и рукописи', () => {
    const print = buildOcrPrompt('print', 'ru');
    const hand = buildOcrPrompt('handwriting', 'en');
    expect(print).toContain('OCR');
    expect(print).toContain('ru');
    expect(hand).toContain('рукописный');
    expect(hand).toContain('en');
  });

  it('валидирует изображение: MIME, размер, пустые и битые data URL', () => {
    expect(validateOcrImage(PNG_URL)).toBeNull();
    expect(validateOcrImage('data:text/plain;base64,SGk=')).toContain('изображение');
    expect(validateOcrImage('https://example.com/a.png')).toContain('изображение');
    expect(validateOcrImage(PNG_URL, 4)).toContain('слишком большое');
    expect(validateOcrImage('data:image/png;base64,%%%')).toContain('Некорректный');
    expect(validateOcrImage(`data:image/png;base64,${Buffer.from([]).toString('base64')}`)).toContain('Пустое');
  });

  it('собирает vision-запрос с image_url и Authorization', () => {
    const parts = buildOcrRequest(ai, PNG_URL, 'handwriting', 'ru');
    expect(parts.url).toBe('https://api.example.test/v1/chat/completions');
    expect(parts.init.headers.Authorization).toBe('Bearer sk-test');
    const body = JSON.parse(parts.init.body);
    expect(body.model).toBe('vision-test');
    expect(body.messages[1].content[1]).toEqual({ type: 'image_url', image_url: { url: PNG_URL } });
    expect(body.temperature).toBe(0);
  });

  it('распознаёт текст через mock fetch и очищает code fence', async () => {
    let capturedUrl = '';
    const fakeFetch = (async (url: string) => {
      capturedUrl = String(url);
      return new Response(
        JSON.stringify({ choices: [{ message: { content: '```\nПривет, мир\n```' } }] }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    const res = await recognizeImage(PNG_URL, ai, { mode: 'print', language: 'ru' }, fakeFetch);
    expect(res.ok).toBe(true);
    expect(res.text).toBe('Привет, мир');
    expect(capturedUrl).toContain('/chat/completions');
  });

  it('возвращает понятные ошибки: ИИ не настроен, HTTP-ошибка, пустой ответ', async () => {
    const off = await recognizeImage(PNG_URL, { ...ai, enabled: false });
    expect(off.ok).toBe(false);
    expect(off.error).toContain('не настроен');

    const errorFetch = (async () =>
      new Response(JSON.stringify({ error: { message: 'vision disabled' } }), { status: 400 })) as unknown as typeof fetch;
    const bad = await recognizeImage(PNG_URL, ai, {}, errorFetch);
    expect(bad.ok).toBe(false);
    expect(bad.error).toContain('vision disabled');

    const emptyFetch = (async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: '   ' } }] }), { status: 200 })) as unknown as typeof fetch;
    const empty = await recognizeImage(PNG_URL, ai, {}, emptyFetch);
    expect(empty.ok).toBe(false);

    const brokenFetch = (async () => new Response('not-json', { status: 200 })) as unknown as typeof fetch;
    const broken = await recognizeImage(PNG_URL, ai, {}, brokenFetch);
    expect(broken.ok).toBe(false);
    expect(broken.error).toContain('Некорректный');

    expect(parseOcrText('  ```markdown\nТекст\n```  ')).toBe('Текст');
  });
});
