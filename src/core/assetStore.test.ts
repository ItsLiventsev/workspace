import { describe, expect, it } from 'vitest';
import type { Block, Page } from './types';
import {
  DEFAULT_MAX_ASSET_BYTES,
  assetFileName,
  assetMarkdownRef,
  assetRef,
  extractDataUriAssets,
  hashBytes,
  isSafeAssetMime,
  normalizeAssetExt,
  parseDataUrl,
  type ExtractAssetOptions,
} from './assetStore';

const b64 = (bytes: number[] | Uint8Array): string =>
  Buffer.from(bytes as Uint8Array).toString('base64');

const PNG_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4];
const PNG_URL = `data:image/png;base64,${b64(PNG_BYTES)}`;
const OTHER_PNG_BYTES = [0x89, 0x50, 0x4e, 0x47, 9, 9, 9];
const OTHER_PNG_URL = `data:image/png;base64,${b64(OTHER_PNG_BYTES)}`;
const PDF_BYTES = [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34];
const PDF_URL = `data:application/pdf;base64,${b64(PDF_BYTES)}`;

function pageWith(id: string, blocks: Block[]): Page {
  return { id, title: 'Страница ' + id, tags: [], blocks };
}

describe('assetStore: parseDataUrl', () => {
  it('разбирает base64-изображение: mime, байты и исходная base64', () => {
    const parsed = parseDataUrl(PNG_URL);
    expect(parsed.mime).toBe('image/png');
    expect(Array.from(parsed.bytes)).toEqual(PNG_BYTES);
    expect(parsed.base64).toBe(b64(PNG_BYTES));
  });

  it('отбрасывает параметры MIME и приводит к нижнему регистру', () => {
    const parsed = parseDataUrl('data:IMAGE/PNG;charset=utf-8;base64,' + b64(PNG_BYTES));
    expect(parsed.mime).toBe('image/png');
    expect(Array.from(parsed.bytes)).toEqual(PNG_BYTES);
  });

  it('разбирает не-base64 (percent-encoded) data URL', () => {
    const parsed = parseDataUrl('data:text/plain;charset=utf-8,Привет%20мир');
    expect(parsed.mime).toBe('text/plain');
    expect(parsed.base64).toBeNull();
    expect(new TextDecoder().decode(parsed.bytes)).toBe('Привет мир');
  });

  it('data URL без MIME получает text/plain', () => {
    const parsed = parseDataUrl('data:,hello');
    expect(parsed.mime).toBe('text/plain');
    expect(new TextDecoder().decode(parsed.bytes)).toBe('hello');
  });

  it('пустая base64-нагрузка допустима', () => {
    const parsed = parseDataUrl('data:image/png;base64,');
    expect(parsed.bytes.length).toBe(0);
    expect(parsed.base64).toBe('');
  });

  it('бросает ошибку на не-data-URL, отсутствие запятой и битую base64', () => {
    expect(() => parseDataUrl('https://example.com/a.png')).toThrow(/не data URL/i);
    expect(() => parseDataUrl('data:image/png;base64')).toThrow(/запятой/);
    expect(() => parseDataUrl('data:image/png;base64,@@@')).toThrow(/base64/);
    expect(() => parseDataUrl('data:text/plain,%E0%A4%A')).toThrow(/кодировк/);
  });
});

describe('assetStore: MIME, расширения и имена файлов', () => {
  it('isSafeAssetMime пропускает image/*, pdf, audio/*, video/* и отвергает опасные', () => {
    expect(isSafeAssetMime('image/png')).toBe(true);
    expect(isSafeAssetMime('image/svg+xml')).toBe(true);
    expect(isSafeAssetMime('IMAGE/JPEG; charset=binary')).toBe(true);
    expect(isSafeAssetMime('application/pdf')).toBe(true);
    expect(isSafeAssetMime('audio/mpeg')).toBe(true);
    expect(isSafeAssetMime('video/mp4')).toBe(true);

    expect(isSafeAssetMime('text/html')).toBe(false);
    expect(isSafeAssetMime('application/javascript')).toBe(false);
    expect(isSafeAssetMime('application/octet-stream')).toBe(false);
    expect(isSafeAssetMime('')).toBe(false);
  });

  it('normalizeAssetExt: известные типы и производные расширения', () => {
    expect(normalizeAssetExt('image/png')).toBe('png');
    expect(normalizeAssetExt('image/jpeg')).toBe('jpg');
    expect(normalizeAssetExt('image/jpg')).toBe('jpg');
    expect(normalizeAssetExt('image/svg+xml')).toBe('svg');
    expect(normalizeAssetExt('image/webp')).toBe('webp');
    expect(normalizeAssetExt('application/pdf')).toBe('pdf');
    expect(normalizeAssetExt('audio/mpeg')).toBe('mp3');
    expect(normalizeAssetExt('video/mp4')).toBe('mp4');
    expect(normalizeAssetExt('video/webm')).toBe('webm');
    // Незнакомый безопасный подтип: убираем +xml, x- и vnd.-префиксы.
    expect(normalizeAssetExt('image/x-custom')).toBe('custom');
    expect(normalizeAssetExt('video/3gpp')).toBe('3gpp');
    expect(normalizeAssetExt('IMAGE/PNG; charset=x')).toBe('png');
  });

  it('normalizeAssetExt отвергает небезопасные MIME', () => {
    expect(() => normalizeAssetExt('text/html')).toThrow(/Недопустимый тип/);
    expect(() => normalizeAssetExt('application/javascript')).toThrow(/Недопустимый тип/);
    expect(() => normalizeAssetExt('')).toThrow(/Недопустимый тип/);
  });

  it('assetFileName строит assets/<hash>.<ext> и валидирует части', () => {
    expect(assetFileName('abc123', 'png')).toBe('assets/abc123.png');
    expect(assetFileName('ABC_def-9', '.PNG')).toBe('assets/ABC_def-9.png');
    expect(assetFileName('h1', '.jpeg')).toBe('assets/h1.jpeg');

    expect(() => assetFileName('', 'png')).toThrow(/хэш/);
    expect(() => assetFileName('плохой хэш', 'png')).toThrow(/хэш/);
    expect(() => assetFileName('../evil', 'png')).toThrow(/хэш/);
    expect(() => assetFileName('ok', '')).toThrow(/расширение/);
    expect(() => assetFileName('ok', 'p/ng')).toThrow(/расширение/);
    expect(() => assetFileName('ok', 'png!')).toThrow(/расширение/);
    expect(() => assetFileName('ok', 'abcdefghijk')).toThrow(/расширение/);
  });

  it('assetRef и assetMarkdownRef формируют ссылки и защищают от инъекций пути', () => {
    expect(assetRef('assets/abc.png')).toBe('![[assets/abc.png]]');
    expect(assetRef('./assets/abc.png')).toBe('![[assets/abc.png]]');
    expect(assetRef('assets\\abc.png')).toBe('![[assets/abc.png]]');
    expect(() => assetRef('../secret.md')).toThrow(/путь/);
    expect(() => assetRef('data:image/png;base64,AAAA')).toThrow(/путь/);
    expect(() => assetRef('assets/a.png\nb')).toThrow(/путь/);
    expect(() => assetRef('')).toThrow(/путь/);

    expect(assetMarkdownRef('assets/abc.png', 'схема')).toBe('![схема](assets/abc.png)');
    expect(assetMarkdownRef('assets/abc.png')).toBe('![](assets/abc.png)');
    // Alt не должен ломать разметку скобками и переносами:
    // каждый из символов `[`, `]`, перевода строки заменяется пробелом.
    expect(assetMarkdownRef('assets/abc.png', 'а [б]\nв')).toBe('![а  б  в](assets/abc.png)');
    expect(() => assetMarkdownRef('assets/a)b.png', 'x')).toThrow(/путь/);
  });

  it('hashBytes считает SHA-256 hex через WebCrypto', async () => {
    expect(await hashBytes(new TextEncoder().encode(''))).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    expect(await hashBytes(new TextEncoder().encode('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe('assetStore: extractDataUriAssets — страницы', () => {
  it('выносит data URL из image/pdf-блоков и markdown-текста, страницы не мутирует', async () => {
    const written: Array<{ fileName: string; size: number }> = [];
    const original: Page[] = [
      pageWith('p1', [
        { id: 'b1', type: 'image', text: '', src: PNG_URL, caption: 'схема' },
        {
          id: 'b2',
          type: 'p',
          text: `До ![картинка](${PNG_URL}) после`,
        },
        { id: 'b3', type: 'pdf', text: '', src: PDF_URL },
      ]),
      pageWith('p2', [{ id: 'b4', type: 'p', text: `Снова ![копия](${PNG_URL})` }]),
    ];
    const snapshot = JSON.parse(JSON.stringify(original));

    const report = await extractDataUriAssets(original, {
      writeFile: async (fileName, bytes) => {
        written.push({ fileName, size: bytes.length });
      },
    });

    // Вход не изменён.
    expect(original).toEqual(snapshot);

    // Два уникальных ассета: png и pdf; одинаковый png записан один раз.
    expect(report.assets).toHaveLength(2);
    expect(report.skipped).toEqual([]);
    expect(written).toHaveLength(2);
    expect(written.map((w) => w.fileName)).toEqual(report.assets.map((a) => a.fileName));

    const pngAsset = report.assets.find((a) => a.mime === 'image/png')!;
    const pdfAsset = report.assets.find((a) => a.mime === 'application/pdf')!;
    expect(pngAsset.fileName).toMatch(/^assets\/[a-f0-9]{64}\.png$/);
    expect(pdfAsset.fileName).toMatch(/^assets\/[a-f0-9]{64}\.pdf$/);
    expect(pngAsset.size).toBe(PNG_BYTES.length);
    expect(pngAsset.fileName).toBe(
      assetFileName(await hashBytes(new Uint8Array(PNG_BYTES)), 'png'),
    );
    expect(pngAsset.bytes).toEqual(new Uint8Array(PNG_BYTES));

    // Страницы: новые объекты, блоки — ссылки на assets/...
    expect(report.pages).toHaveLength(2);
    expect(report.pages[0]).not.toBe(original[0]);
    expect(report.blocks).toEqual([]);
    expect(report.pages[0].blocks[0].src).toBe(pngAsset.fileName);
    expect(report.pages[0].blocks[1].text).toBe(
      `До ![картинка](${pngAsset.fileName}) после`,
    );
    expect(report.pages[0].blocks[2].src).toBe(pdfAsset.fileName);
    expect(report.pages[1].blocks[0].text).toBe(`Снова ![копия](${pngAsset.fileName})`);
    // Прочие поля страницы сохранены.
    expect(report.pages[0].title).toBe('Страница p1');
  });

  it('заменяет data URL в PDF-комментарии markdown внутри текста', async () => {
    const files: string[] = [];
    const pages = [
      pageWith('p1', [
        { id: 'b1', type: 'p', text: `Текст\n<!-- itsnotes:pdf ${PDF_URL} -->\nКонец` },
      ]),
    ];
    const report = await extractDataUriAssets(pages, {
      writeFile: (f) => {
        files.push(f);
      },
    });
    expect(report.skipped).toEqual([]);
    expect(report.assets).toHaveLength(1);
    const pdf = report.assets[0];
    expect(pdf.fileName).toMatch(/\.pdf$/);
    expect(report.pages[0].blocks[0].text).toBe(
      `Текст\n<!-- itsnotes:pdf ${pdf.fileName} -->\nКонец`,
    );
    expect(files).toEqual([pdf.fileName]);
  });

  it('стиль wiki заменяет markdown-картинки на ![[assets/...]]', async () => {
    const pages = [
      pageWith('p1', [
        { id: 'b1', type: 'p', text: `![альт](${PNG_URL})` },
        { id: 'b2', type: 'image', text: '', src: PNG_URL },
      ]),
    ];
    const report = await extractDataUriAssets(pages, {
      writeFile: () => undefined,
      style: 'wiki',
    });
    const fileName = report.assets[0].fileName;
    expect(report.pages[0].blocks[0].text).toBe(`![[${fileName}]]`);
    // У блока-картинки src — всегда путь без обёртки.
    expect(report.pages[0].blocks[1].src).toBe(fileName);
  });

  it('принимает массив блоков и возвращает blocks', async () => {
    const blocks: Block[] = [
      { id: 'b1', type: 'image', text: '', src: PNG_URL },
      { id: 'b2', type: 'p', text: 'обычный текст' },
    ];
    const snapshot = JSON.parse(JSON.stringify(blocks));
    const report = await extractDataUriAssets(blocks, { writeFile: () => undefined });
    expect(blocks).toEqual(snapshot);
    expect(report.pages).toEqual([]);
    expect(report.blocks).toHaveLength(2);
    expect(report.blocks[0].src).toBe(report.assets[0].fileName);
    expect(report.blocks[1].text).toBe('обычный текст');
  });

  it('пустой вход даёт пустой отчёт', async () => {
    const report = await extractDataUriAssets([], { writeFile: () => undefined });
    expect(report).toEqual({ assets: [], pages: [], blocks: [], skipped: [] });
  });

  it('дедупликация по хэшу: одинаковые байты пишутся один раз', async () => {
    let writes = 0;
    const pages = [
      pageWith('p1', [
        { id: 'b1', type: 'image', text: '', src: PNG_URL },
        { id: 'b2', type: 'image', text: '', src: PNG_URL },
        { id: 'b3', type: 'p', text: `![x](${PNG_URL})` },
      ]),
    ];
    const report = await extractDataUriAssets(pages, {
      writeFile: () => {
        writes++;
      },
    });
    expect(writes).toBe(1);
    expect(report.assets).toHaveLength(1);
    const name = report.assets[0].fileName;
    expect(report.pages[0].blocks.map((b) => (b.type === 'image' ? b.src : b.text))).toEqual([
      name,
      name,
      `![x](${name})`,
    ]);
  });

  it('инжектированные hash и writeFile дают детерминированные имена', async () => {
    const hashCalls: Array<number> = [];
    const writes: Array<{ fileName: string; size: number }> = [];
    const pages = [
      pageWith('p1', [
        { id: 'b1', type: 'image', text: '', src: PNG_URL },
        { id: 'b2', type: 'image', text: '', src: OTHER_PNG_URL },
      ]),
    ];
    const opts: ExtractAssetOptions = {
      hash: async (bytes) => {
        hashCalls.push(bytes.length);
        return bytes.length === PNG_BYTES.length ? 'hash-one' : 'hash-two';
      },
      writeFile: async (fileName, bytes) => {
        writes.push({ fileName, size: bytes.length });
      },
    };
    const report = await extractDataUriAssets(pages, opts);
    expect(hashCalls).toEqual([PNG_BYTES.length, OTHER_PNG_BYTES.length]);
    expect(writes).toEqual([
      { fileName: 'assets/hash-one.png', size: PNG_BYTES.length },
      { fileName: 'assets/hash-two.png', size: OTHER_PNG_BYTES.length },
    ]);
    expect(report.assets.map((a) => a.fileName)).toEqual([
      'assets/hash-one.png',
      'assets/hash-two.png',
    ]);
    expect(report.pages[0].blocks.map((b) => b.src)).toEqual([
      'assets/hash-one.png',
      'assets/hash-two.png',
    ]);
  });

  it('синхронный writeFile и синхронный hash тоже поддерживаются', async () => {
    const pages = [pageWith('p1', [{ id: 'b1', type: 'image', text: '', src: PNG_URL }])];
    const files: string[] = [];
    const report = await extractDataUriAssets(pages, {
      hash: () => 'sync-hash',
      writeFile: (f) => {
        files.push(f);
      },
    });
    expect(files).toEqual(['assets/sync-hash.png']);
    expect(report.pages[0].blocks[0].src).toBe('assets/sync-hash.png');
  });
});

describe('assetStore: extractDataUriAssets — пропуски и ограничения', () => {
  it('небезопасный MIME остаётся как есть и попадает в skipped', async () => {
    const html = `data:text/html;base64,${b64([60, 104, 49, 62])}`;
    const pages = [
      pageWith('p1', [
        { id: 'b1', type: 'p', text: `![html](${html})` },
        { id: 'b2', type: 'image', text: '', src: html },
      ]),
    ];
    const report = await extractDataUriAssets(pages, { writeFile: () => undefined });
    expect(report.assets).toEqual([]);
    expect(report.pages[0].blocks[0].text).toBe(`![html](${html})`);
    expect(report.pages[0].blocks[1].src).toBe(html);
    expect(report.skipped).toEqual([
      expect.objectContaining({
        reason: 'unsafe-mime',
        mime: 'text/html',
        pageId: 'p1',
        blockId: 'b1',
      }),
      expect.objectContaining({ reason: 'unsafe-mime', pageId: 'p1', blockId: 'b2' }),
    ]);
  });

  it('слишком большой ассет пропускается с причиной too-large', async () => {
    const pages = [pageWith('p1', [{ id: 'b1', type: 'image', text: '', src: PNG_URL }])];
    const report = await extractDataUriAssets(pages, {
      writeFile: () => undefined,
      maxBytes: 4,
    });
    expect(report.assets).toEqual([]);
    expect(report.pages[0].blocks[0].src).toBe(PNG_URL);
    expect(report.skipped).toEqual([
      expect.objectContaining({ reason: 'too-large', size: PNG_BYTES.length }),
    ]);
  });

  it('дефолтный лимит размера — 10 МиБ', () => {
    expect(DEFAULT_MAX_ASSET_BYTES).toBe(10 * 1024 * 1024);
  });

  it('битый data URL не роняет проход и остаётся без замены (invalid)', async () => {
    const pages = [
      pageWith('p1', [
        { id: 'b1', type: 'p', text: '![битый](data:image/png;base64,@@@)' },
        { id: 'b2', type: 'image', text: '', src: OTHER_PNG_URL },
      ]),
    ];
    const report = await extractDataUriAssets(pages, { writeFile: () => undefined });
    expect(report.assets).toHaveLength(1);
    expect(report.pages[0].blocks[0].text).toBe('![битый](data:image/png;base64,@@@)');
    expect(report.pages[0].blocks[1].src).toBe(report.assets[0].fileName);
    expect(report.skipped).toEqual([
      expect.objectContaining({ reason: 'invalid', blockId: 'b1' }),
    ]);
  });

  it('лимит maxAssets: лишние уникальные ассеты пропускаются (limit), дубли — нет', async () => {
    const pages = [
      pageWith('p1', [
        { id: 'b1', type: 'image', text: '', src: PNG_URL },
        { id: 'b2', type: 'image', text: '', src: PNG_URL },
        { id: 'b3', type: 'image', text: '', src: OTHER_PNG_URL },
      ]),
    ];
    const report = await extractDataUriAssets(pages, {
      writeFile: () => undefined,
      maxAssets: 1,
    });
    expect(report.assets).toHaveLength(1);
    expect(report.pages[0].blocks[0].src).toBe(report.assets[0].fileName);
    expect(report.pages[0].blocks[1].src).toBe(report.assets[0].fileName);
    expect(report.pages[0].blocks[2].src).toBe(OTHER_PNG_URL);
    expect(report.skipped).toHaveLength(1);
    expect(report.skipped[0]).toMatchObject({ reason: 'limit', pageId: 'p1', blockId: 'b3' });
  });

  it('maxAssets: 0 — ни один ассет не сохраняется', async () => {
    let writes = 0;
    const pages = [pageWith('p1', [{ id: 'b1', type: 'image', text: '', src: PNG_URL }])];
    const report = await extractDataUriAssets(pages, {
      writeFile: () => {
        writes++;
      },
      maxAssets: 0,
    });
    expect(writes).toBe(0);
    expect(report.assets).toEqual([]);
    expect(report.skipped[0]).toMatchObject({ reason: 'limit' });
  });

  it('без writeFile бросает ошибку', async () => {
    await expect(
      extractDataUriAssets([], {} as unknown as ExtractAssetOptions),
    ).rejects.toThrow(/writeFile/);
  });

  it('ошибка writeFile прерывает проход (не глотается)', async () => {
    const pages = [pageWith('p1', [{ id: 'b1', type: 'image', text: '', src: PNG_URL }])];
    await expect(
      extractDataUriAssets(pages, {
        writeFile: async () => {
          throw new Error('диск переполнен');
        },
      }),
    ).rejects.toThrow('диск переполнен');
  });
});
