import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import {
  DEFAULT_PROTOCOL_VERSION,
  MCP_SERVER_INFO,
  McpToolError,
  createVaultProvider,
  handleMcpLine,
  isDirectRun,
  normalizePageKey,
  parseServerArgs,
  resolveInsideVault,
  runServerCli,
  runStdioServer,
  type VaultProvider,
} from './mcpServer';
import { JSON_RPC_ERRORS } from './mcp';

let tempRoot = '';
let vaultRoot = '';
let provider: VaultProvider;

const NOTE_MAIN = `---
title: "Проект Альфа"
icon: "🚀"
tags: ["работа", "проект"]
created: "2026-01-01"
edited: "2026-01-02"
parent: ""
pinned: false
---

# Проект Альфа

Запуск сервера назначен на пятницу. Подробности в [[Идеи]].

- [ ] Проверить сборку
- Сделать отчёт
`;

const NOTE_IDEAS = `---
title: "Идеи"
tags: ["идеи"]
---

## Список идей

- Купить молоко #важное
- Позвонить в офис и обсудить [[Проект Альфа]]
- Прочитать документацию
`;

const NOTE_DRAFT = `---
title: "Черновик"
tags: []
---

Первый абзац черновика.

Второй абзац для правки.
`;

async function rpc(
  payload: Record<string, unknown> | string,
  target: VaultProvider = provider,
): Promise<Record<string, unknown>> {
  const line = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const raw = await handleMcpLine(line, target);
  expect(raw).not.toBeNull();
  return JSON.parse(raw as string) as Record<string, unknown>;
}

async function callTool(
  name: string,
  args: Record<string, unknown>,
  id: number | string = 1,
  target: VaultProvider = provider,
): Promise<Record<string, unknown>> {
  return rpc({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }, target);
}

function toolResult(response: Record<string, unknown>): {
  isError: boolean;
  text: string;
  structured: Record<string, unknown>;
} {
  const result = response.result as {
    content: { type: string; text: string }[];
    structuredContent?: Record<string, unknown>;
    isError: boolean;
  };
  return {
    isError: result.isError,
    text: result.content[0]?.text ?? '',
    structured: (result.structuredContent ?? {}) as Record<string, unknown>,
  };
}

beforeAll(async () => {
  tempRoot = await mkdtemp(path.join(tmpdir(), 'itsnotes-mcp-test-'));
  vaultRoot = path.join(tempRoot, 'vault');
  await mkdir(path.join(vaultRoot, 'pages'), { recursive: true });
  await writeFile(path.join(vaultRoot, 'pages', 'Проект Альфа.md'), NOTE_MAIN, 'utf8');
  await writeFile(path.join(vaultRoot, 'pages', 'Идеи.md'), NOTE_IDEAS, 'utf8');
  await writeFile(path.join(vaultRoot, 'pages', 'Черновик.md'), NOTE_DRAFT, 'utf8');
  // Файл вне vault — проверяем, что path traversal до него не дотягивается.
  await writeFile(path.join(tempRoot, 'secret.txt'), 'SECRET-OUTSIDE-VAULT', 'utf8');
  provider = createVaultProvider(vaultRoot);
});

afterAll(async () => {
  if (tempRoot) await rm(tempRoot, { recursive: true, force: true });
});

describe('mcpServer: JSON-RPC initialize и протокол', () => {
  it('initialize возвращает protocolVersion, capabilities.tools и serverInfo', async () => {
    const res = await rpc({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } },
    });
    expect(res.jsonrpc).toBe('2.0');
    expect(res.id).toBe(1);
    const result = res.result as Record<string, unknown>;
    expect(result.protocolVersion).toBe('2024-11-05');
    expect(result.capabilities).toEqual({ tools: { listChanged: false } });
    expect(result.serverInfo).toEqual(MCP_SERVER_INFO);
  });

  it('initialize без protocolVersion возвращает версию по умолчанию', async () => {
    const res = await rpc({ jsonrpc: '2.0', id: 2, method: 'initialize', params: {} });
    expect((res.result as Record<string, unknown>).protocolVersion).toBe(DEFAULT_PROTOCOL_VERSION);
  });

  it('notifications/initialized не получает ответа', async () => {
    const raw = await handleMcpLine(
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }),
      provider,
    );
    expect(raw).toBeNull();
  });

  it('ping отвечает пустым результатом', async () => {
    const res = await rpc({ jsonrpc: '2.0', id: 'p1', method: 'ping' });
    expect(res.id).toBe('p1');
    expect(res.result).toEqual({});
  });

  it('неизвестный метод -> -32601', async () => {
    const res = await rpc({ jsonrpc: '2.0', id: 3, method: 'unknown/method' });
    const err = res.error as { code: number; message: string };
    expect(err.code).toBe(JSON_RPC_ERRORS.METHOD_NOT_FOUND);
    expect(err.message).toContain('unknown/method');
  });

  it('некорректный JSON -> -32700 без падения', async () => {
    const res = await rpc('{not valid json');
    const err = res.error as { code: number; message: string };
    expect(res.id).toBeNull();
    expect(err.code).toBe(JSON_RPC_ERRORS.PARSE_ERROR);
  });

  it('неизвестный инструмент -> -32602', async () => {
    const res = await callTool('no_such_tool', {});
    const err = res.error as { code: number; message: string };
    expect(err.code).toBe(JSON_RPC_ERRORS.INVALID_PARAMS);
    expect(err.message).toContain('no_such_tool');
  });

  it('невалидные аргументы возвращаются как MCP isError', async () => {
    const res = await callTool('search_notes', {});
    const { isError, text } = toolResult(res);
    expect(isError).toBe(true);
    expect(text).toContain('query');

    const extra = await callTool('search_notes', { query: 'тест', лишнее: 1 });
    expect(toolResult(extra).isError).toBe(true);
  });
});

describe('mcpServer: tools/list', () => {
  it('содержит 5 инструментов с корректными схемами', async () => {
    const res = await rpc({ jsonrpc: '2.0', id: 4, method: 'tools/list' });
    const tools = (res.result as { tools: { name: string; inputSchema: Record<string, unknown> }[] }).tools;
    expect(tools.map((t) => t.name).sort()).toEqual([
      'get_note',
      'list_backlinks',
      'list_tags',
      'propose_edit',
      'search_notes',
    ]);
    const search = tools.find((t) => t.name === 'search_notes')!;
    expect(search.inputSchema.type).toBe('object');
    expect(search.inputSchema.required).toEqual(['query']);
    expect((search.inputSchema.properties as Record<string, unknown>).query).toBeTruthy();
    expect((search.inputSchema.properties as Record<string, unknown>).limit).toBeTruthy();
    const propose = tools.find((t) => t.name === 'propose_edit')!;
    expect((propose.inputSchema.properties as Record<string, unknown>).operation).toBeTruthy();
    expect((propose.inputSchema.properties as Record<string, unknown>).markdown).toBeTruthy();
  });
});

describe('mcpServer: search_notes', () => {
  it('находит по тексту и возвращает сниппет и устойчивый blockId', async () => {
    const res = await callTool('search_notes', { query: 'пятницу', limit: 5 });
    const { isError, structured } = toolResult(res);
    expect(isError).toBe(false);
    const hits = structured.hits as { pageKey: string; where: string; snippet: string; blockId?: string }[];
    expect(structured.count).toBeGreaterThanOrEqual(1);
    const hit = hits.find((h) => h.pageKey === 'Проект Альфа');
    expect(hit).toBeTruthy();
    expect(hit!.where).toBe('text');
    expect(hit!.snippet).toContain('пятницу');
    expect(hit!.blockId).toMatch(/^Проект Альфа#b\d+$/);
  });

  it('находит по заголовку и по тегу', async () => {
    const byTitle = toolResult(await callTool('search_notes', { query: 'Идеи' }));
    const titleHits = byTitle.structured.hits as { pageKey: string; where: string }[];
    expect(titleHits.some((h) => h.pageKey === 'Идеи' && h.where === 'title')).toBe(true);

    // Тег frontmatter «работа» не встречается в тексте/заголовке — совпадение по тегу.
    const byTag = toolResult(await callTool('search_notes', { query: 'работа' }));
    const tagHits = byTag.structured.hits as { pageKey: string; where: string }[];
    expect(tagHits.some((h) => h.pageKey === 'Проект Альфа' && h.where === 'tag')).toBe(true);
  });

  it('уважает limit и отклоняет некорректный limit', async () => {
    const res = await callTool('search_notes', { query: 'и', limit: 1 });
    const { structured } = toolResult(res);
    expect((structured.hits as unknown[]).length).toBeLessThanOrEqual(1);

    const bad = await callTool('search_notes', { query: 'и', limit: 0 });
    expect(toolResult(bad).isError).toBe(true);
    const tooBig = await callTool('search_notes', { query: 'и', limit: 999 });
    expect(toolResult(tooBig).isError).toBe(true);
  });
});

describe('mcpServer: get_note', () => {
  it('возвращает markdown, блоки и метаданные по pageKey', async () => {
    const res = await callTool('get_note', { pageKey: 'Проект Альфа' });
    const { isError, structured } = toolResult(res);
    expect(isError).toBe(false);
    expect(structured.title).toBe('Проект Альфа');
    expect(structured.markdown).toContain('Запуск сервера назначен на пятницу');
    expect(structured.tags).toEqual(expect.arrayContaining(['работа', 'проект']));
    const blocks = structured.blocks as { blockId: string; type: string; text: string }[];
    expect(blocks.length).toBeGreaterThan(1);
    expect(blocks[0]).toMatchObject({ blockId: 'Проект Альфа#b0', type: 'h1', text: 'Проект Альфа' });
    expect(blocks.some((b) => b.type === 'todo' && b.text === 'Проверить сборку')).toBe(true);
    expect((structured.meta as Record<string, unknown>).created).toBe('2026-01-01');
  });

  it('находит страницу по title без учёта регистра и по pageKey с .md', async () => {
    const byTitle = toolResult(await callTool('get_note', { title: 'идеи' }));
    expect(byTitle.isError).toBe(false);
    expect(byTitle.structured.pageKey).toBe('Идеи');

    const byFile = toolResult(await callTool('get_note', { pageId: 'Черновик.md' }));
    expect(byFile.isError).toBe(false);
    expect(byFile.structured.pageKey).toBe('Черновик');
  });

  it('несуществующая страница -> isError с понятным текстом', async () => {
    const res = await callTool('get_note', { pageKey: 'Нет такой' });
    const { isError, text } = toolResult(res);
    expect(isError).toBe(true);
    expect(text).toContain('не найдена');
  });

  it('отклоняет path traversal в pageKey/pageId', async () => {
    for (const bad of ['../secret', '..\\secret', 'pages/../secret', 'C:\\Windows\\win.ini', '/etc/passwd']) {
      const res = await callTool('get_note', { pageKey: bad });
      const { isError, text } = toolResult(res);
      expect(isError, `pageKey=${bad}`).toBe(true);
      expect(text, `pageKey=${bad}`).not.toContain('SECRET-OUTSIDE-VAULT');
    }
  });
});

describe('mcpServer: list_backlinks и list_tags', () => {
  it('list_backlinks находит страницы со ссылками [[...]] и контекст', async () => {
    const res = await callTool('list_backlinks', { title: 'Проект Альфа' });
    const { isError, structured } = toolResult(res);
    expect(isError).toBe(false);
    expect((structured.target as Record<string, unknown>).pageKey).toBe('Проект Альфа');
    const backlinks = structured.backlinks as { pageKey: string; contexts: string[] }[];
    expect(backlinks.map((b) => b.pageKey)).toEqual(['Идеи']);
    expect(backlinks[0].contexts.length).toBeGreaterThan(0);
    expect(backlinks[0].contexts[0]).toContain('[[Проект Альфа]]');
  });

  it('list_backlinks для страницы без входящих ссылок возвращает пустой список', async () => {
    const res = await callTool('list_backlinks', { pageKey: 'Черновик' });
    const { isError, structured } = toolResult(res);
    expect(isError).toBe(false);
    expect(structured.count).toBe(0);
    expect(structured.backlinks).toEqual([]);
  });

  it('list_tags возвращает теги frontmatter и инлайн-теги с количеством', async () => {
    const res = await callTool('list_tags', {});
    const { isError, structured } = toolResult(res);
    expect(isError).toBe(false);
    const tags = structured.tags as { tag: string; count: number }[];
    const byName = new Map(tags.map((t) => [t.tag.toLowerCase(), t.count]));
    expect(byName.get('работа')).toBe(1);
    expect(byName.get('проект')).toBe(1);
    expect(byName.get('идеи')).toBe(1);
    expect(byName.get('важное')).toBe(1);
    expect(structured.count).toBe(tags.length);
  });
});

describe('mcpServer: propose_edit (ничего не пишет на диск)', () => {
  it('replace_block возвращает diff и предложение, файл на диске не меняется', async () => {
    const note = toolResult(await callTool('get_note', { pageKey: 'Черновик' }));
    const blocks = note.structured.blocks as { blockId: string; text: string }[];
    const targetBlock = blocks.find((b) => b.text === 'Второй абзац для правки.')!;
    expect(targetBlock).toBeTruthy();

    const pagesDir = path.join(vaultRoot, 'pages');
    const beforeFiles = (await readdir(pagesDir)).sort();
    const beforeContent = await readFile(path.join(pagesDir, 'Черновик.md'), 'utf8');

    const res = await callTool('propose_edit', {
      pageKey: 'Черновик',
      operation: 'replace_block',
      blockId: targetBlock.blockId,
      text: 'Второй абзац исправлен.',
    });
    const { isError, structured } = toolResult(res);
    expect(isError).toBe(false);
    expect(structured.applied).toBe(false);
    expect(structured.dryRun).toBe(true);
    expect(structured.readOnly).toBe(true);
    expect(String(structured.warning)).toContain('НЕ применены');
    expect(String(structured.diff)).toContain('-Второй абзац для правки.');
    expect(String(structured.diff)).toContain('+Второй абзац исправлен.');
    expect(String(structured.proposedMarkdown)).toContain('Второй абзац исправлен.');
    expect((structured.stats as Record<string, number>).added).toBeGreaterThan(0);
    expect((structured.stats as Record<string, number>).removed).toBeGreaterThan(0);

    // На диске ничего не изменилось.
    expect((await readdir(pagesDir)).sort()).toEqual(beforeFiles);
    expect(await readFile(path.join(pagesDir, 'Черновик.md'), 'utf8')).toBe(beforeContent);
  });

  it('поддерживает delete_block, append_block и полную замену markdown', async () => {
    const note = toolResult(await callTool('get_note', { pageKey: 'Черновик' }));
    const blocks = note.structured.blocks as { blockId: string }[];

    const del = toolResult(
      await callTool('propose_edit', { pageKey: 'Черновик', operation: 'delete_block', blockIndex: 1 }),
    );
    expect(del.isError).toBe(false);
    expect(String(del.structured.proposedMarkdown)).not.toContain('Второй абзац для правки.');

    const append = toolResult(
      await callTool('propose_edit', {
        pageKey: 'Черновик',
        operation: 'append_block',
        text: 'Добавленный абзац.',
      }),
    );
    expect(append.isError).toBe(false);
    expect(String(append.structured.proposedMarkdown)).toContain('Добавленный абзац.');
    expect(String(append.structured.diff)).toContain('+Добавленный абзац.');

    const newMarkdown = `---\ntitle: "Черновик"\ntags: ["новый"]\n---\n\n# Заголовок\n\nПолностью новый текст.\n`;
    const full = toolResult(
      await callTool('propose_edit', { pageKey: 'Черновик', markdown: newMarkdown }),
    );
    expect(full.isError).toBe(false);
    expect(full.structured.operation).toBe('replace_markdown');
    expect(full.structured.proposedMarkdown).toBe(newMarkdown);
    expect(full.structured.diff).toContain('+Полностью новый текст.');

    const deletedByIndex = toolResult(
      await callTool('propose_edit', { pageKey: 'Черновик', operation: 'delete_block', blockId: blocks[0].blockId }),
    );
    expect(deletedByIndex.isError).toBe(false);

    // Файл всё ещё исходный.
    const onDisk = await readFile(path.join(vaultRoot, 'pages', 'Черновик.md'), 'utf8');
    expect(onDisk).toBe(NOTE_DRAFT);
  });

  it('ошибки propose_edit: неизвестный блок, пустой markdown, path traversal', async () => {
    const unknownBlock = toolResult(
      await callTool('propose_edit', { pageKey: 'Черновик', operation: 'replace_block', blockId: 'nope', text: 'x' }),
    );
    expect(unknownBlock.isError).toBe(true);
    expect(unknownBlock.text).toContain('Блок не найден');

    const emptyMd = toolResult(await callTool('propose_edit', { pageKey: 'Черновик', markdown: '   ' }));
    expect(emptyMd.isError).toBe(true);

    const traversal = toolResult(
      await callTool('propose_edit', { pageKey: '../secret', operation: 'replace_markdown', markdown: '# x' }),
    );
    expect(traversal.isError).toBe(true);
    expect(traversal.text).not.toContain('SECRET-OUTSIDE-VAULT');
  });

  it('кэш обновляется при изменении файла на диске', async () => {
    const fresh = createVaultProvider(vaultRoot);
    const first = toolResult(await callTool('get_note', { pageKey: 'Черновик' }, 1, fresh as unknown as VaultProvider));
    expect(first.isError).toBe(false);
    const updated = `${NOTE_DRAFT}\nДополнительная строка для проверки кэша.\n`;
    await writeFile(path.join(vaultRoot, 'pages', 'Черновик.md'), updated, 'utf8');
    try {
      const second = toolResult(await callTool('get_note', { pageKey: 'Черновик' }, 1, fresh as unknown as VaultProvider));
      expect(String(second.structured.markdown)).toContain('Дополнительная строка для проверки кэша.');
    } finally {
      await writeFile(path.join(vaultRoot, 'pages', 'Черновик.md'), NOTE_DRAFT, 'utf8');
    }
  });
});

describe('mcpServer: безопасность путей', () => {
  it('normalizePageKey и resolveInsideVault отклоняют выход за пределы vault', () => {
    expect(normalizePageKey('Заметка')).toBe('Заметка');
    expect(normalizePageKey('Заметка.md')).toBe('Заметка');
    for (const bad of ['', '   ', '..', '../x', '..\\x', 'a/b', 'a\\b', '/abs', 'C:\\abs', '.hidden', 'a..b']) {
      expect(() => normalizePageKey(bad), bad).toThrow(McpToolError);
    }
    expect(resolveInsideVault(vaultRoot, 'pages')).toBe(path.join(vaultRoot, 'pages'));
    for (const bad of ['..', '../secret.txt', 'pages/../../secret.txt', 'C:\\Windows', '/etc/passwd', 'a\0b']) {
      expect(() => resolveInsideVault(vaultRoot, bad), bad).toThrow(McpToolError);
    }
  });

  it('провайдер не читает файлы вне <vault>/pages', async () => {
    const pages = await provider.listPages();
    expect(pages.map((p) => p.pageKey).sort()).toEqual(['Идеи', 'Проект Альфа', 'Черновик'].sort());
    await expect(provider.getPage({ pageKey: '../secret' })).rejects.toThrow();
  });
});

describe('mcpServer: stdio-транспорт и CLI', () => {
  it('runStdioServer обрабатывает построчный JSON-RPC и не отвечает на уведомления', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const chunks: string[] = [];
    output.on('data', (c: Buffer | string) => chunks.push(c.toString()));

    const done = runStdioServer({ input, output, provider });
    input.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })}\n` +
        `${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n` +
        `${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`,
    );
    input.end();
    await done;

    const lines = chunks
      .join('')
      .split('\n')
      .filter((l) => l.trim() !== '');
    expect(lines.length).toBe(2);
    const responses = lines.map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(responses.map((r) => r.id)).toEqual([1, 2]);
    expect((responses[1].result as { tools: unknown[] }).tools.length).toBe(5);
  });

  it('parseServerArgs разбирает --vault и отклоняет неизвестные флаги', () => {
    expect(parseServerArgs(['--vault', vaultRoot], tempRoot).vault).toBe(path.resolve(vaultRoot));
    expect(parseServerArgs([`--vault=${vaultRoot}`], tempRoot).vault).toBe(path.resolve(vaultRoot));
    expect(parseServerArgs([], vaultRoot).vault).toBe(path.resolve(vaultRoot));
    expect(parseServerArgs(['--help'], vaultRoot).help).toBe(true);
    expect(() => parseServerArgs(['--vault'], vaultRoot)).toThrow(McpToolError);
    expect(() => parseServerArgs(['--oops'], vaultRoot)).toThrow(McpToolError);
  });

  it('runServerCli пишет ошибки только в stderr и не трогает stdout', async () => {
    const errChunks: string[] = [];
    const outChunks: string[] = [];
    const stderr = new PassThrough();
    stderr.on('data', (c: Buffer | string) => errChunks.push(c.toString()));
    const output = new PassThrough();
    output.on('data', (c: Buffer | string) => outChunks.push(c.toString()));

    const missingVault = path.join(tempRoot, 'no-such-vault');
    const code = await runServerCli(['--vault', missingVault], tempRoot, {
      input: new PassThrough(),
      output,
      stderr,
    });
    // Несуществующая папка vault => ошибка запуска только в stderr, stdout пуст.
    expect(code).toBe(2);
    expect(outChunks.join('')).toBe('');
    expect(errChunks.join('')).toContain('не найдена');

    // --help тоже пишется в stderr, stdout остаётся чистым.
    const helpCode = await runServerCli(['--help'], tempRoot, { output, stderr });
    expect(helpCode).toBe(0);
    expect(errChunks.join('')).toContain('--vault');
    expect(outChunks.join('')).toBe('');
  });

  it('isDirectRun корректно сравнивает пути (включая Windows)', () => {
    const moduleUrl = 'file:///C:/tmp/itsnotes/dist/mcp-server.mjs';
    if (process.platform === 'win32') {
      expect(isDirectRun('C:\\tmp\\itsnotes\\dist\\mcp-server.mjs', moduleUrl)).toBe(true);
      expect(isDirectRun('c:/tmp/itsnotes/dist/mcp-server.mjs', moduleUrl)).toBe(true);
      expect(isDirectRun('C:\\tmp\\other.mjs', moduleUrl)).toBe(false);
    } else {
      expect(isDirectRun('/tmp/itsnotes/dist/mcp-server.mjs', 'file:///tmp/itsnotes/dist/mcp-server.mjs')).toBe(true);
      expect(isDirectRun('/tmp/other.mjs', 'file:///tmp/itsnotes/dist/mcp-server.mjs')).toBe(false);
    }
    expect(isDirectRun(undefined, moduleUrl)).toBe(false);
  });
});
