/**
 * AI plugins core for itsnotes (Wave 4).
 *
 * Pure TypeScript without DOM: provider descriptors and presets, a declarative
 * AI plugin model with {{var}} prompt templates, validation, an AI plugin
 * registry, a bridge into the itsnotes plugin registry (plugins.ts), and
 * execution helpers for plugins and their tools.
 */

import { defaultBaseUrl, defaultModel } from './ai';
import type { AiProvider, ChatMessage } from './ai';
import type { JsonSchema } from './mcp';
import { definePlugin } from './plugins';
import type { AppPlugin, PluginRegistry } from './plugins';
import { PLUGIN_PERMISSIONS } from './pluginHost';
import type { PluginPermission } from './pluginHost';

/* ------------------------------------------------------------------ */
/* Providers                                                           */
/* ------------------------------------------------------------------ */

export type AiProviderKind = AiProvider | 'local-onnx';

export const AI_PROVIDER_KINDS: readonly AiProviderKind[] = [
  'openai',
  'openrouter',
  'ollama',
  'custom',
  'local-onnx',
];

export interface AiProviderDescriptor {
  id: string;
  kind: AiProviderKind;
  label: string;
  baseUrl?: string;
  model?: string;
  supportsTools: boolean;
  supportsStream: boolean;
  supportsEmbeddings: boolean;
  description?: string;
}

const PROVIDER_ID_RE = /^[a-z0-9][a-z0-9._-]*$/;

/** Preset provider descriptors built from the defaults in ai.ts. */
export const AI_PROVIDER_PRESETS: AiProviderDescriptor[] = [
  {
    id: 'ollama',
    kind: 'ollama',
    label: 'Ollama (local)',
    baseUrl: defaultBaseUrl('ollama'),
    model: defaultModel('ollama'),
    supportsTools: true,
    supportsStream: true,
    supportsEmbeddings: true,
    description: 'Local Ollama server with an OpenAI-compatible API.',
  },
  {
    id: 'openai',
    kind: 'openai',
    label: 'OpenAI',
    baseUrl: defaultBaseUrl('openai'),
    model: defaultModel('openai'),
    supportsTools: true,
    supportsStream: true,
    supportsEmbeddings: true,
  },
  {
    id: 'openrouter',
    kind: 'openrouter',
    label: 'OpenRouter',
    baseUrl: defaultBaseUrl('openrouter'),
    model: defaultModel('openrouter'),
    supportsTools: true,
    supportsStream: true,
    supportsEmbeddings: false,
  },
  {
    id: 'custom',
    kind: 'custom',
    label: 'Custom OpenAI-compatible API',
    baseUrl: defaultBaseUrl('custom'),
    model: defaultModel('custom'),
    supportsTools: true,
    supportsStream: true,
    supportsEmbeddings: false,
  },
  {
    id: 'local-onnx',
    kind: 'local-onnx',
    label: 'Local ONNX runtime',
    model: 'local-onnx',
    supportsTools: false,
    supportsStream: false,
    supportsEmbeddings: true,
    description: 'Offline in-process ONNX inference without network access.',
  },
];

/** Finds a provider preset by descriptor id first, then by provider kind. */
export function findAiProviderPreset(idOrKind: string): AiProviderDescriptor | undefined {
  const key = typeof idOrKind === 'string' ? idOrKind.trim() : '';
  if (!key) return undefined;
  return (
    AI_PROVIDER_PRESETS.find((p) => p.id === key) ??
    AI_PROVIDER_PRESETS.find((p) => p.kind === key)
  );
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isKnownPermission(v: unknown): v is PluginPermission {
  return typeof v === 'string' && (PLUGIN_PERMISSIONS as readonly string[]).includes(v);
}

function isKnownProviderKind(v: unknown): v is AiProviderKind {
  return typeof v === 'string' && (AI_PROVIDER_KINDS as readonly string[]).includes(v);
}

/** Validates a provider descriptor; returns all problems in English ASCII. */
export function validateAiProviderDescriptor(input: unknown): ValidationResult {
  const errors: string[] = [];
  if (!isRecord(input)) {
    return { ok: false, errors: ['Provider descriptor must be an object.'] };
  }

  const id = typeof input.id === 'string' ? input.id : '';
  if (!id.trim()) {
    errors.push('Provider id is required.');
  } else if (!PROVIDER_ID_RE.test(id)) {
    errors.push(
      `Invalid provider id "${id}": use lowercase Latin letters, digits, ".", "_" and "-", starting with a letter or digit.`,
    );
  }

  if (!isKnownProviderKind(input.kind)) {
    errors.push(`Unknown provider kind "${String(input.kind)}".`);
  }

  if (typeof input.label !== 'string' || !input.label.trim()) {
    errors.push('Provider label is required.');
  }

  if (input.baseUrl !== undefined) {
    if (typeof input.baseUrl !== 'string') {
      errors.push('Provider baseUrl must be a string.');
    } else if (input.baseUrl.trim() && !/^https?:\/\//i.test(input.baseUrl.trim())) {
      errors.push('Provider baseUrl must start with http:// or https://.');
    }
  }

  if (input.model !== undefined && typeof input.model !== 'string') {
    errors.push('Provider model must be a string.');
  }

  const flags = ['supportsTools', 'supportsStream', 'supportsEmbeddings'] as const;
  for (const flag of flags) {
    if (typeof input[flag] !== 'boolean') {
      errors.push(`Provider field "${flag}" must be a boolean.`);
    }
  }

  if (input.description !== undefined && typeof input.description !== 'string') {
    errors.push('Provider description must be a string.');
  }

  return { ok: errors.length === 0, errors };
}

/* ------------------------------------------------------------------ */
/* AI plugin model                                                     */
/* ------------------------------------------------------------------ */

export type AiPluginUiPoint =
  | 'block-menu'
  | 'selection-toolbar'
  | 'command-palette'
  | 'dock-panel'
  | 'ai-action';

export const AI_PLUGIN_UI_POINTS: readonly AiPluginUiPoint[] = [
  'block-menu',
  'selection-toolbar',
  'command-palette',
  'dock-panel',
  'ai-action',
];

export interface AiPluginTool {
  name: string;
  description: string;
  inputSchema: JsonSchema;
  permission?: PluginPermission;
}

export interface AiPluginPrompt {
  system?: string;
  user: string;
}

export interface AiPluginUiHook {
  point: AiPluginUiPoint;
  label: string;
  id?: string;
}

export interface AIPlugin {
  id: string;
  name: string;
  description: string;
  version: string;
  /** Provider descriptor id or provider kind, e.g. "openai" or "local-onnx". */
  provider: string;
  prompt: AiPluginPrompt;
  tools: AiPluginTool[];
  uiHook?: AiPluginUiHook;
  permissions?: PluginPermission[];
  temperature?: number;
  maxTokens?: number;
}

const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]*$/;
const TOOL_NAME_RE = /^[a-zA-Z0-9_-]{1,64}$/;

/** Validates an AI plugin definition; returns all problems in English ASCII. */
export function validateAiPlugin(input: unknown): ValidationResult {
  const errors: string[] = [];
  if (!isRecord(input)) {
    return { ok: false, errors: ['AI plugin definition must be an object.'] };
  }

  const id = typeof input.id === 'string' ? input.id : '';
  if (!id.trim()) {
    errors.push('AI plugin id is required.');
  } else if (!PLUGIN_ID_RE.test(id)) {
    errors.push(
      `Invalid AI plugin id "${id}": use lowercase Latin letters, digits, ".", "_" and "-", starting with a letter or digit.`,
    );
  }

  if (typeof input.name !== 'string' || !input.name.trim()) {
    errors.push('AI plugin name is required.');
  }
  if (typeof input.description !== 'string' || !input.description.trim()) {
    errors.push('AI plugin description is required.');
  }
  if (typeof input.version !== 'string' || !input.version.trim()) {
    errors.push('AI plugin version is required.');
  }
  if (typeof input.provider !== 'string' || !input.provider.trim()) {
    errors.push('AI plugin provider is required.');
  }

  if (!isRecord(input.prompt)) {
    errors.push('AI plugin prompt must be an object.');
  } else {
    if (typeof input.prompt.user !== 'string' || !input.prompt.user.trim()) {
      errors.push('AI plugin prompt.user is required.');
    }
    if (input.prompt.system !== undefined && typeof input.prompt.system !== 'string') {
      errors.push('AI plugin prompt.system must be a string.');
    }
  }

  if (!Array.isArray(input.tools)) {
    errors.push('AI plugin tools must be an array.');
  } else {
    const seen = new Set<string>();
    input.tools.forEach((tool, index) => {
      if (!isRecord(tool)) {
        errors.push(`Tool at index ${index} must be an object.`);
        return;
      }
      const name = typeof tool.name === 'string' ? tool.name.trim() : '';
      const label = name || String(index);
      if (!name) {
        errors.push(`Tool at index ${index} is missing name.`);
      } else if (!TOOL_NAME_RE.test(name)) {
        errors.push(
          `Invalid tool name "${name}": use Latin letters, digits, "_" and "-" (up to 64 characters).`,
        );
      } else if (seen.has(name)) {
        errors.push(`Duplicate tool name "${name}".`);
      } else {
        seen.add(name);
      }
      if (typeof tool.description !== 'string' || !tool.description.trim()) {
        errors.push(`Tool "${label}" is missing description.`);
      }
      if (!isRecord(tool.inputSchema)) {
        errors.push(`Tool "${label}" is missing inputSchema.`);
      }
      if (tool.permission !== undefined && !isKnownPermission(tool.permission)) {
        errors.push(`Tool "${label}" has unknown permission "${String(tool.permission)}".`);
      }
    });
  }

  if (input.uiHook !== undefined) {
    if (!isRecord(input.uiHook)) {
      errors.push('AI plugin uiHook must be an object.');
    } else {
      const point = input.uiHook.point;
      if (
        typeof point !== 'string' ||
        !(AI_PLUGIN_UI_POINTS as readonly string[]).includes(point)
      ) {
        errors.push(`Unknown uiHook point "${String(point)}".`);
      }
      if (typeof input.uiHook.label !== 'string' || !input.uiHook.label.trim()) {
        errors.push('uiHook label is required.');
      }
      if (
        input.uiHook.id !== undefined &&
        (typeof input.uiHook.id !== 'string' || !input.uiHook.id.trim())
      ) {
        errors.push('uiHook id must be a non-empty string.');
      }
    }
  }

  if (input.permissions !== undefined) {
    if (!Array.isArray(input.permissions)) {
      errors.push('AI plugin permissions must be an array.');
    } else {
      for (const permission of input.permissions) {
        if (!isKnownPermission(permission)) {
          errors.push(`Unknown permission "${String(permission)}".`);
        }
      }
    }
  }

  if (input.temperature !== undefined) {
    if (
      typeof input.temperature !== 'number' ||
      !Number.isFinite(input.temperature) ||
      input.temperature < 0 ||
      input.temperature > 2
    ) {
      errors.push('AI plugin temperature must be a number between 0 and 2.');
    }
  }

  if (input.maxTokens !== undefined) {
    if (
      typeof input.maxTokens !== 'number' ||
      !Number.isFinite(input.maxTokens) ||
      input.maxTokens <= 0
    ) {
      errors.push('AI plugin maxTokens must be a positive number.');
    }
  }

  return { ok: errors.length === 0, errors };
}

/* ------------------------------------------------------------------ */
/* Templates and messages                                              */
/* ------------------------------------------------------------------ */

/**
 * Substitutes {{key}} placeholders from vars. Keys may contain letters, digits,
 * ".", "_" and "-", with optional spaces inside the braces. Missing keys,
 * null and undefined values leave the placeholder unchanged in the output;
 * values are converted with String() and are not re-scanned for placeholders.
 */
export function renderAiPluginTemplate(
  tpl: string,
  vars?: Record<string, unknown> | null,
): string {
  if (typeof tpl !== 'string') return '';
  const source = isRecord(vars) ? vars : {};
  return tpl.replace(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g, (match, key: string) => {
    if (!Object.prototype.hasOwnProperty.call(source, key)) return match;
    const value = source[key];
    if (value === undefined || value === null) return match;
    return String(value);
  });
}

/** Builds chat messages for an AI plugin: optional system prompt plus user prompt. */
export function buildAiPluginMessages(
  plugin: AIPlugin,
  vars?: Record<string, unknown> | null,
): ChatMessage[] {
  const messages: ChatMessage[] = [];
  const systemTpl = typeof plugin?.prompt?.system === 'string' ? plugin.prompt.system : '';
  if (systemTpl.trim()) {
    const system = renderAiPluginTemplate(systemTpl, vars);
    if (system.trim()) messages.push({ role: 'system', content: system });
  }
  const userTpl = typeof plugin?.prompt?.user === 'string' ? plugin.prompt.user : '';
  const user = renderAiPluginTemplate(userTpl, vars);
  messages.push({ role: 'user', content: user });
  return messages;
}

/* ------------------------------------------------------------------ */
/* AI plugin registry                                                  */
/* ------------------------------------------------------------------ */

export class AiPluginRegistry {
  private readonly plugins = new Map<string, AIPlugin>();

  register(plugin: AIPlugin): void {
    const validation = validateAiPlugin(plugin);
    if (!validation.ok) {
      throw new Error(`Invalid AI plugin: ${validation.errors.join('; ')}`);
    }
    const id = plugin.id;
    if (this.plugins.has(id)) {
      throw new Error(`AI plugin "${id}" is already registered.`);
    }
    this.plugins.set(id, plugin);
  }

  unregister(id: string): void {
    this.plugins.delete(id);
  }

  has(id: string): boolean {
    return this.plugins.has(id);
  }

  list(): AIPlugin[] {
    return [...this.plugins.values()];
  }

  get(id: string): AIPlugin | undefined {
    return this.plugins.get(id);
  }

  findByUiPoint(point: AiPluginUiPoint): AIPlugin[] {
    const out: AIPlugin[] = [];
    for (const plugin of this.plugins.values()) {
      if (plugin.uiHook && plugin.uiHook.point === point) out.push(plugin);
    }
    return out;
  }

  clear(): void {
    this.plugins.clear();
  }
}

export function createAiPluginRegistry(): AiPluginRegistry {
  return new AiPluginRegistry();
}

/* ------------------------------------------------------------------ */
/* Bridge to the itsnotes plugin registry (plugins.ts)                 */
/* ------------------------------------------------------------------ */

interface ResolvedContribution {
  kind: 'command' | 'slash' | 'blockType';
  id: string;
  title: string;
  hint?: string;
}

function resolveContribution(plugin: AIPlugin, hook: AiPluginUiHook): ResolvedContribution {
  const customId =
    typeof hook.id === 'string' && hook.id.trim() ? hook.id.trim() : undefined;
  switch (hook.point) {
    case 'block-menu':
    case 'selection-toolbar':
      return {
        kind: 'slash',
        id: customId ?? `${plugin.id}.slash`,
        title: hook.label,
        hint: plugin.description,
      };
    case 'dock-panel':
      return {
        kind: 'blockType',
        id: customId ?? `${plugin.id}-panel`,
        title: hook.label,
        hint: plugin.description,
      };
    case 'command-palette':
    case 'ai-action':
    default:
      return {
        kind: 'command',
        id: customId ?? `${plugin.id}.run`,
        title: hook.label,
        hint: plugin.description,
      };
  }
}

/**
 * Wraps an AI plugin as an AppPlugin for plugins.ts: the manifest mirrors the
 * AI plugin fields, and setup registers a command, slash item or block type
 * according to uiHook.point (nothing is registered when uiHook is absent).
 */
export function toAppPlugin(aiPlugin: AIPlugin): AppPlugin {
  const manifest = {
    id: aiPlugin.id,
    name: aiPlugin.name,
    version: aiPlugin.version,
    ...(aiPlugin.description ? { description: aiPlugin.description } : {}),
  };
  return definePlugin(manifest, (api) => {
    const hook = aiPlugin.uiHook;
    if (!hook) return;
    const contribution = resolveContribution(aiPlugin, hook);
    if (contribution.kind === 'command') {
      api.registerCommand({
        id: contribution.id,
        title: contribution.title,
        hint: contribution.hint,
        run: () => {},
      });
    } else if (contribution.kind === 'slash') {
      api.registerSlashItem({
        id: contribution.id,
        title: contribution.title,
        hint: contribution.hint,
      });
    } else {
      api.registerBlockType({
        type: contribution.id,
        title: contribution.title,
      });
    }
  });
}

/** Validates and registers AI plugins as AppPlugins in a itsnotes PluginRegistry. */
export function installAiPlugins(
  registry: PluginRegistry,
  plugins: readonly AIPlugin[],
): AppPlugin[] {
  const installed: AppPlugin[] = [];
  for (const plugin of plugins) {
    const validation = validateAiPlugin(plugin);
    if (!validation.ok) {
      throw new Error(`Invalid AI plugin: ${validation.errors.join('; ')}`);
    }
    const appPlugin = toAppPlugin(plugin);
    registry.register(appPlugin);
    installed.push(appPlugin);
  }
  return installed;
}

export interface AiPluginUiHookEntry {
  pluginId: string;
  pluginName: string;
  id: string;
  point: AiPluginUiPoint;
  label: string;
}

/** Collects UI hook descriptors of AI plugins that declare a valid uiHook. */
export function collectAiPluginUiHooks(
  plugins: readonly AIPlugin[],
): AiPluginUiHookEntry[] {
  const out: AiPluginUiHookEntry[] = [];
  if (!Array.isArray(plugins)) return out;
  for (const plugin of plugins) {
    if (!plugin || typeof plugin !== 'object' || !plugin.uiHook) continue;
    const hook = plugin.uiHook;
    if (
      typeof hook.point !== 'string' ||
      !(AI_PLUGIN_UI_POINTS as readonly string[]).includes(hook.point)
    ) {
      continue;
    }
    const contribution = resolveContribution(plugin, hook);
    out.push({
      pluginId: plugin.id,
      pluginName: plugin.name,
      id: contribution.id,
      point: hook.point,
      label: hook.label,
    });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Execution                                                           */
/* ------------------------------------------------------------------ */

export interface AiPluginRunContext {
  variables?: Record<string, unknown>;
}

export type AiPluginChatResponse =
  | { ok: boolean; text?: string; error?: string }
  | string;

export type AiPluginChatFn = (
  messages: ChatMessage[],
) => Promise<AiPluginChatResponse> | AiPluginChatResponse;

export interface AiPluginRunDeps {
  chat?: AiPluginChatFn;
}

export type AiPluginRunResult =
  | { ok: true; text: string }
  | { ok: false; error: string };

/**
 * Validates the plugin, renders its prompt into chat messages, calls the
 * supplied chat function and normalizes the outcome. Never throws.
 */
export async function runAiPlugin(
  plugin: AIPlugin,
  ctx: AiPluginRunContext = {},
  deps: AiPluginRunDeps = {},
): Promise<AiPluginRunResult> {
  if (!deps || typeof deps.chat !== 'function') {
    return { ok: false, error: 'Chat function is required.' };
  }
  const validation = validateAiPlugin(plugin);
  if (!validation.ok) {
    return { ok: false, error: `Invalid AI plugin: ${validation.errors.join('; ')}` };
  }

  let messages: ChatMessage[];
  try {
    const vars = ctx && isRecord(ctx.variables) ? ctx.variables : {};
    messages = buildAiPluginMessages(plugin, vars);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }

  let response: AiPluginChatResponse;
  try {
    response = await deps.chat(messages);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }

  if (typeof response === 'string') {
    return { ok: true, text: response };
  }
  if (!response || typeof response !== 'object') {
    return { ok: false, error: 'Chat returned an invalid result.' };
  }
  if (response.ok === true) {
    return { ok: true, text: typeof response.text === 'string' ? response.text : '' };
  }
  const error =
    typeof response.error === 'string' && response.error.trim()
      ? response.error
      : 'Chat request failed.';
  return { ok: false, error };
}

export type AiPluginToolRunner = (
  tool: AiPluginTool,
  args: Record<string, unknown>,
) => unknown | Promise<unknown>;

export type AiPluginToolResult =
  | { ok: true; result: unknown }
  | { ok: false; error: string };

/**
 * Looks up a plugin tool, checks that the plugin granted the tool permission
 * (when the tool declares one), verifies required arguments and invokes the
 * runner. Never throws.
 */
export async function runAiPluginTool(
  plugin: AIPlugin,
  toolName: string,
  args: Record<string, unknown> | undefined,
  runner: AiPluginToolRunner,
): Promise<AiPluginToolResult> {
  if (!isRecord(plugin) || !Array.isArray(plugin.tools)) {
    return { ok: false, error: 'Invalid AI plugin.' };
  }
  const name = typeof toolName === 'string' ? toolName.trim() : '';
  if (!name) {
    return { ok: false, error: 'Tool name is required.' };
  }
  const tool = plugin.tools.find((t) => t && typeof t === 'object' && t.name === name);
  if (!tool) {
    return { ok: false, error: `Unknown tool "${name}".` };
  }

  if (tool.permission) {
    const granted =
      Array.isArray(plugin.permissions) && plugin.permissions.includes(tool.permission);
    if (!granted) {
      return {
        ok: false,
        error: `Permission "${tool.permission}" is required for tool "${name}".`,
      };
    }
  }

  if (typeof runner !== 'function') {
    return { ok: false, error: 'Tool runner is required.' };
  }

  if (args !== undefined && !isRecord(args)) {
    return { ok: false, error: 'Tool arguments must be an object.' };
  }
  const argsObj: Record<string, unknown> = args ?? {};

  const required =
    isRecord(tool.inputSchema) && Array.isArray(tool.inputSchema.required)
      ? tool.inputSchema.required
      : [];
  for (const key of required) {
    if (
      typeof key === 'string' &&
      (!Object.prototype.hasOwnProperty.call(argsObj, key) || argsObj[key] === undefined)
    ) {
      return {
        ok: false,
        error: `Tool "${name}" is missing required argument "${key}".`,
      };
    }
  }

  try {
    const result = await runner(tool, argsObj);
    return { ok: true, result };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
