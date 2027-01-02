import { tr } from '../../core/i18n';
import { runChat, type AiSettings } from '../../core/ai';
import {
  createAiPluginRegistry,
  runAiPlugin,
  type AIPlugin,
  type AiPluginChatFn,
  type AiPluginRegistry,
  type AiPluginUiPoint,
  type AiPluginRunContext,
  type AiPluginRunResult,
} from '../../core/aiPlugins';
import type { PaletteCommand } from '../CommandPalette';

/** Встроенные AI-плагины, подключённые к панели ИИ и палитре команд. */
export const BUILTIN_AI_PLUGINS: AIPlugin[] = [
  {
    id: 'action-items',
    name: tr("Список задач"),
    description: tr("Выделяет из заметки конкретные задачи и шаги"),
    version: '1.0.0',
    provider: 'openai',
    prompt: {
      system: tr("Ты — помощник по работе с заметками. Отвечай кратко и по делу на языке заметки."),
      user: tr("Выдели из текста ниже конкретные задачи и шаги списком «- [ ] …». Ничего не выдумывай.\n\n{{text}}"),
    },
    tools: [],
    uiHook: { point: 'ai-action', label: tr("Выделить задачи"), id: 'action-items.run' },
    permissions: [],
  },
  {
    id: 'key-questions',
    name: tr("Вопросы к заметке"),
    description: tr("Составляет вопросы, которые помогают проверить понимание заметки"),
    version: '1.0.0',
    provider: 'openai',
    prompt: {
      system: tr("Ты — внимательный редактор заметок. Отвечай на языке заметки."),
      user: tr("Составь 5 вопросов к тексту ниже, которые помогут проверить его понимание. Верни только вопросы.\n\n{{text}}"),
    },
    tools: [],
    uiHook: { point: 'command-palette', label: tr("AI-плагин: вопросы к заметке"), id: 'key-questions.run' },
    permissions: [],
  },
];

let aiPluginRegistry: AiPluginRegistry | null = null;

/** Реестр AI-плагинов приложения: создаётся один раз и содержит встроенные плагины. */
export function getAiPluginRegistry(): AiPluginRegistry {
  if (!aiPluginRegistry) {
    const reg = createAiPluginRegistry();
    for (const plugin of BUILTIN_AI_PLUGINS) {
      try {
        reg.register(plugin);
      } catch {
        /* дубликат плагина */
      }
    }
    aiPluginRegistry = reg;
  }
  return aiPluginRegistry;
}

/** Плагины, объявившие uiHook в указанной точке интерфейса. */
export function aiPluginsForPoint(
  plugins: readonly AIPlugin[] | undefined,
  point: AiPluginUiPoint,
): AIPlugin[] {
  return (plugins ?? []).filter((p) => p && p.uiHook && p.uiHook.point === point);
}

/** Команды палитры для AI-плагинов с uiHook.point === 'command-palette'. */
export function buildAiPluginPaletteCommands(
  plugins: readonly AIPlugin[] | undefined,
  onRun: (plugin: AIPlugin) => void,
): PaletteCommand[] {
  return aiPluginsForPoint(plugins, 'command-palette').map((plugin) => ({
    id: `ai-plugin:${plugin.id}`,
    title: plugin.uiHook?.label || plugin.name,
    hint: plugin.description,
    group: tr("AI-плагины"),
    keywords: tr("ai плагин {0} {1}", plugin.name, plugin.description),
    run: () => onRun(plugin),
  }));
}

/** Переменные плейсхолдеров {{text}}, {{page}}, {{content}}, {{title}}. */
export function aiPluginVariables(text: string, title: string): Record<string, string> {
  return { text, page: text, content: text, title };
}

export interface RunAiPluginChatOptions {
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

/**
 * Запускает AI-плагин через настроенный ИИ приложения (runChat из core/ai.ts):
 * промпт плагина превращается в сообщения и отправляется в модель.
 */
export function runAiPluginWithChat(
  plugin: AIPlugin,
  ai: AiSettings,
  ctx: AiPluginRunContext = {},
  opts: RunAiPluginChatOptions = {},
): Promise<AiPluginRunResult> {
  const chat: AiPluginChatFn = async (messages) => {
    const res = await runChat(ai, messages, opts.fetchImpl, opts.signal);
    return { ok: res.ok, text: res.content, error: res.error };
  };
  return runAiPlugin(plugin, ctx, { chat });
}
