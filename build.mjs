// Сборка itsnotes: один самодостаточный HTML-файл (dist/itsnotes.html)
// со встроенными CSS, JS, шрифтами и favicon. Внешних сетевых зависимостей нет.
import { build } from 'esbuild';
import { readFile, writeFile, mkdir, watch as fsWatch } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(ROOT, 'src');
const OUT = path.join(ROOT, 'dist');
const TEMPLATE = path.join(SRC, 'index.html');
const OUT_FILE = path.join(OUT, 'itsnotes.html');
const MCP_OUT_FILE = path.join(OUT, 'mcp-server.mjs');
const SIZE_WARN_BYTES = 2 * 1024 * 1024;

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
  const manifest = await readFile(path.join(SRC, 'manifest.webmanifest'), 'utf8');

  // CSP: хеш считается от точного содержимого встроенного скрипта.
  const jsHash = createHash('sha256').update(js, 'utf8').digest('base64');
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'sha256-${jsHash}'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https: http:",
    "media-src 'self' data: blob: https: http:",
    "frame-src 'self' data: blob: https: http:",
    "font-src 'self' data:",
    "connect-src 'self' https: http: ws: wss:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="${csp}">`;
  const pwaTags = [
    '<link rel="manifest" href="./manifest.webmanifest">',
    '<meta name="theme-color" content="#ffffff">',
    '<meta name="theme-color" content="#191919" media="(prefers-color-scheme: dark)">',
  ].join('');

  let html = await readFile(TEMPLATE, 'utf8');
  html = html
    .replace('<!--FAVICON-->', () => `<link rel="icon" type="image/svg+xml" href="${favicon}">`)
    .replace('<!--PWA-->', () => pwaTags)
    .replace('<!--CSP-->', () => cspMeta)
    .replace('/*__CSS__*/', () => css)
    .replace('/*__JS__*/', () => js);

  await mkdir(OUT, { recursive: true });
  await writeFile(OUT_FILE, html, 'utf8');
  // дубль для Capacitor (webDir ожидает index.html)
  await writeFile(path.join(OUT, 'index.html'), html, 'utf8');

  // Версия кэша service worker — из sha256 итогового HTML (первые 12 hex-символов).
  const htmlHash = createHash('sha256').update(html, 'utf8').digest('hex').slice(0, 12);

  // PWA-обвязка: манифест, иконка и service worker (кэширует оболочку при https/localhost).
  await writeFile(path.join(OUT, 'manifest.webmanifest'), manifest, 'utf8');
  await writeFile(path.join(OUT, 'icon.svg'), faviconSvg, 'utf8');
  await writeFile(
    path.join(OUT, 'sw.js'),
    `// Service worker itsnotes: кэш оболочки приложения (сеть → кэш, офлайн — из кэша).
const CACHE = 'itsnotes-${htmlHash}';
const ASSETS = ['./itsnotes.html', './manifest.webmanifest', './icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('./itsnotes.html', copy));
          return res;
        })
        .catch(() => caches.match('./itsnotes.html').then((r) => r || Response.error())),
    );
    return;
  }
  e.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});
`,
    'utf8',
  );

  const bytes = Buffer.byteLength(html, 'utf8');
  if (bytes > SIZE_WARN_BYTES) {
    console.warn(
      `предупреждение: itsnotes.html больше 2 МиБ (${(bytes / (1024 * 1024)).toFixed(2)} МиБ)`,
    );
  }
  return { bytes };
}

// Вторая сборка: stdio MCP-сервер над vault itsnotes (dist/mcp-server.mjs).
// Node-встроенные модули остаются внешними (platform: 'node'); исходники core бандлятся в один ESM-файл.
async function buildMcpServer() {
  const result = await build({
    entryPoints: [path.join(SRC, 'core', 'mcpServer.ts')],
    outfile: MCP_OUT_FILE,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    minify: false,
    write: false,
    logLevel: 'silent',
  });
  const out = result.outputFiles.find((f) => f.path.endsWith('.mjs')) ?? result.outputFiles[0];
  if (!out) throw new Error('сборка MCP-сервера не дала выходного файла');
  await mkdir(OUT, { recursive: true });
  await writeFile(MCP_OUT_FILE, out.text, 'utf8');
  return { bytes: Buffer.byteLength(out.text, 'utf8') };
}

async function main() {
  const { bytes } = await buildOnce();
  console.log(`itsnotes.html — ${(bytes / 1024).toFixed(1)} КБ → dist/itsnotes.html`);
  const mcp = await buildMcpServer();
  console.log(`mcp-server.mjs — ${(mcp.bytes / 1024).toFixed(1)} КБ → dist/mcp-server.mjs`);

  if (process.argv.includes('--watch')) {
    console.log('watch: слежу за src/ — Ctrl+C для выхода');
    let timer = null;
    const watcher = fsWatch(SRC, { recursive: true });
    for await (const event of watcher) {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        try {
          const r = await buildOnce();
          const m = await buildMcpServer();
          console.log(
            `пересобрано — HTML ${(r.bytes / 1024).toFixed(1)} КБ, MCP ${(m.bytes / 1024).toFixed(1)} КБ`,
          );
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
