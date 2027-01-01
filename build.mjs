// Сборка itsnotes: один самодостаточный HTML-файл (dist/itsnotes.html)
// со встроенными CSS, JS, шрифтами и favicon. Внешних сетевых зависимостей нет.
import { build } from 'esbuild';
import { readFile, writeFile, mkdir, watch as fsWatch } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(ROOT, 'src');
const OUT = path.join(ROOT, 'dist');
const TEMPLATE = path.join(SRC, 'index.html');
const OUT_FILE = path.join(OUT, 'itsnotes.html');

async function buildOnce() {
  const result = await build({
    entryPoints: [path.join(SRC, 'main.tsx')],
    bundle: true,
    format: 'iife',
    target: ['es2020'],
    jsx: 'automatic',
    jsxImportSource: 'preact',
    minify: true,
    write: false,
    outdir: OUT,
    loader: { '.woff2': 'dataurl' },
    logLevel: 'silent',
  });

  let js = '';
  let css = '';
  for (const file of result.outputFiles) {
    if (file.path.endsWith('.js')) js = file.text;
    else if (file.path.endsWith('.css')) css = file.text;
  }

  const faviconSvg = await readFile(path.join(SRC, 'favicon.svg'), 'utf8');
  const favicon = `data:image/svg+xml;base64,${Buffer.from(faviconSvg).toString('base64')}`;

  let html = await readFile(TEMPLATE, 'utf8');
  html = html
    .replace('<!--FAVICON-->', `<link rel="icon" type="image/svg+xml" href="${favicon}">`)
    .replace('/*__CSS__*/', () => css)
    .replace('/*__JS__*/', () => js);

  await mkdir(OUT, { recursive: true });
  await writeFile(OUT_FILE, html, 'utf8');
  // дубль для Capacitor (webDir ожидает index.html)
  await writeFile(path.join(OUT, 'index.html'), html, 'utf8');

  return { bytes: Buffer.byteLength(html) };
}

async function main() {
  const { bytes } = await buildOnce();
  console.log(`itsnotes.html — ${(bytes / 1024).toFixed(1)} КБ → dist/itsnotes.html`);

  if (process.argv.includes('--watch')) {
    console.log('watch: слежу за src/ — Ctrl+C для выхода');
    let timer = null;
    const watcher = fsWatch(SRC, { recursive: true });
    for await (const event of watcher) {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        try {
          const r = await buildOnce();
          console.log(`пересобрано — ${(r.bytes / 1024).toFixed(1)} КБ`);
        } catch (e) {
          console.error('ошибка сборки:', e);
        }
      }, 120);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
