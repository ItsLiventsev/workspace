/**
 * itsnotes CLI (Wave 4): search | lint | ingest для CI и агентов.
 *
 * Ядро команд работает поверх абстракции файлов `<path> -> содержимое`
 * (`pages/<slug>.md` — страницы vault; произвольные ключи — исходники ingest),
 * что делает вызовы герметичными в тестах. Node-адаптер `runMain` читает
 * реальную папку vault (`--vault <dir>`, env `ITSNOTES_VAULT`, cwd) и записывает
 * обратно только новые/изменённые `pages/*.md`.
 *
 * Весь вывод CLI — английский ASCII (i18n-проверка сканирует src).
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePage, serializePage, slugifyTitle } from './md';
import { searchBm25 } from './search';
import { pageAllTags, pageWikiLinks } from './wiki';
import { clipHtmlToPage, extractClipMetadata } from './webClipper';
import { newId } from './ids';
import type { Block, Page } from './types';

/* ------------------------------------------------------------------ */
/* Типы и io                                                           */
/* ------------------------------------------------------------------ */

export interface CliIo {
  /** Файлы vault и исходники: ключ — путь (прямые слэши), значение — содержимое. */
  files: Record<string, string>;
  stdout: (line: string) => void;
  stderr: (line: string) => void;
  cwd?: string;
  /** Дополнительное чтение источника ingest вне карты файлов (Node-адаптер). */
  readFile?: (filePath: string) => string;
}

export interface CliMainOptions {
  stdout?: (line: string) => void;
  stderr?: (line: string) => void;
  cwd?: string;
  env?: Record<string, string | undefined>;
}

const PAGES_PATH_RE = /^pages\/.+\.md$/i;

/* ------------------------------------------------------------------ */
/* Справка и разбор аргументов                                         */
/* ------------------------------------------------------------------ */

export function cliUsage(): string {
  return [
    'itsnotes CLI — vault search, lint and ingest for CI and agents',
    '',
    'Usage:',
    '  itsnotes search <query> [--json] [--limit N] [--vault <dir>]',
    '  itsnotes lint [--json] [--fail-on-issues] [--vault <dir>]',
    '  itsnotes ingest <path> [--title <title>] [--tags a,b] [--json] [--vault <dir>]',
    '  itsnotes --help',
    '',
    'Options:',
    '  --vault <dir>     vault directory (default: ITSNOTES_VAULT or current directory)',
    '  --json            machine-readable JSON output',
    '  --limit <n>       maximum results for search',
    '  --fail-on-issues  exit 1 when lint finds issues',
    '  --title <title>   page title for ingest',
    '  --tags <a,b>      comma-separated tags for ingest',
    '  --help, -h        show this help',
  ].join('\n');
}

class UsageError extends Error {}

interface ParsedCommandArgs {
  positionals: string[];
  json: boolean;
  limit?: number;
  failOnIssues: boolean;
  title?: string;
  tags?: string;
  help: boolean;
  vault?: string;
}

function takeValue(args: string[], index: number, flag: string): { value: string; next: number } {
  const arg = args[index];
  const eq = arg.indexOf('=');
  if (eq >= 0) {
    const value = arg.slice(eq + 1);
    if (value.trim() === '') throw new UsageError(`${flag} requires a value`);
    return { value, next: index };
  }
  const value = args[index + 1];
  if (value === undefined || value.trim() === '' || value.startsWith('--')) {
    throw new UsageError(`${flag} requires a value`);
  }
  return { value, next: index + 1 };
}

function parseCommandArgs(command: string, args: string[]): ParsedCommandArgs {
  const out: ParsedCommandArgs = {
    positionals: [],
    json: false,
    failOnIssues: false,
    help: false,
  };
  let restPositional = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (restPositional) {
      out.positionals.push(arg);
      continue;
    }
    if (arg === '--') {
      restPositional = true;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      out.help = true;
      continue;
    }
    if (arg === '--json') {
      out.json = true;
      continue;
    }
    if (arg === '--fail-on-issues') {
      if (command !== 'lint') throw new UsageError(`unknown option for ${command}: ${arg}`);
      out.failOnIssues = true;
      continue;
    }
    if (arg === '--vault' || arg.startsWith('--vault=')) {
      const res = takeValue(args, i, '--vault');
      out.vault = res.value;
      i = res.next;
      continue;
    }
    if (arg === '--limit' || arg.startsWith('--limit=')) {
      if (command !== 'search') throw new UsageError(`unknown option for ${command}: ${arg}`);
      const res = takeValue(args, i, '--limit');
      i = res.next;
      const n = Number(res.value);
      if (!Number.isInteger(n) || n < 1) throw new UsageError('--limit must be a positive integer');
      out.limit = n;
      continue;
    }
    if (arg === '--title' || arg.startsWith('--title=')) {
      if (command !== 'ingest') throw new UsageError(`unknown option for ${command}: ${arg}`);
      const res = takeValue(args, i, '--title');
      out.title = res.value;
      i = res.next;
      continue;
    }
    if (arg === '--tags' || arg.startsWith('--tags=')) {
      if (command !== 'ingest') throw new UsageError(`unknown option for ${command}: ${arg}`);
      const res = takeValue(args, i, '--tags');
      out.tags = res.value;
      i = res.next;
      continue;
    }
    if (arg.startsWith('-') && arg !== '-') {
      throw new UsageError(`unknown option: ${arg}`);
    }
    out.positionals.push(arg);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Загрузка страниц vault                                              */
/* ------------------------------------------------------------------ */

interface VaultRecord {
  path: string;
  page: Page;
}

function collectPages(files: Record<string, string>): VaultRecord[] {
  const keys = Object.keys(files)
    .filter((key) => PAGES_PATH_RE.test(key))
    .sort();
  const out: VaultRecord[] = [];
  for (const key of keys) {
    const markdown = files[key] ?? '';
    const fileName = key.slice(key.lastIndexOf('/') + 1);
    const page = parsePage(markdown, fileName);
    out.push({ path: key, page: { ...page, fileName } });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* search                                                              */
/* ------------------------------------------------------------------ */

function normalizeLimit(value: number | undefined, fallback: number): number {
  return value ?? fallback;
}

function runSearch(args: ParsedCommandArgs, io: CliIo): number {
  const query = args.positionals.join(' ').trim();
  if (!query) {
    io.stderr('itsnotes search: missing query');
    return 2;
  }
  const records = collectPages(io.files);
  const byPage = new Map<Page, string>();
  for (const rec of records) byPage.set(rec.page, rec.path);
  const pages = records.map((rec) => rec.page);
  const limit = normalizeLimit(args.limit, 20);
  const hits = searchBm25(pages, query, { limit });
  const results = hits.map((hit) => {
    const pathValue = byPage.get(hit.page) ?? `pages/${hit.page.fileName ?? hit.page.id}`;
    return {
      path: pathValue,
      title: hit.page.title,
      where: hit.where,
      snippet: hit.snippet,
      score: hit.score,
      ...(hit.blockId !== undefined ? { blockId: hit.blockId } : {}),
    };
  });
  if (args.json) {
    io.stdout(JSON.stringify(results));
    return 0;
  }
  for (const res of results) {
    io.stdout(`${res.path} - ${res.title}`);
  }
  return 0;
}

/* ------------------------------------------------------------------ */
/* lint                                                                */
/* ------------------------------------------------------------------ */

export interface LintBrokenLink {
  from: string;
  target: string;
}

export interface LintDuplicateTag {
  tag: string;
  variants: string[];
}

export interface LintReport {
  ok: boolean;
  counts: {
    pages: number;
    brokenLinks: number;
    orphans: number;
    duplicateTags: number;
  };
  brokenLinks: LintBrokenLink[];
  orphans: string[];
  duplicateTags: LintDuplicateTag[];
}

export function lintVault(files: Record<string, string>): LintReport {
  const records = collectPages(files);
  const lower = (s: string): string => (s ?? '').trim().toLowerCase();

  const pathByTitle = new Map<string, string>();
  for (const rec of records) {
    const key = lower(rec.page.title);
    if (key && !pathByTitle.has(key)) pathByTitle.set(key, rec.path);
  }

  const brokenLinks: LintBrokenLink[] = [];
  const brokenSeen = new Set<string>();
  const outgoing = new Map<string, Set<string>>();
  const incoming = new Map<string, Set<string>>();
  for (const rec of records) {
    outgoing.set(rec.path, new Set());
    incoming.set(rec.path, new Set());
  }

  for (const rec of records) {
    for (const target of pageWikiLinks(rec.page)) {
      const targetKey = lower(target);
      if (!targetKey) continue;
      const targetPath = pathByTitle.get(targetKey);
      if (!targetPath) {
        const dedupe = `${rec.path}\u0000${target}`;
        if (!brokenSeen.has(dedupe)) {
          brokenSeen.add(dedupe);
          brokenLinks.push({ from: rec.path, target });
        }
        continue;
      }
      if (targetPath === rec.path) continue;
      outgoing.get(rec.path)?.add(targetPath);
      incoming.get(targetPath)?.add(rec.path);
    }
  }

  const orphans = records
    .filter((rec) => {
      const outSet = outgoing.get(rec.path);
      const inSet = incoming.get(rec.path);
      return (outSet ? outSet.size : 0) === 0 && (inSet ? inSet.size : 0) === 0;
    })
    .map((rec) => rec.path)
    .sort();

  const tagVariants = new Map<string, Map<string, Set<string>>>();
  for (const rec of records) {
    for (const tag of pageAllTags(rec.page)) {
      const display = (tag ?? '').trim();
      if (!display) continue;
      const key = display.toLowerCase();
      let variants = tagVariants.get(key);
      if (!variants) {
        variants = new Map();
        tagVariants.set(key, variants);
      }
      let pagesFor = variants.get(display);
      if (!pagesFor) {
        pagesFor = new Set();
        variants.set(display, pagesFor);
      }
      pagesFor.add(rec.path);
    }
  }

  const duplicateTags: LintDuplicateTag[] = [];
  for (const [key, variants] of tagVariants) {
    if (variants.size <= 1) continue;
    duplicateTags.push({ tag: key, variants: [...variants.keys()].sort() });
  }
  duplicateTags.sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));

  brokenLinks.sort((a, b) =>
    a.from < b.from ? -1 : a.from > b.from ? 1 : a.target < b.target ? -1 : a.target > b.target ? 1 : 0,
  );

  const ok = brokenLinks.length === 0 && orphans.length === 0 && duplicateTags.length === 0;
  return {
    ok,
    counts: {
      pages: records.length,
      brokenLinks: brokenLinks.length,
      orphans: orphans.length,
      duplicateTags: duplicateTags.length,
    },
    brokenLinks,
    orphans,
    duplicateTags,
  };
}

function runLint(args: ParsedCommandArgs, io: CliIo): number {
  if (args.positionals.length > 0) {
    io.stderr(`itsnotes lint: unexpected argument: ${args.positionals[0]}`);
    return 2;
  }
  const report = lintVault(io.files);
  if (args.json) {
    io.stdout(JSON.stringify(report));
  } else if (report.ok) {
    io.stdout('No issues found.');
  } else {
    if (report.brokenLinks.length > 0) {
      io.stdout(`Broken wiki links (${report.brokenLinks.length}):`);
      for (const item of report.brokenLinks) {
        io.stdout(`  ${item.from} -> [[${item.target}]]`);
      }
    }
    if (report.orphans.length > 0) {
      io.stdout(`Orphan pages (${report.orphans.length}):`);
      for (const p of report.orphans) io.stdout(`  ${p}`);
    }
    if (report.duplicateTags.length > 0) {
      io.stdout(`Duplicate tags (${report.duplicateTags.length}):`);
      for (const item of report.duplicateTags) {
        io.stdout(`  ${item.tag}: ${item.variants.join(', ')}`);
      }
    }
  }
  if (args.failOnIssues && !report.ok) return 1;
  return 0;
}

/* ------------------------------------------------------------------ */
/* ingest                                                              */
/* ------------------------------------------------------------------ */

function normalizeTagList(input: string | undefined): string[] {
  if (!input) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of input.split(',')) {
    const tag = part.trim().replace(/^#+/, '').trim();
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

function mergeTags(base: unknown, extra: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (raw: unknown): void => {
    if (typeof raw !== 'string') return;
    const tag = raw.trim().replace(/^#+/, '').trim();
    if (!tag) return;
    const key = tag.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(tag);
  };
  if (Array.isArray(base)) for (const t of base) add(t);
  for (const t of extra) add(t);
  return out;
}

function extractFrontmatterTitle(content: string): string | undefined {
  if (!content.startsWith('---')) return undefined;
  const end = content.indexOf('\n---', 3);
  if (end < 0) return undefined;
  const head = content.slice(3, end);
  const m = /^title:\s*(.*)$/m.exec(head);
  if (!m) return undefined;
  const raw = (m[1] ?? '').trim();
  if (!raw) return undefined;
  if (raw.startsWith('"') || raw.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === 'string' && parsed.trim()) return parsed.trim();
    } catch {
      /* ignore malformed frontmatter value */
    }
  }
  return raw;
}

function firstHeadingTitle(page: Page): string | undefined {
  for (const b of page.blocks ?? []) {
    if (b.type === 'h1' || b.type === 'h2' || b.type === 'h3') {
      const t = (b.text ?? '').trim();
      if (t) return t;
    }
  }
  return undefined;
}

function textToBlocks(content: string): Block[] {
  const paragraphs = content
    .replace(/^\ufeff/, '')
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n/);
  const blocks: Block[] = [];
  for (const para of paragraphs) {
    const text = para
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .join(' ')
      .trim();
    if (!text) continue;
    blocks.push({ id: newId(), type: 'p', text });
  }
  if (blocks.length === 0) blocks.push({ id: newId(), type: 'p', text: '' });
  return blocks;
}

function resolveSource(
  sourcePath: string,
  io: CliIo,
  cwd: string,
): string | undefined {
  const norm = sourcePath.replace(/\\/g, '/');
  const candidates = new Set<string>([
    sourcePath,
    norm,
    path.posix.normalize(norm),
    path.resolve(cwd, sourcePath).replace(/\\/g, '/'),
  ]);
  for (const cand of candidates) {
    if (Object.prototype.hasOwnProperty.call(io.files, cand)) return io.files[cand];
  }
  if (io.readFile) return io.readFile(sourcePath);
  return undefined;
}

function uniquePageSlug(base: string, files: Record<string, string>): string {
  const taken = new Set<string>();
  for (const key of Object.keys(files)) {
    const m = /^pages\/(.+)\.md$/i.exec(key);
    if (m) taken.add(m[1].toLowerCase());
  }
  let safeBase = base.trim();
  if (!safeBase || safeBase === '.' || safeBase === '..') safeBase = 'Untitled';
  let candidate = safeBase;
  let i = 2;
  while (taken.has(candidate.toLowerCase())) {
    candidate = `${safeBase} ${i}`;
    i += 1;
  }
  return candidate;
}

function basenameNoExt(sourcePath: string): string {
  const base = sourcePath.replace(/\\/g, '/').split('/').pop() ?? '';
  const withoutExt = base.replace(/\.[^./]+$/, '');
  return withoutExt.trim() || base.trim() || 'Untitled';
}

function runIngest(args: ParsedCommandArgs, io: CliIo): number {
  if (args.positionals.length === 0) {
    io.stderr('itsnotes ingest: missing source path');
    return 2;
  }
  if (args.positionals.length > 1) {
    io.stderr(`itsnotes ingest: unexpected argument: ${args.positionals[1]}`);
    return 2;
  }
  const sourcePath = args.positionals[0];
  const cwd = io.cwd ?? process.cwd();
  let content: string | undefined;
  try {
    content = resolveSource(sourcePath, io, cwd);
  } catch (err) {
    io.stderr(`itsnotes ingest: cannot read ${sourcePath}: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
  if (content === undefined) {
    io.stderr(`itsnotes ingest: source not found: ${sourcePath}`);
    return 1;
  }

  const ext = (path.extname(sourcePath).toLowerCase() || '.txt').replace(/^\./, '');
  const nowIso = new Date().toISOString();
  const extraTags = normalizeTagList(args.tags);
  const fallbackTitle = basenameNoExt(sourcePath);

  let title = args.title?.trim() || '';
  let tags: string[] = extraTags;
  let blocks: Block[];
  let properties: Record<string, string> | undefined;
  let icon: string | undefined;
  let iconColor: string | undefined;

  if (ext === 'md' || ext === 'markdown') {
    const parsed = parsePage(content);
    if (!title) title = extractFrontmatterTitle(content) ?? firstHeadingTitle(parsed) ?? fallbackTitle;
    tags = mergeTags(parsed.tags, extraTags);
    blocks = parsed.blocks;
    properties = parsed.properties;
    icon = parsed.icon;
    iconColor = parsed.iconColor;
  } else if (ext === 'html' || ext === 'htm') {
    const meta = extractClipMetadata(content, '');
    if (!title) title = (meta.title || '').trim() || fallbackTitle;
    const clipped = clipHtmlToPage(content, {
      url: meta.canonical || '',
      title,
      tags: mergeTags(extraTags, []),
      now: nowIso,
    });
    blocks = clipped.page.blocks;
    tags = mergeTags(clipped.page.tags, extraTags);
    properties = clipped.page.properties;
  } else {
    if (!title) title = fallbackTitle;
    blocks = textToBlocks(content);
  }

  if (!title) title = fallbackTitle;
  const slug = uniquePageSlug(slugifyTitle(title), io.files);
  const targetPath = `pages/${slug}.md`;
  const page: Page = {
    id: newId('p'),
    title,
    ...(icon ? { icon } : {}),
    ...(iconColor ? { iconColor } : {}),
    tags,
    blocks,
    created: nowIso,
    edited: nowIso,
    ...(properties && Object.keys(properties).length ? { properties } : {}),
  };
  const markdown = serializePage(page);
  io.files[targetPath] = markdown;

  if (args.json) {
    io.stdout(
      JSON.stringify({
        path: targetPath,
        title,
        tags,
        blocks: page.blocks.length,
      }),
    );
  } else {
    io.stdout(targetPath);
  }
  return 0;
}

/* ------------------------------------------------------------------ */
/* Диспетчер                                                           */
/* ------------------------------------------------------------------ */

/**
 * Выполняет команду CLI над картой файлов.
 * Возвращает код выхода: 0 — успех, 1 — находки lint/fail-on-issues или ошибка ingest,
 * 2 — ошибка аргументов/неизвестная команда.
 */
export function runCli(argv: string[], io: CliIo): number {
  const args = Array.isArray(argv) ? argv.map((a) => String(a)) : [];
  if (args.length === 0) {
    io.stderr(cliUsage());
    return 2;
  }
  if (args[0] === '--help' || args[0] === '-h') {
    io.stdout(cliUsage());
    return 0;
  }
  const command = args[0];
  if (!['search', 'lint', 'ingest'].includes(command)) {
    if (command.startsWith('-')) {
      io.stderr(`itsnotes: unknown option: ${command}`);
    } else {
      io.stderr(`itsnotes: unknown command: ${command}`);
    }
    io.stderr(cliUsage());
    return 2;
  }

  let parsed: ParsedCommandArgs;
  try {
    parsed = parseCommandArgs(command, args.slice(1));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    io.stderr(`itsnotes ${command}: ${message}`);
    return 2;
  }
  if (parsed.help) {
    io.stdout(cliUsage());
    return 0;
  }

  if (!io.files) io.files = {};
  if (command === 'search') return runSearch(parsed, io);
  if (command === 'lint') return runLint(parsed, io);
  return runIngest(parsed, io);
}

/* ------------------------------------------------------------------ */
/* Node-адаптер                                                        */
/* ------------------------------------------------------------------ */

/** Проверяет, запущен ли этот файл напрямую (`node ...itsnotes-cli.mjs`), корректно для Windows. */
export function isDirectRun(argv1: string | undefined, moduleUrl: string): boolean {
  if (typeof argv1 !== 'string' || argv1 === '') return false;
  const canonical = (p: string): string => {
    let resolved = path.resolve(p);
    try {
      resolved = realpathSync(resolved);
    } catch {
      /* файл может быть недоступен для realpath — сравниваем как есть */
    }
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  try {
    const modulePath = fileURLToPath(moduleUrl);
    return canonical(modulePath) === canonical(argv1);
  } catch {
    return false;
  }
}

function extractVaultFromArgv(argv: string[]): string | undefined {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') break;
    if (arg === '--vault') {
      const next = argv[i + 1];
      if (next !== undefined && next.trim() !== '' && !next.startsWith('--')) return next;
      return undefined;
    }
    if (arg.startsWith('--vault=')) {
      const value = arg.slice('--vault='.length);
      return value.trim() === '' ? undefined : value;
    }
  }
  return undefined;
}

function loadVaultFiles(vaultRoot: string): { files: Record<string, string>; error?: string } {
  const files: Record<string, string> = {};
  const pagesDir = path.join(vaultRoot, 'pages');
  if (!existsSync(pagesDir)) return { files };
  try {
    if (!statSync(pagesDir).isDirectory()) {
      return { files, error: `pages is not a directory: ${pagesDir}` };
    }
    const names = readdirSync(pagesDir)
      .filter((name) => /\.md$/i.test(name))
      .sort();
    for (const name of names) {
      const full = path.join(pagesDir, name);
      try {
        if (!statSync(full).isFile()) continue;
        files[`pages/${name}`] = readFileSync(full, 'utf8');
      } catch {
        /* skip unreadable file */
      }
    }
  } catch (err) {
    return { files, error: err instanceof Error ? err.message : String(err) };
  }
  return { files };
}

/**
 * Node-адаптер: читает `<vault>/pages/*.md` в карту файлов, выполняет команду
 * и записывает обратно новые/изменённые страницы. Возвращает код выхода.
 */
export function runMain(argv: string[], options: CliMainOptions = {}): number {
  const cwd = options.cwd ?? process.cwd();
  const env = options.env ?? process.env;
  const stdout = options.stdout ?? ((line: string): void => void process.stdout.write(`${line}\n`));
  const stderr = options.stderr ?? ((line: string): void => void process.stderr.write(`${line}\n`));

  const vaultArg = extractVaultFromArgv(argv);
  const vaultRaw = vaultArg ?? env.ITSNOTES_VAULT?.trim() ?? '';
  const vaultRoot = path.resolve(cwd, vaultRaw || cwd);

  // Справка и ошибки аргументов не требуют чтения vault.
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
    return runCli(argv, { files: {}, stdout, stderr, cwd });
  }

  const loaded = loadVaultFiles(vaultRoot);
  if (loaded.error) {
    stderr(`itsnotes: cannot read vault: ${loaded.error}`);
    return 2;
  }
  const files = loaded.files;
  const snapshot = new Map<string, string>(Object.entries(files));

  const io: CliIo = {
    files,
    stdout,
    stderr,
    cwd,
    readFile: (filePath: string): string => readFileSync(path.resolve(cwd, filePath), 'utf8'),
  };
  const code = runCli(argv, io);

  for (const [key, value] of Object.entries(files)) {
    if (!PAGES_PATH_RE.test(key)) continue;
    if (snapshot.get(key) === value) continue;
    const target = path.join(vaultRoot, ...key.split('/'));
    try {
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, value, 'utf8');
    } catch (err) {
      stderr(`itsnotes: cannot write ${key}: ${err instanceof Error ? err.message : String(err)}`);
      return 1;
    }
  }
  return code;
}

export { runMain as main };

if (isDirectRun(process.argv[1], import.meta.url)) {
  try {
    process.exitCode = runMain(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`itsnotes: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  }
}
