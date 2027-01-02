import { tr } from './i18n';
/**
 * Автономный офлайн-HTML-сайт/страница из набора страниц itsnotes.
 *
 * Один самодостаточный HTML-файл без внешних зависимостей и CDN:
 * боковая навигация по страницам (с учётом вложенности), оглавление из
 * заголовков, клиентский поиск, светлая/тёмная тема и кнопка печати.
 */

import { escapeHtml } from './render';
import { renderPageFragment } from './exporters';
import type { Block, Page } from './types';

export interface StandaloneOptions {
  /** Название сайта/документа (по умолчанию — заголовок единственной страницы или itsnotes). */
  title?: string;
  lang?: string;
  /** Начальная тема: auto (по системе), light или dark. */
  theme?: 'auto' | 'light' | 'dark';
  /** Показывать поиск по страницам (по умолчанию true). */
  includeSearch?: boolean;
  /** Показывать оглавление страницы из заголовков (по умолчанию true). */
  includeToc?: boolean;
  /** Показывать кнопку печати (по умолчанию true). */
  includePrint?: boolean;
  /** Показывать переключатель темы (по умолчанию true). */
  includeThemeToggle?: boolean;
  description?: string;
}

export interface HeadingAnchor {
  level: number;
  id: string;
  text: string;
}

interface OrderedPage {
  page: Page;
  depth: number;
  key: string;
}

function pageKey(page: Page): string {
  return (page.fileName ?? page.id ?? '').trim();
}

function pageTitle(page: Page): string {
  return (page.title ?? '').trim() || tr("Без названия");
}

function decodeEntities(s: string): string {
  return (s ?? '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&');
}

function sketchHasItems(block: Block): boolean {
  const sketch = block.sketch;
  if (!sketch || !Array.isArray(sketch.layers)) return false;
  return sketch.layers.some((layer) => Array.isArray(layer.items) && layer.items.length > 0);
}

/** Есть ли у страницы содержимое для экспорта (пустые страницы пропускаются). */
export function isPageEmpty(page: Page): boolean {
  const blocks = page?.blocks ?? [];
  if (!blocks.length) return true;
  for (const b of blocks) {
    switch (b.type) {
      case 'divider':
      case 'pagebreak':
      case 'children':
      case 'tags':
        continue;
      case 'image':
      case 'pdf':
      case 'audio':
      case 'video':
      case 'link':
        if ((b.src ?? '').trim() || (b.caption ?? '').trim()) return false;
        continue;
      case 'canvas':
        if ((b.sketchFile ?? '').trim() || sketchHasItems(b)) return false;
        continue;
      default:
        if ((b.text ?? '').trim() || (b.caption ?? '').trim()) return false;
        break;
    }
  }
  return true;
}

/** Упорядочивает страницы деревом (родитель → потомки), сохраняя порядок входа. */
function orderVisiblePages(pages: Page[]): OrderedPage[] {
  const list = pages ?? [];
  const keys = new Set(list.map(pageKey));
  const byParent = new Map<string, Page[]>();
  const roots: Page[] = [];
  for (const p of list) {
    const parent = (p.parent ?? '').trim();
    const key = pageKey(p);
    if (parent && parent !== key && keys.has(parent)) {
      const arr = byParent.get(parent);
      if (arr) arr.push(p);
      else byParent.set(parent, [p]);
    } else {
      roots.push(p);
    }
  }
  const out: OrderedPage[] = [];
  const visited = new Set<Page>();
  const walk = (p: Page, depth: number): void => {
    if (visited.has(p)) return;
    visited.add(p);
    const key = pageKey(p);
    out.push({ page: p, depth, key });
    const kids = byParent.get(key);
    if (kids) for (const k of kids) walk(k, depth + 1);
  };
  for (const r of roots) walk(r, 0);
  // Страницы в циклах или с отсутствующим родителем — в конец, без зацикливания.
  for (const p of list) if (!visited.has(p)) walk(p, 0);
  return out;
}

/** Добавляет id заголовкам h2–h4 и собирает из них оглавление страницы. */
export function addHeadingAnchors(
  html: string,
  prefix: string,
): { html: string; toc: HeadingAnchor[] } {
  const toc: HeadingAnchor[] = [];
  let counter = 0;
  const out = (html ?? '').replace(
    /<h([1-6])(\s[^>]*)?>([\s\S]*?)<\/h\1>/gi,
    (match, lvlRaw: string, attrsRaw: string | undefined, inner: string) => {
      const level = Number(lvlRaw);
      const attrs = attrsRaw ?? '';
      const existing = /(?:^|\s)id="([^"]*)"/i.exec(attrs);
      let id: string;
      if (existing) {
        id = existing[1];
      } else {
        counter += 1;
        id = `${prefix}-h${counter}`;
      }
      const textHtml = (inner ?? '').replace(/<[^>]*>/g, '').trim();
      if (level >= 2 && level <= 4 && textHtml) {
        toc.push({ level, id, text: decodeEntities(textHtml).slice(0, 200) });
      }
      if (existing) return match;
      return `<h${level}${attrs} id="${escapeHtml(id)}">${inner}</h${level}>`;
    },
  );
  return { html: out, toc };
}

/** Переводит wiki-ссылки на внутренние якоря страниц; неизвестные — в текст. */
function rewriteWikiLinks(html: string, anchors: Map<string, string>): string {
  return (html ?? '').replace(
    /<a class="wikilink" href="#" data-wiki="([^"]*)">([\s\S]*?)<\/a>/g,
    (_match, rawTitle: string, label: string) => {
      const key = decodeEntities(rawTitle).split('#')[0].trim().toLowerCase();
      const id = anchors.get(key);
      if (!id) return `<span class="wikilink wikilink--missing">${label}</span>`;
      return `<a class="wikilink" href="#${escapeHtml(id)}" data-target="${escapeHtml(id)}">${label}</a>`;
    },
  );
}

function renderPageToc(toc: HeadingAnchor[]): string {
  if (!toc.length) return '';
  const items = toc
    .map(
      (h) =>
        `<li class="page-toc__item page-toc__item--lvl${h.level}"><a href="#${escapeHtml(h.id)}">${escapeHtml(h.text)}</a></li>`,
    )
    .join('\n');
  return tr("<nav class=\"page-toc\" aria-label=\"Оглавление страницы\"><div class=\"page-toc__title\">Содержание</div><ul class=\"page-toc__list\">\n{0}\n</ul></nav>", items);
}

const STANDALONE_CSS = `:root{color-scheme:light dark;--bg:#f6f5f1;--fg:#1c1c19;--muted:#6b6a62;--panel:#ffffff;--panel-2:#efeee8;--border:#e2e0d8;--accent:#2f5b74;--accent-soft:#e3eef4;--code-bg:#f3f2ed;--code-border:#dedcd3;--shadow:0 1px 3px rgba(0,0,0,.08);--tok-kw:#a8421c;--tok-str:#2c7450;--tok-num:#8a5a00;--tok-com:#7a7a74;--tok-fn:#2f5b74;--tok-op:#3a3a3a;--tok-punct:#626262;--tok-type:#55447a;--tok-bool:#8a5a00;--tok-key:#2f5b74;--tok-tag:#a8421c;--tok-attr:#8a5a00;--tok-var:#55447a;--tok-prop:#2f5b74;--tok-meta:#8b3a62;--tok-ins:#2c7450;--tok-del:#a8421c}
:root[data-theme="dark"]{--bg:#171715;--fg:#e9e7e0;--muted:#a09e95;--panel:#20201d;--panel-2:#2a2a26;--border:#363530;--accent:#8ec1db;--accent-soft:#24333d;--code-bg:#24241f;--code-border:#3a3933;--shadow:0 1px 3px rgba(0,0,0,.4);--tok-kw:#ff9c73;--tok-str:#8fd3a8;--tok-num:#e2b56a;--tok-com:#8f8d84;--tok-fn:#8ec1db;--tok-op:#d0cec6;--tok-punct:#a5a39a;--tok-type:#c0a8e6;--tok-bool:#e2b56a;--tok-key:#8ec1db;--tok-tag:#ff9c73;--tok-attr:#e2b56a;--tok-var:#c0a8e6;--tok-prop:#8ec1db;--tok-meta:#e394bb;--tok-ins:#8fd3a8;--tok-del:#ff9c73}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#171715;--fg:#e9e7e0;--muted:#a09e95;--panel:#20201d;--panel-2:#2a2a26;--border:#363530;--accent:#8ec1db;--accent-soft:#24333d;--code-bg:#24241f;--code-border:#3a3933;--shadow:0 1px 3px rgba(0,0,0,.4);--tok-kw:#ff9c73;--tok-str:#8fd3a8;--tok-num:#e2b56a;--tok-com:#8f8d84;--tok-fn:#8ec1db;--tok-op:#d0cec6;--tok-punct:#a5a39a;--tok-type:#c0a8e6;--tok-bool:#e2b56a;--tok-key:#8ec1db;--tok-tag:#ff9c73;--tok-attr:#e2b56a;--tok-var:#c0a8e6;--tok-prop:#8ec1db;--tok-meta:#e394bb;--tok-ins:#8fd3a8;--tok-del:#ff9c73}}
*{box-sizing:border-box}
[hidden]{display:none!important}
html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--fg);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;line-height:1.5}
.layout{display:grid;grid-template-columns:300px minmax(0,1fr);min-height:100vh}
.sidebar{position:sticky;top:0;height:100vh;overflow-y:auto;background:var(--panel);border-right:1px solid var(--border);padding:20px 14px;display:flex;flex-direction:column;gap:14px}
.sidebar__brand{font-weight:700;font-size:18px;letter-spacing:-.01em;padding:0 6px;overflow-wrap:anywhere}
.sidebar__tools{display:flex;flex-direction:column;gap:8px}
.search{display:flex;flex-direction:column;gap:4px}
.search__input{width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--bg);color:var(--fg);font:inherit;font-size:13px}
.search__input:focus{outline:2px solid var(--accent);outline-offset:1px}
.search__count{font-size:11px;color:var(--muted);padding:0 2px;min-height:14px}
.sidebar__actions{display:flex;gap:6px;flex-wrap:wrap}
.btn{padding:6px 10px;border:1px solid var(--border);border-radius:8px;background:var(--panel-2);color:var(--fg);font:inherit;font-size:12px;cursor:pointer}
.btn:hover{border-color:var(--accent);color:var(--accent)}
.btn:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.nav{flex:1;min-height:0}
.nav__list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:1px}
.nav__item{padding-left:calc(var(--nav-depth,0) * 14px)}
.nav__link{display:block;padding:6px 8px;border-radius:6px;color:var(--fg);text-decoration:none;font-size:13px;overflow-wrap:anywhere}
.nav__link:hover{background:var(--panel-2)}
.nav__link.is-active{background:var(--accent-soft);color:var(--accent);font-weight:600}
.nav__empty{font-size:12px;color:var(--muted);padding:6px 8px;margin:0}
.sidebar__foot{font-size:11px;color:var(--muted);padding:0 6px}
.content{width:100%;max-width:900px;margin:0 auto;padding:32px clamp(16px,4vw,48px) 80px}
.content__empty{color:var(--muted)}
.page{background:var(--panel);border:1px solid var(--border);border-radius:12px;padding:clamp(20px,3vw,36px);margin:0 0 28px;box-shadow:var(--shadow)}
.page__title{font-size:28px;line-height:1.2;margin:0 0 14px;overflow-wrap:anywhere}
.page-toc{background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:10px 14px;margin:0 0 20px;font-size:13px}
.page-toc__title{font-weight:600;margin-bottom:4px;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted)}
.page-toc__list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}
.page-toc__item--lvl3{padding-left:14px}
.page-toc__item--lvl4{padding-left:28px}
.page-toc a{color:var(--accent);text-decoration:none}
.page-toc a:hover{text-decoration:underline}
.page__body{font-family:Georgia,'Times New Roman',serif;line-height:1.6;overflow-wrap:anywhere}
.page__body h2,.page__body h3,.page__body h4{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;line-height:1.25;margin:22px 0 8px;scroll-margin-top:16px}
.page__body h2{font-size:21px}
.page__body h3{font-size:17px}
.page__body h4{font-size:15px}
.page__body p{margin:0 0 10px}
.page__body ul,.page__body ol{margin:6px 0 12px;padding-left:24px}
.page__body li{margin:2px 0}
.page__body blockquote{border-left:3px solid var(--border);margin:10px 0;padding:2px 0 2px 14px;color:var(--muted)}
.page__body code{font-family:Consolas,'Courier New',monospace;background:var(--code-bg);border-radius:4px;padding:1px 4px;font-size:.9em}
.page__body pre.md-code{background:var(--code-bg);border:1px solid var(--code-border);border-left:3px solid var(--accent);border-radius:8px;padding:12px 14px;overflow-x:auto;font-size:13px;line-height:1.5}
.page__body pre.md-code code{background:transparent;padding:0;font-size:inherit}
.page__body table{border-collapse:collapse;width:100%;font-size:13px;margin:10px 0}
.page__body th,.page__body td{border:1px solid var(--border);padding:5px 9px;vertical-align:top;text-align:left}
.page__body th{background:var(--panel-2);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif}
.page__body hr{border:0;border-top:1px solid var(--border);margin:14px 0}
.page__body hr.md-pagebreak{display:none}
.page__body a{color:var(--accent);text-decoration:underline}
.page__body .wikilink--missing{color:var(--muted);text-decoration:underline dotted}
.page__body img{max-width:100%;height:auto;border-radius:6px}
.page__body figure{margin:12px 0}
.page__body figcaption{font-size:12px;color:var(--muted);text-align:center}
.page__body .md-callout,.page__body .callout{background:var(--accent-soft);border-radius:8px;padding:8px 12px;margin:10px 0}
.page__body .md-placeholder{color:var(--muted);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;font-size:13px}
.page__body .md-toggle{margin:10px 0}
.page__body .md-toggle summary{cursor:pointer;font-weight:600}
.page__body .md-columns{display:grid;grid-template-columns:repeat(var(--cols,2),minmax(0,1fr));gap:14px}
.page__body .md-tag{display:inline-flex;gap:4px;align-items:center;border:1px solid var(--border);background:var(--bg);color:var(--fg);border-radius:999px;padding:2px 8px;margin:2px;font:inherit;font-size:12px;cursor:default}
.page__body .md-tag__count{color:var(--muted);font-size:11px}
.page__body .inline-tag{color:var(--accent)}
.page__body .md-embed{border-left:3px solid var(--border);padding-left:12px;margin:10px 0}
.page__body .md-embed__head{font-size:12px;color:var(--muted);margin-bottom:4px}
.page__body .md-children,.page__body .md-tags{margin:10px 0}
.page__body .md-children__head,.page__body .md-tags__head{font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;margin-bottom:4px}
.page__body .preview__pdf{width:100%;height:60vh;border:1px solid var(--border);border-radius:8px}
.page__body .md-audio,.page__body .md-video{max-width:100%}
.tok-kw{color:var(--tok-kw)}.tok-str{color:var(--tok-str)}.tok-num{color:var(--tok-num)}.tok-com{color:var(--tok-com);font-style:italic}
.tok-fn{color:var(--tok-fn)}.tok-op{color:var(--tok-op)}.tok-punct{color:var(--tok-punct)}.tok-type{color:var(--tok-type)}
.tok-bool{color:var(--tok-bool);font-weight:600}.tok-key{color:var(--tok-key)}.tok-tag{color:var(--tok-tag)}.tok-attr{color:var(--tok-attr)}
.tok-var{color:var(--tok-var)}.tok-prop{color:var(--tok-prop)}.tok-meta{color:var(--tok-meta)}.tok-head{font-weight:700}
.tok-link{color:var(--tok-fn);text-decoration:underline}.tok-strong{font-weight:700}.tok-em{font-style:italic}
.tok-quote{color:var(--tok-com)}.tok-ins{color:var(--tok-ins)}.tok-del{color:var(--tok-del)}.tok-sel{color:var(--tok-kw)}.tok-builtin{color:var(--tok-meta)}
@media (max-width:760px){.layout{display:block}.sidebar{position:static;height:auto;border-right:0;border-bottom:1px solid var(--border)}.nav{max-height:40vh;overflow-y:auto}.content{padding:20px 14px 60px}}
@media print{
  body{background:#fff;color:#111}
  .layout{display:block}
  .sidebar{display:none!important}
  .content{max-width:none;margin:0;padding:0}
  .page{display:block!important;background:#fff;color:#111;border:0;border-radius:0;box-shadow:none;padding:0;margin:0;break-after:page;page-break-after:always}
  .page:last-child{break-after:auto;page-break-after:auto}
  .page[hidden]{display:block!important}
  .page-toc{break-inside:avoid;page-break-inside:avoid}
  .page__body pre.md-code{white-space:pre-wrap;overflow:visible}
  .page__body tr{break-inside:avoid;page-break-inside:avoid}
  .page__body thead{display:table-header-group}
  .page__body img{max-width:100%;height:auto}
}`;

const CLIENT_SCRIPT = tr("(function(){\n  var pageEls = Array.prototype.slice.call(document.querySelectorAll('.page'));\n  var navLinks = Array.prototype.slice.call(document.querySelectorAll('.nav__link[data-target]'));\n  var input = document.getElementById('search');\n  var count = document.getElementById('search-count');\n  var empty = document.getElementById('search-empty');\n  function setVisible(el, visible){\n    if (!el) return;\n    if (visible) el.removeAttribute('hidden');\n    else el.setAttribute('hidden', '');\n  }\n  function applySearch(q){\n    var query = (q || '').trim().toLowerCase();\n    var shown = 0;\n    pageEls.forEach(function(el){\n      var ok = !query || (el.textContent || '').toLowerCase().indexOf(query) !== -1;\n      setVisible(el, ok);\n      if (ok) shown += 1;\n    });\n    navLinks.forEach(function(a){\n      var target = document.getElementById(a.getAttribute('data-target') || '');\n      var ok = !query || (target ? !target.hasAttribute('hidden') : true);\n      var item = a.closest ? a.closest('.nav__item') : null;\n      setVisible(item || a, ok);\n    });\n    if (count) count.textContent = query ? (shown + ' из ' + pageEls.length) : '';\n    setVisible(empty, Boolean(query) && shown === 0);\n  }\n  if (input) {\n    input.addEventListener('input', function(){ applySearch(input.value); });\n    input.addEventListener('keydown', function(e){\n      if (e.key === 'Escape') { input.value = ''; applySearch(''); }\n    });\n  }\n  navLinks.forEach(function(a){\n    a.addEventListener('click', function(e){\n      var id = a.getAttribute('data-target') || '';\n      var el = document.getElementById(id);\n      if (!el || el.hasAttribute('hidden')) return;\n      e.preventDefault();\n      if (el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' });\n      navLinks.forEach(function(x){\n        if (x === a) x.classList.add('is-active');\n        else x.classList.remove('is-active');\n      });\n      try {\n        if (window.history && window.history.replaceState) window.history.replaceState(null, '', '#' + id);\n      } catch (err) {}\n    });\n  });\n  if ('IntersectionObserver' in window && pageEls.length > 0) {\n    var observer = new IntersectionObserver(function(entries){\n      entries.forEach(function(entry){\n        if (!entry.isIntersecting) return;\n        var id = entry.target.id;\n        navLinks.forEach(function(x){\n          if (x.getAttribute('data-target') === id) x.classList.add('is-active');\n          else x.classList.remove('is-active');\n        });\n      });\n    }, { rootMargin: '-15% 0px -75% 0px' });\n    pageEls.forEach(function(el){ observer.observe(el); });\n  }\n  var printBtn = document.getElementById('print-btn');\n  if (printBtn) printBtn.addEventListener('click', function(){ window.print(); });\n  var themeBtn = document.getElementById('theme-btn');\n  function currentTheme(){\n    var t = document.documentElement.getAttribute('data-theme');\n    if (t === 'dark' || t === 'light') return t;\n    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';\n    return 'light';\n  }\n  function syncTheme(){\n    if (!themeBtn) return;\n    var dark = currentTheme() === 'dark';\n    themeBtn.textContent = dark ? 'Светлая тема' : 'Тёмная тема';\n    themeBtn.setAttribute('aria-pressed', dark ? 'true' : 'false');\n  }\n  if (themeBtn) {\n    try {\n      var saved = window.localStorage.getItem('itsnotes-standalone-theme');\n      if (saved === 'dark' || saved === 'light') document.documentElement.setAttribute('data-theme', saved);\n    } catch (err) {}\n    themeBtn.addEventListener('click', function(){\n      var next = currentTheme() === 'dark' ? 'light' : 'dark';\n      document.documentElement.setAttribute('data-theme', next);\n      try { window.localStorage.setItem('itsnotes-standalone-theme', next); } catch (err) {}\n      syncTheme();\n    });\n    if (window.matchMedia) {\n      try {\n        var mq = window.matchMedia('(prefers-color-scheme: dark)');\n        if (mq.addEventListener) mq.addEventListener('change', syncTheme);\n      } catch (err) {}\n    }\n    syncTheme();\n  }\n})();");

/**
 * Собирает один самодостаточный HTML-файл со всеми страницами:
 * боковая навигация, оглавление из заголовков, поиск, темы, печать.
 */
export function exportStandaloneHtml(pages: Page[], opts: StandaloneOptions = {}): string {
  const all = Array.isArray(pages) ? pages : [];
  const visible = orderVisiblePages(all.filter((p) => p && !isPageEmpty(p)));
  const explicitTitle = (opts.title ?? '').trim();
  const siteTitle =
    explicitTitle ||
    (visible.length === 1 ? pageTitle(visible[0].page) : 'itsnotes') ||
    'itsnotes';
  const lang = opts.lang || 'ru';
  const theme = opts.theme === 'light' || opts.theme === 'dark' ? opts.theme : 'auto';
  const includeSearch = opts.includeSearch !== false;
  const includeToc = opts.includeToc !== false;
  const includePrint = opts.includePrint !== false;
  const includeThemeToggle = opts.includeThemeToggle !== false;
  const description = opts.description ?? '';
  const themeAttr = theme === 'auto' ? '' : ` data-theme="${theme}"`;

  const anchors = visible.map((_, idx) => `page-${idx + 1}`);
  const titleToAnchor = new Map<string, string>();
  visible.forEach((entry, idx) => {
    const titleKey = pageTitle(entry.page).toLowerCase();
    if (!titleToAnchor.has(titleKey)) titleToAnchor.set(titleKey, anchors[idx]);
    const idKey = (entry.page.id ?? '').trim().toLowerCase();
    if (idKey && !titleToAnchor.has(idKey)) titleToAnchor.set(idKey, anchors[idx]);
  });

  const rendered = visible.map((entry, idx) => {
    const page = entry.page;
    const anchor = anchors[idx];
    const title = pageTitle(page);
    const headed = addHeadingAnchors(renderPageFragment(page, { pages: all }), anchor);
    const body = rewriteWikiLinks(headed.html, titleToAnchor);
    const tocHtml = includeToc ? renderPageToc(headed.toc) : '';
    const pageHtml = `<article class="page" id="${anchor}" data-page-depth="${entry.depth}">
<h1 class="page__title">${escapeHtml(title)}</h1>
${tocHtml}
<div class="page__body">
${body}
</div>
</article>`;
    return { entry, anchor, title, pageHtml };
  });

  const navItems = rendered
    .map(
      (r) =>
        `<li class="nav__item" data-depth="${r.entry.depth}" style="--nav-depth:${r.entry.depth}"><a class="nav__link" href="#${r.anchor}" data-target="${r.anchor}">${escapeHtml(r.title)}</a></li>`,
    )
    .join('\n');
  const navBlock = rendered.length
    ? `<ul class="nav__list">\n${navItems}\n</ul>`
    : tr("<p class=\"nav__empty\">Страниц для экспорта нет</p>");

  const searchHtml = includeSearch
    ? tr("<div class=\"search\"><input id=\"search\" class=\"search__input\" type=\"search\" placeholder=\"Поиск по страницам\" aria-label=\"Поиск по страницам\" autocomplete=\"off\"><span id=\"search-count\" class=\"search__count\" aria-live=\"polite\"></span></div>")
    : '';
  const tools: string[] = [];
  if (includeThemeToggle) {
    tools.push(
      tr("<button id=\"theme-btn\" class=\"btn\" type=\"button\" aria-label=\"Переключить тему\">Тёмная тема</button>"),
    );
  }
  if (includePrint) {
    tools.push(tr("<button id=\"print-btn\" class=\"btn\" type=\"button\" aria-label=\"Печать\">Печать</button>"));
  }
  const actionsHtml = tools.length
    ? `<div class="sidebar__actions">${tools.join('')}</div>`
    : '';
  const searchEmptyHtml = includeSearch
    ? tr("<p id=\"search-empty\" class=\"nav__empty\" hidden>Ничего не найдено</p>")
    : '';
  const descriptionHtml = description
    ? `<meta name="description" content="${escapeHtml(description)}">\n`
    : '';
  const contentHtml = rendered.length
    ? rendered.map((r) => r.pageHtml).join('\n')
    : tr("<p class=\"content__empty\">Нет страниц с содержимым.</p>");

  return tr("<!doctype html>\n<html lang=\"{0}\"{1}>\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n{2}<title>{3}</title>\n<style>\n{4}\n</style>\n</head>\n<body>\n<div class=\"layout\">\n<aside class=\"sidebar\">\n<div class=\"sidebar__brand\">{5}</div>\n<div class=\"sidebar__tools\">\n{6}\n{7}\n</div>\n<nav class=\"nav\" aria-label=\"Страницы\">\n{8}\n{9}\n</nav>\n<div class=\"sidebar__foot\">Офлайн-копия itsnotes</div>\n</aside>\n<main class=\"content\" id=\"content\">\n{10}\n</main>\n</div>\n<script>\n{11}\n</script>\n</body>\n</html>", escapeHtml(lang), themeAttr, descriptionHtml, escapeHtml(siteTitle), STANDALONE_CSS, escapeHtml(siteTitle), searchHtml, actionsHtml, navBlock, searchEmptyHtml, contentHtml, CLIENT_SCRIPT);
}

/** Псевдоним для UI/тестов. */
export function pagesToStandaloneHtml(pages: Page[], opts: StandaloneOptions = {}): string {
  return exportStandaloneHtml(pages, opts);
}
