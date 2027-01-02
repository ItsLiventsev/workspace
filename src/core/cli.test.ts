import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { cliUsage, lintVault, runCli, runMain, type CliIo } from './cli';
import { parsePage, serializePage } from './md';

function makePageMd(title: string, lines: string[], tags: string[] = []): string {
  return serializePage({
    id: 'p-test',
    title,
    tags,
    blocks: lines.map((text, i) => ({ id: `b${i}`, type: 'p' as const, text })),
  });
}

function makeHarness(files: Record<string, string> = {}, cwd?: string) {
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIo = {
    files,
    stdout: (line: string) => out.push(line),
    stderr: (line: string) => err.push(line),
    ...(cwd ? { cwd } : {}),
  };
  return {
    io,
    files,
    out,
    err,
    outText: () => out.join('\n'),
    errText: () => err.join('\n'),
  };
}

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'itsnotes-cli-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop() as string;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore cleanup errors */
    }
  }
});

describe('cli: help and dispatch', () => {
  it('prints usage for --help and exits 0', () => {
    const h = makeHarness();
    expect(runCli(['--help'], h.io)).toBe(0);
    expect(h.err).toHaveLength(0);
    const text = h.outText();
    expect(text).toContain('search');
    expect(text).toContain('lint');
    expect(text).toContain('ingest');
    expect(text).toBe(cliUsage());
  });

  it('prints usage for -h and exits 0', () => {
    const h = makeHarness();
    expect(runCli(['-h'], h.io)).toBe(0);
    expect(h.outText()).toContain('Usage:');
  });

  it('exits 2 without arguments', () => {
    const h = makeHarness();
    expect(runCli([], h.io)).toBe(2);
    expect(h.errText()).toContain('Usage:');
  });

  it('unknown command writes to stderr and exits 2', () => {
    const h = makeHarness();
    expect(runCli(['frobnicate'], h.io)).toBe(2);
    expect(h.errText()).toContain('unknown command: frobnicate');
    expect(h.out).toHaveLength(0);
  });

  it('unknown option exits 2', () => {
    const h = makeHarness();
    expect(runCli(['lint', '--bogus'], h.io)).toBe(2);
    expect(h.errText()).toContain('unknown option');
  });

  it('command-level --help prints usage and exits 0', () => {
    const h = makeHarness();
    expect(runCli(['search', '--help'], h.io)).toBe(0);
    expect(h.outText()).toContain('Usage:');
  });
});

describe('cli: search', () => {
  const files = {
    'pages/Alpha.md': makePageMd('Alpha Guide', ['General intro paragraph']),
    'pages/Beta.md': makePageMd('Beta Notes', ['Alpha appears in body only here']),
    'pages/Gamma.md': makePageMd('Gamma', ['unrelated material']),
  };

  it('finds a page by title and prints path - title', () => {
    const h = makeHarness({ ...files });
    expect(runCli(['search', 'Gamma'], h.io)).toBe(0);
    expect(h.outText()).toContain('pages/Gamma.md - Gamma');
  });

  it('finds a page by block text', () => {
    const h = makeHarness({ ...files });
    expect(runCli(['search', 'material'], h.io)).toBe(0);
    expect(h.outText()).toContain('pages/Gamma.md');
  });

  it('supports --json output with path, title, where and snippet', () => {
    const h = makeHarness({ ...files });
    expect(runCli(['search', 'intro', '--json'], h.io)).toBe(0);
    const parsed = JSON.parse(h.outText()) as Array<Record<string, unknown>>;
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed.length).toBeGreaterThan(0);
    const hit = parsed[0];
    expect(hit.path).toBe('pages/Alpha.md');
    expect(hit.title).toBe('Alpha Guide');
    expect(typeof hit.where).toBe('string');
    expect(String(hit.snippet)).toContain('intro');
  });

  it('returns exit 0 and empty output when nothing matches', () => {
    const h = makeHarness({ ...files });
    expect(runCli(['search', 'zzzznotfound'], h.io)).toBe(0);
    expect(h.out).toHaveLength(0);
    expect(h.err).toHaveLength(0);
  });

  it('respects --limit', () => {
    const h = makeHarness({ ...files });
    expect(runCli(['search', 'Alpha', '--json', '--limit', '1'], h.io)).toBe(0);
    const parsed = JSON.parse(h.outText()) as unknown[];
    expect(parsed).toHaveLength(1);
  });

  it('fails with exit 2 when query is missing', () => {
    const h = makeHarness({ ...files });
    expect(runCli(['search'], h.io)).toBe(2);
    expect(h.errText()).toContain('missing query');
  });

  it('fails with exit 2 on invalid --limit', () => {
    const h = makeHarness({ ...files });
    expect(runCli(['search', 'Alpha', '--limit', 'abc'], h.io)).toBe(2);
    expect(h.errText()).toContain('--limit');
  });

  it('finds russian content', () => {
    const h = makeHarness({
      'pages/Заметка.md': makePageMd('Заметка', ['Важный проект запускается в пятницу']),
    });
    expect(runCli(['search', 'проект'], h.io)).toBe(0);
    expect(h.outText()).toContain('pages/Заметка.md');
  });
});

describe('cli: lint', () => {
  it('reports broken wiki links', () => {
    const h = makeHarness({
      'pages/A.md': makePageMd('A', ['See [[Missing Page]] for details']),
    });
    expect(runCli(['lint'], h.io)).toBe(0);
    expect(h.outText()).toContain('Broken wiki links');
    expect(h.outText()).toContain('[[Missing Page]]');
  });

  it('reports orphan pages', () => {
    const files = {
      'pages/A.md': makePageMd('A', ['Links to [[B]]']),
      'pages/B.md': makePageMd('B', ['Back text']),
      'pages/C.md': makePageMd('C', ['No links at all']),
    };
    const h = makeHarness(files);
    const report = lintVault(files);
    expect(report.orphans).toEqual(['pages/C.md']);
    expect(runCli(['lint', '--json'], h.io)).toBe(0);
    const parsed = JSON.parse(h.outText()) as { orphans: string[] };
    expect(parsed.orphans).toEqual(['pages/C.md']);
  });

  it('does not mark linked pages as orphans', () => {
    const report = lintVault({
      'pages/A.md': makePageMd('A', ['Link to [[B]]']),
      'pages/B.md': makePageMd('B', ['Plain']),
    });
    expect(report.orphans).toEqual([]);
  });

  it('reports duplicate tags differing in case', () => {
    const files = {
      'pages/A.md': makePageMd('A', ['Text'], ['Work']),
      'pages/B.md': makePageMd('B', ['Text'], ['work']),
    };
    const h = makeHarness(files);
    expect(runCli(['lint', '--json'], h.io)).toBe(0);
    const parsed = JSON.parse(h.outText()) as {
      ok: boolean;
      duplicateTags: Array<{ tag: string; variants: string[] }>;
    };
    expect(parsed.ok).toBe(false);
    expect(parsed.duplicateTags).toEqual([{ tag: 'work', variants: ['Work', 'work'] }]);
  });

  it('--json returns full structure with counts and brokenLinks', () => {
    const h = makeHarness({
      'pages/A.md': makePageMd('A', ['Broken [[Ghost]]'], ['Tag']),
      'pages/B.md': makePageMd('B', ['Body'], ['tag']),
    });
    expect(runCli(['lint', '--json'], h.io)).toBe(0);
    const parsed = JSON.parse(h.outText()) as {
      ok: boolean;
      counts: Record<string, number>;
      brokenLinks: Array<{ from: string; target: string }>;
      orphans: string[];
      duplicateTags: Array<{ tag: string; variants: string[] }>;
    };
    expect(parsed.ok).toBe(false);
    expect(parsed.counts.pages).toBe(2);
    expect(parsed.counts.brokenLinks).toBe(1);
    expect(parsed.brokenLinks).toEqual([{ from: 'pages/A.md', target: 'Ghost' }]);
    expect(Array.isArray(parsed.orphans)).toBe(true);
    expect(parsed.duplicateTags).toHaveLength(1);
  });

  it('--fail-on-issues exits 1 when issues exist and 0 when clean', () => {
    const bad = makeHarness({ 'pages/A.md': makePageMd('A', ['[[Nowhere]]']) });
    expect(runCli(['lint', '--fail-on-issues'], bad.io)).toBe(1);

    const clean = makeHarness({
      'pages/A.md': makePageMd('A', ['Link [[B]]']),
      'pages/B.md': makePageMd('B', ['Plain']),
    });
    expect(runCli(['lint', '--fail-on-issues'], clean.io)).toBe(0);
  });

  it('prints clean summary when no issues', () => {
    const h = makeHarness({
      'pages/A.md': makePageMd('A', ['Link [[B]]'], ['same']),
      'pages/B.md': makePageMd('B', ['Plain'], ['same']),
    });
    expect(runCli(['lint'], h.io)).toBe(0);
    expect(h.outText()).toBe('No issues found.');
  });

  it('rejects positional arguments', () => {
    const h = makeHarness();
    expect(runCli(['lint', 'extra'], h.io)).toBe(2);
    expect(h.errText()).toContain('unexpected argument');
  });
});

describe('cli: ingest', () => {
  it('ingests markdown into a valid page and finds it by search', () => {
    const h = makeHarness({
      'incoming/source.md': [
        '---',
        'title: "Imported Doc"',
        'tags: ["x"]',
        '---',
        '',
        '# Imported Doc',
        '',
        'Body text about rockets',
      ].join('\n'),
    });
    const code = runCli(['ingest', 'incoming/source.md'], h.io);
    expect(code).toBe(0);
    const created = h.outText().trim();
    expect(created).toBe('pages/Imported Doc.md');
    const md = h.files[created];
    expect(typeof md).toBe('string');
    const page = parsePage(md as string);
    expect(page.title).toBe('Imported Doc');
    expect(page.tags).toEqual(['x']);
    expect(page.blocks.some((b) => b.text.includes('rockets'))).toBe(true);

    const search = makeHarness(h.files);
    expect(runCli(['search', 'rockets', '--json'], search.io)).toBe(0);
    const hits = JSON.parse(search.outText()) as Array<{ path: string }>;
    expect(hits.some((hit) => hit.path === created)).toBe(true);
  });

  it('applies --title and --tags on markdown ingest', () => {
    const h = makeHarness({
      'incoming/raw.md': '# Heading\n\nText body\n',
    });
    expect(
      runCli(['ingest', 'incoming/raw.md', '--title', 'Custom Title', '--tags', 'a, #b,a'], h.io),
    ).toBe(0);
    const created = h.outText().trim();
    expect(created).toBe('pages/Custom Title.md');
    const page = parsePage(h.files[created] as string);
    expect(page.title).toBe('Custom Title');
    expect(page.tags).toEqual(['a', 'b']);
  });

  it('ingests plain text as paragraphs', () => {
    const h = makeHarness({
      'inbox/notes.txt': 'First paragraph line one\nline two\n\nSecond paragraph\n',
    });
    expect(runCli(['ingest', 'inbox/notes.txt'], h.io)).toBe(0);
    const created = h.outText().trim();
    expect(created).toBe('pages/notes.md');
    const page = parsePage(h.files[created] as string);
    expect(page.title).toBe('notes');
    const paragraphs = page.blocks.filter((b) => b.type === 'p');
    expect(paragraphs.map((b) => b.text)).toEqual(['First paragraph line one line two', 'Second paragraph']);
  });

  it('ingests html via webClipper', () => {
    const html = [
      '<!doctype html><html><head><title>HTML Doc</title></head>',
      '<body><article><h1>HTML Doc</h1>',
      '<p>Hello <b>world</b> from HTML article.</p>',
      '</article></body></html>',
    ].join('');
    const h = makeHarness({ 'clips/page.html': html });
    expect(runCli(['ingest', 'clips/page.html', '--tags', 'web'], h.io)).toBe(0);
    const created = h.outText().trim();
    expect(created).toBe('pages/HTML Doc.md');
    const page = parsePage(h.files[created] as string);
    expect(page.title).toBe('HTML Doc');
    expect(page.tags).toContain('web');
    expect(page.blocks.some((b) => b.text.includes('Hello world from HTML article.'))).toBe(true);

    const search = makeHarness(h.files);
    expect(runCli(['search', 'world'], search.io)).toBe(0);
    expect(search.outText()).toContain(created);
  });

  it('creates a unique slug on collision', () => {
    const h = makeHarness({
      'pages/Note.md': makePageMd('Note', ['Existing content']),
      'inbox/note.txt': 'New content',
    });
    expect(runCli(['ingest', 'inbox/note.txt', '--title', 'Note'], h.io)).toBe(0);
    expect(h.outText().trim()).toBe('pages/Note 2.md');
    expect(h.files['pages/Note.md']).toContain('Existing content');
    const page = parsePage(h.files['pages/Note 2.md'] as string);
    expect(page.title).toBe('Note');
    expect(page.blocks.some((b) => b.text.includes('New content'))).toBe(true);
  });

  it('returns json summary with --json', () => {
    const h = makeHarness({ 'inbox/doc.txt': 'One paragraph' });
    expect(runCli(['ingest', 'inbox/doc.txt', '--json', '--title', 'Doc'], h.io)).toBe(0);
    const parsed = JSON.parse(h.outText()) as {
      path: string;
      title: string;
      tags: string[];
      blocks: number;
    };
    expect(parsed.path).toBe('pages/Doc.md');
    expect(parsed.title).toBe('Doc');
    expect(parsed.tags).toEqual([]);
    expect(parsed.blocks).toBe(1);
  });

  it('returns exit 1 when source file is missing', () => {
    const h = makeHarness();
    expect(runCli(['ingest', 'missing/file.md'], h.io)).toBe(1);
    expect(h.errText()).toContain('source not found');
  });

  it('returns exit 2 when path argument is missing', () => {
    const h = makeHarness();
    expect(runCli(['ingest'], h.io)).toBe(2);
    expect(h.errText()).toContain('missing source path');
  });
});

describe('cli: node adapter', () => {
  it('ingests, searches and lints a real vault directory', () => {
    const dir = makeTempDir();
    const vault = path.join(dir, 'vault');
    mkdirSync(path.join(vault, 'pages'), { recursive: true });
    writeFileSync(
      path.join(vault, 'pages', 'Home.md'),
      makePageMd('Home', ['Start here'], ['main']),
      'utf8',
    );
    const source = path.join(dir, 'clip.txt');
    writeFileSync(source, 'Fresh note about astronomy\n', 'utf8');

    const out: string[] = [];
    const err: string[] = [];
    const code = runMain(['ingest', source, '--title', 'Astronomy', '--tags', 'space,Main', '--vault', vault], {
      stdout: (line) => out.push(line),
      stderr: (line) => err.push(line),
      cwd: dir,
      env: {},
    });
    expect(code).toBe(0);
    expect(err).toEqual([]);
    expect(out.join('\n')).toContain('pages/Astronomy.md');
    const written = readFileSync(path.join(vault, 'pages', 'Astronomy.md'), 'utf8');
    expect(parsePage(written).title).toBe('Astronomy');

    const searchOut: string[] = [];
    const searchCode = runMain(['search', 'astronomy', '--vault', vault], {
      stdout: (line) => searchOut.push(line),
      stderr: (line) => err.push(line),
      cwd: dir,
      env: {},
    });
    expect(searchCode).toBe(0);
    expect(searchOut.join('\n')).toContain('pages/Astronomy.md');

    const lintOut: string[] = [];
    const lintCode = runMain(['lint', '--json', '--vault', vault], {
      stdout: (line) => lintOut.push(line),
      stderr: (line) => err.push(line),
      cwd: dir,
      env: {},
    });
    expect(lintCode).toBe(0);
    const report = JSON.parse(lintOut.join('\n')) as {
      counts: { pages: number };
      duplicateTags: Array<{ tag: string }>;
    };
    expect(report.counts.pages).toBe(2);
    expect(report.duplicateTags.some((t) => t.tag === 'main')).toBe(true);
  });

  it('uses ITSNOTES_VAULT from environment', () => {
    const dir = makeTempDir();
    const vault = path.join(dir, 'evault');
    mkdirSync(path.join(vault, 'pages'), { recursive: true });
    writeFileSync(path.join(vault, 'pages', 'Env.md'), makePageMd('Env Page', ['env text']), 'utf8');
    const out: string[] = [];
    const code = runMain(['search', 'env'], {
      stdout: (line) => out.push(line),
      stderr: () => undefined,
      cwd: dir,
      env: { ITSNOTES_VAULT: vault },
    });
    expect(code).toBe(0);
    expect(out.join('\n')).toContain('pages/Env.md');
  });
});
