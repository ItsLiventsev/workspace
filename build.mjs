// Сборка itsnotes: один самодостаточный HTML-файл (dist/itsnotes.html)
// со встроенными CSS, JS, шрифтами и favicon. Внешних сетевых зависимостей нет.
import { build } from 'esbuild';
import { readFile, writeFile, mkdir, readdir, watch as fsWatch } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(ROOT, 'src');
const OUT = path.join(ROOT, 'dist');
const TEMPLATE = path.join(SRC, 'index.html');
const OUT_FILE = path.join(OUT, 'itsnotes.html');
const MCP_OUT_FILE = path.join(OUT, 'mcp-server.mjs');
const CLI_OUT_FILE = path.join(OUT, 'itsnotes-cli.mjs');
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

  // Детерминированный выбор выходных файлов esbuild: ровно один .js и один .css.
  const jsFile = result.outputFiles.find((f) => f.path.endsWith('.js'));
  const cssFile = result.outputFiles.find((f) => f.path.endsWith('.css'));
  if (!jsFile) throw new Error('esbuild не вернул JS-бандл (.js)');
  if (!cssFile) throw new Error('esbuild не вернул CSS-бандл (.css)');
  const js = jsFile.text;
  const css = cssFile.text;

  const faviconSvg = await readFile(path.join(SRC, 'favicon.svg'), 'utf8');
  const favicon = `data:image/svg+xml;base64,${Buffer.from(faviconSvg).toString('base64')}`;
  const manifest = await readFile(path.join(SRC, 'manifest.webmanifest'), 'utf8');

  // CSP: хеш считается от точного содержимого встроенного скрипта.
  // Сеть: https для WebDAV/OpenRouter/OpenAI, http только на localhost/127.0.0.1 (Ollama).
  // img/media/frame: data: и blob: нужны для локальных вложений (PDF-превью, картинки), https — для внешних.
  const jsHash = createHash('sha256').update(js, 'utf8').digest('base64');
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'sha256-${jsHash}'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' data: blob: https:",
    "frame-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' https: http://localhost:* http://127.0.0.1:*",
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
  // Fail-fast: молчаливый no-op при отсутствии маркера оставил бы шаблон несобранным.
  const REQUIRED_MARKERS = ['<!--FAVICON-->', '<!--PWA-->', '<!--CSP-->', '/*__CSS__*/', '/*__JS__*/'];
  for (const marker of REQUIRED_MARKERS) {
    if (!html.includes(marker)) {
      throw new Error(`шаблон ${path.relative(ROOT, TEMPLATE)} не содержит обязательный маркер ${marker}`);
    }
  }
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
  // PNG-иконки PWA (192/512/180) копируются из src/icons/ в корень dist/.
  const ICONS_SRC = path.join(SRC, 'icons');
  const iconFiles = (await readdir(ICONS_SRC)).filter((f) => f.endsWith('.png')).sort();
  for (const iconFile of iconFiles) {
    await writeFile(
      path.join(OUT, iconFile),
      await readFile(path.join(ICONS_SRC, iconFile)),
    );
  }
  await writeFile(
    path.join(OUT, 'sw.js'),
    `// Service worker itsnotes: кэш оболочки приложения (сеть → кэш, офлайн — из кэша).
const CACHE = 'itsnotes-${htmlHash}';
const ASSETS = ['./itsnotes.html', './manifest.webmanifest', './icon.svg', ${iconFiles.map((f) => `'./${f}'`).join(', ')}];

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

// Третья сборка: CLI для vault itsnotes (dist/itsnotes-cli.mjs) — search | lint | ingest.
async function buildCli() {
  const result = await build({
    entryPoints: [path.join(SRC, 'core', 'cli.ts')],
    outfile: CLI_OUT_FILE,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    minify: false,
    write: false,
    logLevel: 'silent',
  });
  const out = result.outputFiles.find((f) => f.path.endsWith('.mjs')) ?? result.outputFiles[0];
  if (!out) throw new Error('сборка CLI не дала выходного файла');
  await mkdir(OUT, { recursive: true });
  await writeFile(CLI_OUT_FILE, out.text, 'utf8');
  return { bytes: Buffer.byteLength(out.text, 'utf8') };
}

async function main() {
  const { bytes } = await buildOnce();
  console.log(`itsnotes.html — ${(bytes / 1024).toFixed(1)} КБ → dist/itsnotes.html`);
  const mcp = await buildMcpServer();
  console.log(`mcp-server.mjs — ${(mcp.bytes / 1024).toFixed(1)} КБ → dist/mcp-server.mjs`);
  const cli = await buildCli();
  console.log(`itsnotes-cli.mjs — ${(cli.bytes / 1024).toFixed(1)} КБ → dist/itsnotes-cli.mjs`);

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
          const c = await buildCli();
          console.log(
            `пересобрано — HTML ${(r.bytes / 1024).toFixed(1)} КБ, MCP ${(m.bytes / 1024).toFixed(1)} КБ, CLI ${(c.bytes / 1024).toFixed(1)} КБ`,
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
