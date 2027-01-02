import { describe, expect, it, vi } from 'vitest';
import { validateAiPlugin } from '../../core/aiPlugins';
import {
  BUILTIN_AI_PLUGINS,
  aiPluginVariables,
  aiPluginsForPoint,
  buildAiPluginPaletteCommands,
  getAiPluginRegistry,
  runAiPluginWithChat,
} from './aiPluginsUi';

describe('aiPluginsUi: подключение AI-плагинов к UI', () => {
  it('встроенные AI-плагины валидны и уникальны', () => {
    expect(BUILTIN_AI_PLUGINS.length).toBeGreaterThanOrEqual(2);
    const ids = BUILTIN_AI_PLUGINS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const plugin of BUILTIN_AI_PLUGINS) {
      const res = validateAiPlugin(plugin);
      expect(res.ok, `${plugin.id}: ${res.errors.join('; ')}`).toBe(true);
      expect(plugin.uiHook).toBeTruthy();
    }
  });

  it('реестр содержит встроенные плагины и возвращается тем же экземпляром', () => {
    const reg = getAiPluginRegistry();
    expect(getAiPluginRegistry()).toBe(reg);
    for (const plugin of BUILTIN_AI_PLUGINS) {
      expect(reg.get(plugin.id)).toEqual(plugin);
    }
  });

  it('aiPluginsForPoint фильтрует по точке uiHook', () => {
    const actions = aiPluginsForPoint(BUILTIN_AI_PLUGINS, 'ai-action');
    expect(actions.map((p) => p.id)).toContain('action-items');
    expect(actions.every((p) => p.uiHook?.point === 'ai-action')).toBe(true);

    const palette = aiPluginsForPoint(BUILTIN_AI_PLUGINS, 'command-palette');
    expect(palette.map((p) => p.id)).toContain('key-questions');
    expect(palette.every((p) => p.uiHook?.point === 'command-palette')).toBe(true);

    expect(aiPluginsForPoint(BUILTIN_AI_PLUGINS, 'dock-panel')).toEqual([]);
    expect(aiPluginsForPoint(undefined, 'ai-action')).toEqual([]);
  });

  it('buildAiPluginPaletteCommands строит команды только для command-palette', () => {
    const runs: string[] = [];
    const commands = buildAiPluginPaletteCommands(BUILTIN_AI_PLUGINS, (p) => runs.push(p.id));
    expect(commands.length).toBe(
      aiPluginsForPoint(BUILTIN_AI_PLUGINS, 'command-palette').length,
    );
    const cmd = commands.find((c) => c.id === 'ai-plugin:key-questions');
    expect(cmd).toBeTruthy();
    expect(cmd?.title).toBe('AI-плагин: вопросы к заметке');
    expect(cmd?.group).toBe('AI-плагины');
    expect(cmd?.hint).toBeTruthy();
    cmd?.run();
    expect(runs).toEqual(['key-questions']);
    // ai-action плагины в палитру не попадают
    expect(commands.some((c) => c.id === 'ai-plugin:action-items')).toBe(false);
  });

  it('aiPluginVariables подставляет текст во все плейсхолдеры', () => {
    expect(aiPluginVariables('Привет', 'Заметка')).toEqual({
      text: 'Привет',
      page: 'Привет',
      content: 'Привет',
      title: 'Заметка',
    });
  });

  it('runAiPluginWithChat отправляет промпт плагина в модель и возвращает текст', async () => {
    const fetchImpl = vi.fn(async () =>
      ({
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () =>
          JSON.stringify({ choices: [{ message: { content: 'Готовый ответ' } }] }),
      }) as unknown as Response,
    );
    const plugin = BUILTIN_AI_PLUGINS.find((p) => p.id === 'action-items')!;
    const res = await runAiPluginWithChat(
      plugin,
      {
        enabled: true,
        provider: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'test-key',
        model: 'gpt-4o-mini',
      },
      { variables: aiPluginVariables('Купить хлеб', 'Список дел') },
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );
    expect(res).toEqual({ ok: true, text: 'Готовый ответ' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const body = JSON.parse(
      String((fetchImpl.mock.calls[0] as unknown as [string, { body: string }])[1].body),
    ) as { messages: Array<{ role: string; content: string }> };
    const joined = body.messages.map((m) => m.content).join('\n');
    expect(joined).toContain('Купить хлеб');
    expect(joined).not.toContain('{{text}}');
  });

  it('runAiPluginWithChat возвращает ошибку при сбое запроса', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('сеть недоступна');
    });
    const plugin = BUILTIN_AI_PLUGINS[0];
    const res = await runAiPluginWithChat(
      plugin,
      {
        enabled: true,
        provider: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'k',
        model: 'm',
      },
      { variables: aiPluginVariables('текст', '') },
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('сеть недоступна');
  });
});
