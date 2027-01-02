import { describe, expect, it } from 'vitest';
import {
  AI_PLUGIN_UI_POINTS,
  AI_PROVIDER_PRESETS,
  AiPluginRegistry,
  buildAiPluginMessages,
  collectAiPluginUiHooks,
  createAiPluginRegistry,
  findAiProviderPreset,
  installAiPlugins,
  renderAiPluginTemplate,
  runAiPlugin,
  runAiPluginTool,
  toAppPlugin,
  validateAiPlugin,
  validateAiProviderDescriptor,
} from './aiPlugins';
import type { AIPlugin, AiProviderDescriptor } from './aiPlugins';
import { createPluginRegistry } from './plugins';
import type { ChatMessage } from './ai';

function makePlugin(overrides: Partial<AIPlugin> = {}): AIPlugin {
  return {
    id: 'summary-helper',
    name: 'Summary helper',
    description: 'Summarizes selected text',
    version: '1.0.0',
    provider: 'openai',
    prompt: { system: 'You are a helper.', user: 'Summarize: {{text}}' },
    tools: [],
    ...overrides,
  };
}

function makeToolPlugin(overrides: Partial<AIPlugin> = {}): AIPlugin {
  return makePlugin({
    tools: [
      {
        name: 'read_note',
        description: 'Reads note content',
        inputSchema: {
          type: 'object',
          properties: { noteId: { type: 'string' } },
          required: ['noteId'],
        },
        permission: 'vault.read',
      },
      {
        name: 'ping',
        description: 'Returns pong',
        inputSchema: { type: 'object' },
      },
    ],
    permissions: ['vault.read'],
    ...overrides,
  });
}

/* ------------------------------------------------------------------ */
/* Providers                                                           */
/* ------------------------------------------------------------------ */

describe('AI_PROVIDER_PRESETS', () => {
  it('contains five presets with unique ids and expected kinds', () => {
    expect(AI_PROVIDER_PRESETS).toHaveLength(5);
    const ids = AI_PROVIDER_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(5);
    expect(ids).toEqual(['ollama', 'openai', 'openrouter', 'custom', 'local-onnx']);
    expect(AI_PROVIDER_PRESETS.map((p) => p.kind)).toEqual([
      'ollama',
      'openai',
      'openrouter',
      'custom',
      'local-onnx',
    ]);
  });

  it('every preset passes validateAiProviderDescriptor', () => {
    for (const preset of AI_PROVIDER_PRESETS) {
      const res = validateAiProviderDescriptor(preset);
      expect(res.errors, preset.id).toEqual([]);
      expect(res.ok).toBe(true);
    }
  });

  it('uses defaultBaseUrl and defaultModel from ai.ts for the built-in providers', () => {
    const byId = (id: string) => AI_PROVIDER_PRESETS.find((p) => p.id === id)!;
    expect(byId('openai').baseUrl).toBe('https://api.openai.com/v1');
    expect(byId('openai').model).toBe('gpt-4o-mini');
    expect(byId('openrouter').baseUrl).toBe('https://openrouter.ai/api/v1');
    expect(byId('openrouter').model).toBe('openai/gpt-4o-mini');
    expect(byId('ollama').baseUrl).toBe('http://localhost:11434/v1');
    expect(byId('ollama').model).toBe('llama3.1');
    expect(byId('custom').baseUrl).toBe('');
    expect(byId('custom').model).toBe('');
    expect(byId('local-onnx').baseUrl).toBeUndefined();
  });

  it('findAiProviderPreset finds by id or kind and returns undefined for unknown', () => {
    expect(findAiProviderPreset('openai')?.id).toBe('openai');
    expect(findAiProviderPreset('local-onnx')?.id).toBe('local-onnx');
    expect(findAiProviderPreset('ollama')?.kind).toBe('ollama');
    expect(findAiProviderPreset('  openrouter  ')?.id).toBe('openrouter');
    expect(findAiProviderPreset('nope')).toBeUndefined();
    expect(findAiProviderPreset('')).toBeUndefined();
  });
});

describe('validateAiProviderDescriptor', () => {
  const valid: AiProviderDescriptor = {
    id: 'my-provider',
    kind: 'custom',
    label: 'My provider',
    baseUrl: 'https://example.com/v1',
    model: 'my-model',
    supportsTools: true,
    supportsStream: false,
    supportsEmbeddings: false,
  };

  it('accepts a valid descriptor', () => {
    expect(validateAiProviderDescriptor(valid)).toEqual({ ok: true, errors: [] });
    expect(
      validateAiProviderDescriptor({ ...valid, baseUrl: undefined, model: undefined }).ok,
    ).toBe(true);
  });

  it('rejects non-object input', () => {
    for (const bad of [null, undefined, 'x', 42, []]) {
      const res = validateAiProviderDescriptor(bad);
      expect(res.ok).toBe(false);
      expect(res.errors.length).toBeGreaterThan(0);
    }
  });

  it('rejects invalid id, kind and label', () => {
    const res = validateAiProviderDescriptor({
      ...valid,
      id: 'Bad Id',
      kind: 'anthropic',
      label: '   ',
    });
    expect(res.ok).toBe(false);
    expect(res.errors.join(' ')).toMatch(/provider id/i);
    expect(res.errors.join(' ')).toMatch(/unknown provider kind/i);
    expect(res.errors.join(' ')).toMatch(/label/i);
  });

  it('rejects non-boolean feature flags and bad baseUrl, model or description types', () => {
    const res = validateAiProviderDescriptor({
      ...valid,
      supportsTools: 'yes',
      supportsStream: 1,
      supportsEmbeddings: null,
      baseUrl: 'ftp://example.com',
      model: 123,
      description: 42,
    });
    expect(res.ok).toBe(false);
    const text = res.errors.join(' ');
    expect(text).toMatch(/supportsTools/);
    expect(text).toMatch(/supportsStream/);
    expect(text).toMatch(/supportsEmbeddings/);
    expect(text).toMatch(/baseUrl must start with http/);
    expect(text).toMatch(/model must be a string/);
    expect(text).toMatch(/description must be a string/);
  });

  it('rejects a non-string baseUrl', () => {
    const res = validateAiProviderDescriptor({ ...valid, baseUrl: 123 });
    expect(res.ok).toBe(false);
    expect(res.errors.join(' ')).toMatch(/baseUrl must be a string/);
  });
});

/* ------------------------------------------------------------------ */
/* Plugin validation                                                   */
/* ------------------------------------------------------------------ */

describe('validateAiPlugin', () => {
  it('accepts a minimal valid plugin', () => {
    expect(validateAiPlugin(makePlugin())).toEqual({ ok: true, errors: [] });
  });

  it('accepts a full plugin with tools, uiHook, permissions, temperature and maxTokens', () => {
    const plugin = makePlugin({
      tools: [
        {
          name: 'search_notes',
          description: 'Search notes',
          inputSchema: { type: 'object' },
          permission: 'vault.read',
        },
      ],
      uiHook: { point: 'command-palette', label: 'Summarize', id: 'summary-helper.cmd' },
      permissions: ['vault.read', 'commands'],
      temperature: 2,
      maxTokens: 512,
      prompt: { system: 'System', user: 'User {{text}}' },
    });
    expect(validateAiPlugin(plugin).ok).toBe(true);
    expect(validateAiPlugin(makePlugin({ prompt: { user: 'only user' } })).ok).toBe(true);
    expect(validateAiPlugin(makePlugin({ temperature: 0 })).ok).toBe(true);
    for (const point of AI_PLUGIN_UI_POINTS) {
      expect(validateAiPlugin(makePlugin({ uiHook: { point, label: 'X' } })).ok, point).toBe(true);
    }
  });

  it('rejects non-object input', () => {
    for (const bad of [null, undefined, 'plugin', 7, []]) {
      const res = validateAiPlugin(bad);
      expect(res.ok).toBe(false);
      expect(res.errors[0]).toMatch(/object/);
    }
  });

  it('rejects missing mandatory fields', () => {
    const res = validateAiPlugin({
      id: '',
      name: '  ',
      description: '',
      version: '',
      provider: '',
      prompt: null,
      tools: [],
    });
    expect(res.ok).toBe(false);
    const text = res.errors.join(' ');
    expect(text).toMatch(/id is required/);
    expect(text).toMatch(/name is required/);
    expect(text).toMatch(/description is required/);
    expect(text).toMatch(/version is required/);
    expect(text).toMatch(/provider is required/);
    expect(text).toMatch(/prompt must be an object/);
  });

  it('rejects invalid plugin ids', () => {
    for (const id of ['Bad', '-bad', '_bad', '.bad', 'with space', 'плохой']) {
      const res = validateAiPlugin(makePlugin({ id }));
      expect(res.ok, id).toBe(false);
      expect(res.errors.join(' ')).toMatch(/Invalid AI plugin id/);
    }
  });

  it('rejects invalid prompt shapes', () => {
    const noUser = validateAiPlugin(makePlugin({ prompt: { user: '   ' } }));
    expect(noUser.ok).toBe(false);
    expect(noUser.errors.join(' ')).toMatch(/prompt\.user/);

    const badSystem = validateAiPlugin(
      makePlugin({ prompt: { system: 42, user: 'Hi' } as unknown as AIPlugin['prompt'] }),
    );
    expect(badSystem.ok).toBe(false);
    expect(badSystem.errors.join(' ')).toMatch(/prompt\.system/);

    const notObject = validateAiPlugin(
      makePlugin({ prompt: 'text' as unknown as AIPlugin['prompt'] }),
    );
    expect(notObject.ok).toBe(false);
  });

  it('rejects invalid tools', () => {
    const notArray = validateAiPlugin(
      makePlugin({ tools: 'wat' as unknown as AIPlugin['tools'] }),
    );
    expect(notArray.ok).toBe(false);
    expect(notArray.errors.join(' ')).toMatch(/tools must be an array/);

    const res = validateAiPlugin(
      makePlugin({
        tools: [
          'not-an-object' as unknown as AIPlugin['tools'][number],
          { name: 'bad name', description: 'x', inputSchema: { type: 'object' } },
          { name: 'ok_tool', description: 'first', inputSchema: { type: 'object' } },
          { name: 'ok_tool', description: 'dup', inputSchema: { type: 'object' } },
          { name: 'no_desc', description: ' ', inputSchema: { type: 'object' } },
          { name: 'no_schema', description: 'x', inputSchema: [] as unknown as Record<string, never> },
          {
            name: 'bad_perm',
            description: 'x',
            inputSchema: { type: 'object' },
            permission: 'network' as unknown as AIPlugin['tools'][number]['permission'],
          },
        ],
      }),
    );
    expect(res.ok).toBe(false);
    const text = res.errors.join(' ');
    expect(text).toMatch(/index 0 must be an object/);
    expect(text).toMatch(/Invalid tool name "bad name"/);
    expect(text).toMatch(/Duplicate tool name "ok_tool"/);
    expect(text).toMatch(/Tool "no_desc" is missing description/);
    expect(text).toMatch(/Tool "no_schema" is missing inputSchema/);
    expect(text).toMatch(/Tool "bad_perm" has unknown permission/);
  });

  it('rejects invalid uiHook', () => {
    const notObject = validateAiPlugin(
      makePlugin({ uiHook: 'cmd' as unknown as AIPlugin['uiHook'] }),
    );
    expect(notObject.ok).toBe(false);
    expect(notObject.errors.join(' ')).toMatch(/uiHook must be an object/);

    const bad = validateAiPlugin(
      makePlugin({
        uiHook: {
          point: 'sidebar' as unknown as AIPlugin['uiHook'] extends infer H
            ? H extends { point: infer P }
              ? P
              : never
            : never,
          label: '  ',
          id: ' ',
        },
      }),
    );
    expect(bad.ok).toBe(false);
    const text = bad.errors.join(' ');
    expect(text).toMatch(/Unknown uiHook point/);
    expect(text).toMatch(/uiHook label is required/);
    expect(text).toMatch(/uiHook id must be a non-empty string/);
  });

  it('rejects unknown permissions', () => {
    const notArray = validateAiPlugin(
      makePlugin({ permissions: 'vault.read' as unknown as AIPlugin['permissions'] }),
    );
    expect(notArray.ok).toBe(false);
    expect(notArray.errors.join(' ')).toMatch(/permissions must be an array/);

    const unknown = validateAiPlugin(
      makePlugin({
        permissions: ['vault.read', 'network'] as unknown as AIPlugin['permissions'],
      }),
    );
    expect(unknown.ok).toBe(false);
    expect(unknown.errors.join(' ')).toMatch(/Unknown permission "network"/);
  });

  it('rejects out-of-range temperature and non-positive maxTokens', () => {
    for (const temperature of [-0.1, 2.1, Number.NaN, '0.5']) {
      const res = validateAiPlugin(
        makePlugin({ temperature: temperature as unknown as number }),
      );
      expect(res.ok, String(temperature)).toBe(false);
      expect(res.errors.join(' ')).toMatch(/temperature/);
    }
    for (const maxTokens of [0, -5, Number.POSITIVE_INFINITY, '100']) {
      const res = validateAiPlugin(makePlugin({ maxTokens: maxTokens as unknown as number }));
      expect(res.ok, String(maxTokens)).toBe(false);
      expect(res.errors.join(' ')).toMatch(/maxTokens/);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Templates and messages                                              */
/* ------------------------------------------------------------------ */

describe('renderAiPluginTemplate', () => {
  it('substitutes known keys, repeated placeholders and spaced braces', () => {
    expect(renderAiPluginTemplate('Hello {{name}}!', { name: 'Ann' })).toBe('Hello Ann!');
    expect(renderAiPluginTemplate('{{a}} + {{a}} = {{ a }}', { a: 2 })).toBe('2 + 2 = 2');
    expect(renderAiPluginTemplate('{{a.b}} {{c-d}}', { 'a.b': 'x', 'c-d': 'y' })).toBe('x y');
    expect(renderAiPluginTemplate('no placeholders', { a: 1 })).toBe('no placeholders');
  });

  it('keeps placeholders for missing keys, null and undefined', () => {
    expect(renderAiPluginTemplate('Hi {{name}}', {})).toBe('Hi {{name}}');
    expect(renderAiPluginTemplate('Hi {{name}}', { name: undefined })).toBe('Hi {{name}}');
    expect(renderAiPluginTemplate('Hi {{name}}', { name: null })).toBe('Hi {{name}}');
    expect(renderAiPluginTemplate('Hi {{name}}')).toBe('Hi {{name}}');
    expect(renderAiPluginTemplate('{{kept}} {{done}}', { done: 'yes' })).toBe(
      '{{kept}} yes',
    );
  });

  it('ignores inherited prototype keys', () => {
    expect(renderAiPluginTemplate('{{toString}} {{__proto__}}', {})).toBe(
      '{{toString}} {{__proto__}}',
    );
    expect(renderAiPluginTemplate('{{constructor}}', { constructor: undefined })).toBe(
      '{{constructor}}',
    );
  });

  it('substitutes falsy values and does not re-scan inserted values', () => {
    expect(renderAiPluginTemplate('{{zero}} {{no}} {{empty}}', { zero: 0, no: false, empty: '' })).toBe(
      '0 false ',
    );
    expect(renderAiPluginTemplate('{{a}}', { a: '{{b}}', b: 'secret' })).toBe('{{b}}');
  });

  it('returns an empty string for non-string templates', () => {
    expect(renderAiPluginTemplate(null as unknown as string, { a: 1 })).toBe('');
    expect(renderAiPluginTemplate(undefined as unknown as string)).toBe('');
  });
});

describe('buildAiPluginMessages', () => {
  it('builds system and user messages with rendered variables', () => {
    const plugin = makePlugin({
      prompt: { system: 'You are {{role}}.', user: 'Summarize: {{text}} [{{lang}}]' },
    });
    const messages = buildAiPluginMessages(plugin, {
      role: 'an editor',
      text: 'Hello world',
      lang: 'en',
    });
    expect(messages).toEqual([
      { role: 'system', content: 'You are an editor.' },
      { role: 'user', content: 'Summarize: Hello world [en]' },
    ]);
  });

  it('omits system when absent or blank and keeps unresolved placeholders', () => {
    const noSystem = buildAiPluginMessages(makePlugin({ prompt: { user: 'Do {{thing}}' } }));
    expect(noSystem).toEqual([{ role: 'user', content: 'Do {{thing}}' }]);

    const blankSystem = buildAiPluginMessages(
      makePlugin({ prompt: { system: '   ', user: 'Hi' } }),
      {},
    );
    expect(blankSystem).toEqual([{ role: 'user', content: 'Hi' }]);

    const placeholderSystem = buildAiPluginMessages(
      makePlugin({ prompt: { system: 'Role: {{role}}', user: 'Hi' } }),
      {},
    );
    expect(placeholderSystem).toEqual([
      { role: 'system', content: 'Role: {{role}}' },
      { role: 'user', content: 'Hi' },
    ]);
  });
});

/* ------------------------------------------------------------------ */
/* Registry                                                            */
/* ------------------------------------------------------------------ */

describe('createAiPluginRegistry', () => {
  it('registers, lists, gets and unregisters plugins in order', () => {
    const registry = createAiPluginRegistry();
    expect(registry).toBeInstanceOf(AiPluginRegistry);
    const a = makePlugin({ id: 'alpha', uiHook: { point: 'command-palette', label: 'Alpha' } });
    const b = makePlugin({ id: 'beta', uiHook: { point: 'block-menu', label: 'Beta' } });
    registry.register(a);
    registry.register(b);
    expect(registry.has('alpha')).toBe(true);
    expect(registry.has('beta')).toBe(true);
    expect(registry.get('alpha')).toBe(a);
    expect(registry.get('missing')).toBeUndefined();
    expect(registry.list()).toEqual([a, b]);

    registry.unregister('alpha');
    expect(registry.has('alpha')).toBe(false);
    expect(registry.list()).toEqual([b]);
    registry.unregister('missing');

    registry.clear();
    expect(registry.list()).toEqual([]);
  });

  it('throws on duplicate id and invalid plugin', () => {
    const registry = createAiPluginRegistry();
    registry.register(makePlugin({ id: 'dup' }));
    expect(() => registry.register(makePlugin({ id: 'dup' }))).toThrow(/already registered/);
    expect(() => registry.register(makePlugin({ id: 'Bad Id' }))).toThrow(/Invalid AI plugin/);
    expect(() => registry.register(makePlugin({ id: 'no-prompt', prompt: null as never }))).toThrow(
      /Invalid AI plugin/,
    );
  });

  it('finds plugins by ui point', () => {
    const registry = createAiPluginRegistry();
    const a = makePlugin({ id: 'alpha', uiHook: { point: 'command-palette', label: 'Alpha' } });
    const b = makePlugin({ id: 'beta', uiHook: { point: 'ai-action', label: 'Beta' } });
    const c = makePlugin({ id: 'gamma', uiHook: { point: 'command-palette', label: 'Gamma' } });
    const d = makePlugin({ id: 'delta' });
    registry.register(a);
    registry.register(b);
    registry.register(c);
    registry.register(d);
    expect(registry.findByUiPoint('command-palette')).toEqual([a, c]);
    expect(registry.findByUiPoint('ai-action')).toEqual([b]);
    expect(registry.findByUiPoint('dock-panel')).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* Bridge to plugins.ts                                                */
/* ------------------------------------------------------------------ */

describe('plugins.ts bridge', () => {
  it('toAppPlugin maps fields and registers a command for command-palette and ai-action', () => {
    const appPlugin = toAppPlugin(
      makePlugin({
        uiHook: { point: 'command-palette', label: 'Run summary' },
      }),
    );
    expect(appPlugin.manifest).toEqual({
      id: 'summary-helper',
      name: 'Summary helper',
      version: '1.0.0',
      description: 'Summarizes selected text',
    });

    const registry = createPluginRegistry();
    registry.register(appPlugin);
    const commands = registry.commands();
    expect(commands).toHaveLength(1);
    expect(commands[0].id).toBe('summary-helper.run');
    expect(commands[0].title).toBe('Run summary');
    expect(commands[0].hint).toBe('Summarizes selected text');
    expect(() => commands[0].run()).not.toThrow();
    expect(registry.slashItems()).toEqual([]);
    expect(registry.blockTypes()).toEqual([]);

    const actionRegistry = createPluginRegistry();
    actionRegistry.register(
      toAppPlugin(makePlugin({ id: 'act', uiHook: { point: 'ai-action', label: 'Action' } })),
    );
    expect(actionRegistry.commands().map((c) => c.id)).toEqual(['act.run']);
  });

  it('toAppPlugin registers slash items for block-menu and selection-toolbar', () => {
    for (const point of ['block-menu', 'selection-toolbar'] as const) {
      const registry = createPluginRegistry();
      registry.register(
        toAppPlugin(makePlugin({ id: 'slashy', uiHook: { point, label: 'Slash me' } })),
      );
      expect(registry.slashItems()).toHaveLength(1);
      expect(registry.slashItems()[0].id).toBe('slashy.slash');
      expect(registry.slashItems()[0].title).toBe('Slash me');
      expect(registry.commands()).toEqual([]);
    }
  });

  it('toAppPlugin registers a block type for dock-panel and honours hook.id', () => {
    const registry = createPluginRegistry();
    registry.register(
      toAppPlugin(
        makePlugin({
          id: 'panel',
          uiHook: { point: 'dock-panel', label: 'AI panel', id: 'custom-panel' },
        }),
      ),
    );
    expect(registry.blockTypes()).toEqual([
      { type: 'custom-panel', title: 'AI panel' },
    ]);

    const commandRegistry = createPluginRegistry();
    commandRegistry.register(
      toAppPlugin(
        makePlugin({
          id: 'custom-cmd',
          uiHook: { point: 'command-palette', label: 'Cmd', id: 'custom.id' },
        }),
      ),
    );
    expect(commandRegistry.commands()[0].id).toBe('custom.id');
  });

  it('toAppPlugin without uiHook registers no contributions', () => {
    const registry = createPluginRegistry();
    registry.register(toAppPlugin(makePlugin({ id: 'silent' })));
    expect(registry.commands()).toEqual([]);
    expect(registry.slashItems()).toEqual([]);
    expect(registry.blockTypes()).toEqual([]);
    expect(registry.themes()).toEqual([]);
  });

  it('installAiPlugins registers plugins and validates them', () => {
    const pluginRegistry = createPluginRegistry();
    const plugins = [
      makePlugin({ id: 'first', uiHook: { point: 'command-palette', label: 'First' } }),
      makePlugin({ id: 'second', uiHook: { point: 'block-menu', label: 'Second' } }),
    ];
    const installed = installAiPlugins(pluginRegistry, plugins);
    expect(installed).toHaveLength(2);
    expect(pluginRegistry.list().map((p) => p.manifest.id)).toEqual(['first', 'second']);
    expect(pluginRegistry.commands().map((c) => c.id)).toEqual(['first.run']);
    expect(pluginRegistry.slashItems().map((s) => s.id)).toEqual(['second.slash']);

    pluginRegistry.setEnabled('first', false);
    expect(pluginRegistry.commands()).toEqual([]);
    pluginRegistry.setEnabled('first', true);
    expect(pluginRegistry.commands().map((c) => c.id)).toEqual(['first.run']);

    expect(() => installAiPlugins(createPluginRegistry(), [makePlugin({ id: 'Bad Id' })])).toThrow(
      /Invalid AI plugin/,
    );
  });

  it('collectAiPluginUiHooks returns entries for plugins with a uiHook', () => {
    const plugins = [
      makePlugin({ id: 'one', uiHook: { point: 'command-palette', label: 'One' } }),
      makePlugin({ id: 'two' }),
      makePlugin({ id: 'three', uiHook: { point: 'dock-panel', label: 'Three', id: 'three.hook' } }),
    ];
    expect(collectAiPluginUiHooks(plugins)).toEqual([
      {
        pluginId: 'one',
        pluginName: 'Summary helper',
        id: 'one.run',
        point: 'command-palette',
        label: 'One',
      },
      {
        pluginId: 'three',
        pluginName: 'Summary helper',
        id: 'three.hook',
        point: 'dock-panel',
        label: 'Three',
      },
    ]);
    expect(collectAiPluginUiHooks([])).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* Execution                                                           */
/* ------------------------------------------------------------------ */

describe('runAiPlugin', () => {
  it('renders variables and returns text from a string chat result', async () => {
    const calls: ChatMessage[][] = [];
    const res = await runAiPlugin(
      makePlugin({ prompt: { system: 'Sys {{role}}', user: 'Summarize {{text}}' } }),
      { variables: { role: 'editor', text: 'Long note' } },
      {
        chat: async (messages) => {
          calls.push(messages);
          return 'A short summary';
        },
      },
    );
    expect(res).toEqual({ ok: true, text: 'A short summary' });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual([
      { role: 'system', content: 'Sys editor' },
      { role: 'user', content: 'Summarize Long note' },
    ]);
  });

  it('handles object chat results: ok true, ok false and missing error', async () => {
    const plugin = makePlugin();
    expect(
      await runAiPlugin(plugin, {}, { chat: async () => ({ ok: true, text: 'Done' }) }),
    ).toEqual({ ok: true, text: 'Done' });
    expect(await runAiPlugin(plugin, {}, { chat: async () => ({ ok: true }) })).toEqual({
      ok: true,
      text: '',
    });
    expect(
      await runAiPlugin(plugin, {}, { chat: async () => ({ ok: false, error: 'Rate limit' }) }),
    ).toEqual({ ok: false, error: 'Rate limit' });
    expect(await runAiPlugin(plugin, {}, { chat: async () => ({ ok: false }) })).toEqual({
      ok: false,
      error: 'Chat request failed.',
    });
  });

  it('rejects invalid plugins without calling chat', async () => {
    let called = false;
    const res = await runAiPlugin(
      makePlugin({ id: 'Bad Id' }),
      {},
      {
        chat: async () => {
          called = true;
          return 'x';
        },
      },
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/Invalid AI plugin/);
    expect(called).toBe(false);
  });

  it('catches exceptions thrown by chat and missing chat dependency', async () => {
    const thrown = await runAiPlugin(makePlugin(), {}, {
      chat: async () => {
        throw new Error('Network down');
      },
    });
    expect(thrown).toEqual({ ok: false, error: 'Network down' });

    const nonError = await runAiPlugin(makePlugin(), {}, {
      chat: async () => {
        throw 'boom';
      },
    });
    expect(nonError).toEqual({ ok: false, error: 'boom' });

    expect(await runAiPlugin(makePlugin(), {}, {})).toEqual({
      ok: false,
      error: 'Chat function is required.',
    });
  });

  it('treats non-object non-string chat results as an error', async () => {
    const res = await runAiPlugin(makePlugin(), {}, {
      chat: async () => null as unknown as string,
    });
    expect(res).toEqual({ ok: false, error: 'Chat returned an invalid result.' });
  });
});

describe('runAiPluginTool', () => {
  it('runs an allowed tool and passes tool and args to the runner', async () => {
    const plugin = makeToolPlugin();
    let receivedToolName = '';
    let receivedArgs: Record<string, unknown> | undefined;
    const res = await runAiPluginTool(plugin, 'read_note', { noteId: 'n1' }, async (tool, args) => {
      receivedToolName = tool.name;
      receivedArgs = args;
      return { content: 'hello' };
    });
    expect(res).toEqual({ ok: true, result: { content: 'hello' } });
    expect(receivedToolName).toBe('read_note');
    expect(receivedArgs).toEqual({ noteId: 'n1' });
  });

  it('runs a tool without declared permission even when plugin grants none', async () => {
    const plugin = makePlugin({
      tools: [{ name: 'ping', description: 'Ping', inputSchema: { type: 'object' } }],
    });
    const res = await runAiPluginTool(plugin, 'ping', {}, () => 'pong');
    expect(res).toEqual({ ok: true, result: 'pong' });
  });

  it('denies a tool whose permission is not granted by the plugin', async () => {
    let called = false;
    const plugin = makeToolPlugin({ permissions: ['vault.write'] });
    const res = await runAiPluginTool(plugin, 'read_note', { noteId: 'n1' }, () => {
      called = true;
      return 'nope';
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toMatch(/Permission "vault\.read" is required/);
    }
    expect(called).toBe(false);

    const noPermissions = await runAiPluginTool(
      makeToolPlugin({ permissions: undefined }),
      'read_note',
      { noteId: 'n1' },
      () => 'x',
    );
    expect(noPermissions.ok).toBe(false);
  });

  it('reports unknown or empty tool names', async () => {
    const plugin = makeToolPlugin();
    const unknown = await runAiPluginTool(plugin, 'missing_tool', {}, () => 'x');
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.error).toMatch(/Unknown tool "missing_tool"/);

    const empty = await runAiPluginTool(plugin, '   ', {}, () => 'x');
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toMatch(/Tool name is required/);

    const badPlugin = await runAiPluginTool(
      { ...plugin, tools: 'nope' as unknown as AIPlugin['tools'] },
      'ping',
      {},
      () => 'x',
    );
    expect(badPlugin.ok).toBe(false);
  });

  it('validates required arguments and object shape', async () => {
    const plugin = makeToolPlugin();
    let called = false;
    const runner = () => {
      called = true;
      return 'ok';
    };

    const missing = await runAiPluginTool(plugin, 'read_note', {}, runner);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error).toMatch(/missing required argument "noteId"/);

    const undef = await runAiPluginTool(plugin, 'read_note', { noteId: undefined }, runner);
    expect(undef.ok).toBe(false);

    const badArgs = await runAiPluginTool(
      plugin,
      'read_note',
      [] as unknown as Record<string, unknown>,
      runner,
    );
    expect(badArgs.ok).toBe(false);
    if (!badArgs.ok) expect(badArgs.error).toMatch(/arguments must be an object/);

    expect(called).toBe(false);
  });

  it('catches runner exceptions and requires a runner function', async () => {
    const plugin = makeToolPlugin();
    const thrown = await runAiPluginTool(plugin, 'read_note', { noteId: 'n1' }, () => {
      throw new Error('Disk error');
    });
    expect(thrown).toEqual({ ok: false, error: 'Disk error' });

    const noRunner = await runAiPluginTool(
      plugin,
      'read_note',
      { noteId: 'n1' },
      null as unknown as () => string,
    );
    expect(noRunner).toEqual({ ok: false, error: 'Tool runner is required.' });
  });
});
