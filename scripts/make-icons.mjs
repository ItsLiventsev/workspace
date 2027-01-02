// Генерация PNG-иконок PWA из векторного исходника src/favicon.svg.
// Требуется установленный Playwright Chromium (node_modules/playwright-core + браузер в кэше).
// Перегенерировать: node scripts/make-icons.mjs
// Результат: src/icons/icon-192.png, src/icons/icon-512.png, src/icons/apple-touch-icon.png
// (opaque-фон #161616 — как у прямоугольника в SVG, чтобы иконки подходили для
// purpose "any maskable" и apple-touch-icon без прозрачных углов).
import { chromium } from 'playwright-core';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SVG_PATH = path.join(ROOT, 'src', 'favicon.svg');
const OUT_DIR = path.join(ROOT, 'src', 'icons');
const BG = '#161616';

const TARGETS = [
  { file: 'icon-192.png', size: 192 },
  { file: 'icon-512.png', size: 512 },
  { file: 'apple-touch-icon.png', size: 180 },
];

const svg = await readFile(SVG_PATH, 'utf8');
await mkdir(OUT_DIR, { recursive: true });

const browser = await chromium.launch();
try {
  for (const { file, size } of TARGETS) {
    const page = await browser.newPage({
      viewport: { width: size, height: size },
      deviceScaleFactor: 1,
    });
    await page.setContent(
      `<!doctype html><html><head><style>
        html,body{margin:0;padding:0;width:${size}px;height:${size}px;background:${BG};overflow:hidden}
        svg{display:block;width:${size}px;height:${size}px}
      </style></head><body>${svg}</body></html>`,
      { waitUntil: 'load' },
    );
    const png = await page.screenshot({ type: 'png' });
    const outPath = path.join(OUT_DIR, file);
    await writeFile(outPath, png);
    console.log(`${file} — ${size}x${size} (${png.length} байт) → ${path.relative(ROOT, outPath)}`);
    await page.close();
  }
} finally {
  await browser.close();
}
