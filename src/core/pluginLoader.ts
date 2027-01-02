import { tr } from './i18n';
/**
 * Загрузчик плагинов 2.0 для itsnotes (v0.10): собирает плагины из набора
 * файлов vault (manifest.json + main.js), проверяет манифест и права,
 * запускает изолированный host через `loadPluginFromFiles` из pluginHost,
 * отдаёт объединённые вклады (slash-пункты, темы, команды, типы блоков),
 * находит дубли id и управляет включением/выключением плагинов.
 *
 * Модуль чистый: не обращается к DOM, Node, localStorage и файловой системе.
 * Файлы (Record<string, string>) или читалка передаются зависимостью.
 */

import {
  collectBlockTypes,
  collectCommands,
  collectSlashItems,
  collectThemes,
  findDuplicateIds,
  loadPluginFromFiles,
  parseManifest,
  type Plugin2Manifest,
  type PluginHost,
  type PluginPermission,
  type SourcedBlockType,
  type SourcedCommand,
  type SourcedSlashItem,
  type SourcedTheme,
} from './pluginHost';

export type { Plugin2Manifest, PluginPermission } from './pluginHost';
export type {
  SourcedBlockType,
  SourcedCommand,
  SourcedSlashItem,
  SourcedTheme,
} from './pluginHost';

/** Состояние включения плагинов: id плагина → включён (true) / выключен (false). */
export type PluginLoaderState = Record<string, boolean>;

/** Читалка файлов vault (совместима с ItsnotesDesktopApi / FolderStore). */
export interface PluginVaultReader {
  listDir(dirPath: string): Promise<{ name: string; isDir: boolean }[]>;
  readFile(filePath: string): Promise<string | null>;
}

/** Итоговый статус плагина в списке загрузчика. */
export type Plugin2Status = 'loaded' | 'disabled' | 'error';

/** Число вкладов активного плагина по видам. */
export interface PluginContributionCounts {
  commands: number;
  slashItems: number;
  themes: number;
  blockTypes: number;
}

/** Сведения о плагине 2.0 для списка/UI. */
export interface Plugin2Info {
  /** Идентификатор из манифеста; для битого манифеста — имя папки. */
  id: string;
  /** Манифест плагина, если он прошёл проверку. */
  manifest?: Plugin2Manifest;
  /** Папка плагина относительно корня набора файлов ('' — корень). */
  dir: string;
  /** Включён ли плагин (и его вклады видны в приложении). */
  enabled: boolean;
  /** true, если main выполнен и host активен. */
  loaded: boolean;
  /** Можно ли включать плагин (манифест корректен и id не дублируется). */
  loadable: boolean;
  status: Plugin2Status;
  /** Ошибка разбора манифеста или загрузки/выполнения main. */
  error?: string;
  /** Запрошенные права (из манифеста). */
  permissions: PluginPermission[];
  /** Число вкладов активного плагина. */
  contributions: PluginContributionCounts;
}

/** Отчёт о конфликтах идентификаторов между плагинами и их вкладами. */
export interface PluginDuplicateReport {
  /** Повторяющиеся id плагинов (одинаковый id в разных папках). */
  plugins: string[];
  slashItems: string[];
  commands: string[];
  themes: string[];
  blockTypes: string[];
}

/** Русские подписи прав плагина для интерфейса. */
export const PLUGIN_PERMISSION_LABELS: Record<PluginPermission, string> = {
  'vault.read': tr("Чтение заметок"),
  'vault.write': tr("Запись заметок"),
  commands: tr("Команды в палитре"),
  slash: tr("Пункты /-меню"),
  themes: tr("Темы оформления"),
  blockTypes: tr("Типы блоков"),
  ui: tr("Интерфейс"),
};

export interface PluginLoaderOptions {
  /** Начальное состояние включения: id → false выключает плагин при загрузке. */
  state?: PluginLoaderState;
}

interface PluginEntry {
  id: string;
  dir: string;
  manifest?: Plugin2Manifest;
  /** Файлы плагина относительно его папки (manifest.json, main.js, …). */
  files: Record<string, string>;
  host?: PluginHost;
  exports: Record<string, unknown>;
  enabled: boolean;
  error?: string;
  /** Папка первого плагина с тем же id, если этот — дубликат. */
  duplicateOf?: string;
}

/** Нормализует путь относительно корня vault: прямые слэши, без './' и ведущего '/'. */
export function normalizePluginPath(path: string): string {
  return String(path ?? '')
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .replace(/\/{2,}/g, '/')
    .replace(/\/+$/, '');
}

function normalizeFiles(files: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  if (!files || typeof files !== 'object') return out;
  for (const [key, value] of Object.entries(files)) {
    if (typeof value !== 'string') continue;
    const norm = normalizePluginPath(key);
    if (!norm) continue;
    out[norm] = value;
  }
  return out;
}

/** Находит папки плагинов (папки, в которых есть manifest.json) в наборе файлов. */
export function discoverPluginDirs(files: Record<string, string>): string[] {
  const dirs = new Set<string>();
  for (const key of Object.keys(files ?? {})) {
    const norm = normalizePluginPath(key);
    if (!norm) continue;
    if (norm === 'manifest.json') dirs.add('');
    else if (norm.endsWith('/manifest.json')) {
      dirs.add(norm.slice(0, -'/manifest.json'.length));
    }
  }
  return [...dirs].sort((a, b) => a.localeCompare(b));
}

function filesUnder(files: Record<string, string>, dir: string): Record<string, string> {
  if (!dir) return { ...files };
  const prefix = `${dir}/`;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(files)) {
    if (key.startsWith(prefix)) out[key.slice(prefix.length)] = value;
  }
  return out;
}

function manifestKeyOf(dir: string): string {
  return dir ? `${dir}/manifest.json` : 'manifest.json';
}

function dirBaseName(dir: string): string {
  if (!dir) return 'plugin';
  const parts = dir.split('/');
  return parts[parts.length - 1] || dir;
}

function emptyCounts(): PluginContributionCounts {
  return { commands: 0, slashItems: 0, themes: 0, blockTypes: 0 };
}

/** Счётчики вкладов активного host; у отозванного/отсутствующего — нули. */
function countContributions(host?: PluginHost): PluginContributionCounts {
  if (!host || host.revoked) return emptyCounts();
  try {
    return {
      commands: host.api.commands.length,
      slashItems: host.api.slashItems.length,
      themes: host.api.themes.length,
      blockTypes: host.api.blockTypes.length,
    };
  } catch {
    return emptyCounts();
  }
}

/**
 * Читает все файлы под папкой `root` через переданную читалку и возвращает
 * карту «путь относительно root → содержимое». Ошибки чтения отдельных
 * файлов/папок игнорируются: отсутствие папки плагинов не считается сбоем.
 */
export async function readPluginFiles(
  reader: PluginVaultReader,
  root = 'plugins',
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (!reader) return out;
  const base = normalizePluginPath(root);
  const join = (dir: string, name: string): string => (dir ? `${dir}/${name}` : name);
  const walk = async (absDir: string, relDir: string, depth: number): Promise<void> => {
    if (depth > 8) return;
    let entries: { name: string; isDir: boolean }[];
    try {
      entries = await reader.listDir(absDir);
    } catch {
      return;
    }
    if (!Array.isArray(entries)) return;
    for (const entry of entries) {
      if (!entry || typeof entry.name !== 'string' || !entry.name) continue;
      const name = entry.name;
      if (name === '.' || name === '..') continue;
      const absChild = join(absDir, name);
      const relChild = relDir ? `${relDir}/${name}` : name;
      if (entry.isDir) {
        await walk(absChild, relChild, depth + 1);
      } else {
        try {
          const content = await reader.readFile(absChild);
          if (typeof content === 'string') out[relChild] = content;
        } catch {
          /* нечитаемый файл пропускаем */
        }
      }
    }
  };
  await walk(base, '', 0);
  return out;
}

/**
 * Загрузчик плагинов 2.0: хранит плагины из последнего набора файлов,
 * их host'ы, состояние включения и ошибки загрузки. Ни один метод не
 * выбрасывает наружу исключения загрузки: ошибки остаются в записях плагинов.
 */
export class PluginLoader {
  /** Состояние включения плагинов (можно сохранять в localStorage). */
  readonly state: PluginLoaderState;
  private entries: PluginEntry[] = [];
  private files: Record<string, string> = {};

  constructor(options?: PluginLoaderOptions) {
    this.state = { ...(options?.state ?? {}) };
  }

  /**
   * Загружает плагины из набора файлов vault (заменяет предыдущий набор).
   * Каждая папка с manifest.json считается плагином. Манифест проверяется до
   * запуска main; плагины, выключенные в state, не исполняются. Ошибки одного
   * плагина не мешают загрузке остальных.
   */
  loadFiles(files: Record<string, string>): Plugin2Info[] {
    this.disposeAll();
    this.entries = [];
    const norm = normalizeFiles(files);
    this.files = norm;
    const dirs = discoverPluginDirs(norm);
    const seenIds = new Set<string>();

    for (const dir of dirs) {
      const scoped = filesUnder(norm, dir);
      const text = scoped['manifest.json'] ?? '';
      let parsed;
      try {
        parsed = parseManifest(text);
      } catch (e) {
        parsed = {
          errors: [tr("Ошибка разбора манифеста: {0}", e instanceof Error ? e.message : String(e))],
        };
      }

      if (!parsed.manifest) {
        this.entries.push({
          id: dirBaseName(dir),
          dir,
          files: scoped,
          exports: {},
          enabled: false,
          error: tr("Некорректный манифест плагина: {0}", parsed.errors.join(' ')),
        });
        continue;
      }

      const manifest = parsed.manifest;
      if (seenIds.has(manifest.id)) {
        const firstDir =
          this.entries.find((e) => e.id === manifest.id && e.manifest && !e.duplicateOf)?.dir ?? '';
        this.entries.push({
          id: manifest.id,
          dir,
          manifest,
          files: scoped,
          exports: {},
          enabled: false,
          duplicateOf: firstDir,
          error: tr("Дубликат идентификатора плагина «{0}»: плагин уже найден в папке «{1}».", manifest.id, firstDir || '.'),
        });
        continue;
      }

      seenIds.add(manifest.id);
      const entry: PluginEntry = {
        id: manifest.id,
        dir,
        manifest,
        files: scoped,
        exports: {},
        enabled: false,
      };
      this.entries.push(entry);
      const wantEnabled = this.state[manifest.id] !== false;
      if (wantEnabled) {
        const ok = this.runEntry(entry);
        this.state[manifest.id] = ok;
      }
    }

    return this.list();
  }

  /**
   * Загружает плагины из vault через читалку: читает файлы под `root`
   * (по умолчанию «plugins») и передаёт их в loadFiles.
   */
  async loadFromReader(reader: PluginVaultReader, root = 'plugins'): Promise<Plugin2Info[]> {
    const files = await readPluginFiles(reader, root);
    return this.loadFiles(files);
  }

  /** Повторяет загрузку из последнего набора файлов (перезапускает host'ы). */
  reload(): Plugin2Info[] {
    return this.loadFiles(this.files);
  }

  /** Список плагинов в порядке папок. */
  list(): Plugin2Info[] {
    return this.entries.map((e) => this.toInfo(e));
  }

  /** Сведения о плагине по id (первая запись с этим id) или undefined. */
  get(id: string): Plugin2Info | undefined {
    const entry = this.findEntry(id);
    return entry ? this.toInfo(entry) : undefined;
  }

  /** Включён ли плагин (по первой записи с этим id). */
  isEnabled(id: string): boolean {
    const entry = this.findEntry(id);
    return !!entry && entry.enabled && !!entry.host && !entry.host.revoked;
  }

  /**
   * Включает или выключает плагин по id.
   * Выключение отзывает host (dispose) и скрывает вклады; включение заново
   * исполняет main из сохранённых файлов. Возвращает false для неизвестного
   * id, плагина с битым манифестом и при ошибке загрузки.
   */
  setEnabled(id: string, enabled: boolean): boolean {
    const entry = this.findEntry(id);
    if (!entry) return false;
    if (!enabled) {
      this.disposeEntry(entry);
      entry.error = undefined;
      this.state[id] = false;
      return true;
    }
    if (!entry.manifest || entry.duplicateOf !== undefined) return false;
    entry.error = undefined;
    const ok = this.runEntry(entry);
    this.state[id] = ok;
    return ok;
  }

  /**
   * Удаляет плагин из списка загрузчика (файлы в vault не трогает).
   * Если указан dir — удаляется запись этой папки (важно при дублях id).
   */
  remove(id: string, dir?: string): boolean {
    const index = this.entries.findIndex(
      (e) => e.id === id && (dir === undefined || e.dir === dir),
    );
    if (index < 0) return false;
    const [entry] = this.entries.splice(index, 1);
    this.disposeEntry(entry);
    if (!this.entries.some((e) => e.id === id)) delete this.state[id];
    return true;
  }

  /** Отзывает все host'ы и очищает список плагинов (state сохраняется). */
  clear(): void {
    this.disposeAll();
    this.entries = [];
    this.files = {};
  }

  /** Отзывает все host'ы и сбрасывает загрузчик (синоним clear()). */
  dispose(): void {
    this.clear();
  }

  /** Пункты слэш-меню активных плагинов (с правом 'slash'). */
  slashItems(): SourcedSlashItem[] {
    return collectSlashItems(this.activeHosts());
  }

  /** Темы активных плагинов (с правом 'themes'). */
  themes(): SourcedTheme[] {
    return collectThemes(this.activeHosts());
  }

  /** Команды активных плагинов (с правом 'commands'). */
  commands(): SourcedCommand[] {
    return collectCommands(this.activeHosts());
  }

  /** Типы блоков активных плагинов (с правом 'blockTypes'). */
  blockTypes(): SourcedBlockType[] {
    return collectBlockTypes(this.activeHosts());
  }

  /** Конфликты идентификаторов: плагины и их вклады (через findDuplicateIds). */
  duplicates(): PluginDuplicateReport {
    const manifestIds = this.entries.filter((e) => !!e.manifest).map((e) => ({ id: e.id }));
    return {
      plugins: findDuplicateIds(manifestIds),
      slashItems: findDuplicateIds(this.slashItems()),
      commands: findDuplicateIds(this.commands()),
      themes: findDuplicateIds(this.themes()),
      blockTypes: findDuplicateIds(this.blockTypes().map((b) => ({ id: b.type }))),
    };
  }

  private findEntry(id: string): PluginEntry | undefined {
    return (
      this.entries.find((e) => e.id === id && !!e.manifest && e.duplicateOf === undefined) ??
      this.entries.find((e) => e.id === id)
    );
  }

  private activeHosts(): PluginHost[] {
    const out: PluginHost[] = [];
    for (const entry of this.entries) {
      if (entry.enabled && entry.host && !entry.host.revoked) out.push(entry.host);
    }
    return out;
  }

  private runEntry(entry: PluginEntry): boolean {
    if (!entry.manifest) return false;
    this.disposeEntry(entry);
    if (!Object.keys(entry.files).length) {
      entry.enabled = false;
      entry.error = tr("Файлы плагина «{0}» недоступны.", entry.manifest.id);
      return false;
    }
    let res;
    try {
      res = loadPluginFromFiles(entry.files);
    } catch (e) {
      entry.enabled = false;
      entry.error = tr("Ошибка загрузки плагина «{0}»: {1}", entry.manifest.id, e instanceof Error ? e.message : String(e));
      return false;
    }
    if ('error' in res) {
      entry.enabled = false;
      entry.error = res.error;
      return false;
    }
    entry.host = res.host;
    entry.exports = res.exports;
    entry.enabled = true;
    entry.error = undefined;
    return true;
  }

  private disposeEntry(entry: PluginEntry): void {
    if (entry.host) {
      try {
        entry.host.dispose();
      } catch {
        /* dispose не должен ронять загрузчик */
      }
      entry.host = undefined;
    }
    entry.exports = {};
    entry.enabled = false;
  }

  private disposeAll(): void {
    for (const entry of this.entries) this.disposeEntry(entry);
  }

  private toInfo(entry: PluginEntry): Plugin2Info {
    const manifest = entry.manifest;
    const loaded = !!entry.host && !entry.host.revoked && entry.enabled;
    const duplicate = entry.duplicateOf !== undefined;
    const status: Plugin2Status = entry.error
      ? 'error'
      : loaded
        ? 'loaded'
        : 'disabled';
    const info: Plugin2Info = {
      id: entry.id,
      dir: entry.dir,
      enabled: loaded,
      loaded,
      loadable: !!manifest && !duplicate,
      status,
      permissions: manifest ? [...manifest.permissions] : [],
      contributions: countContributions(entry.host),
    };
    if (manifest) info.manifest = manifest;
    if (entry.error) info.error = entry.error;
    return info;
  }
}

/** Создаёт загрузчик плагинов 2.0 с необязательным начальным состоянием включения. */
export function createPluginLoader(options?: PluginLoaderOptions): PluginLoader {
  return new PluginLoader(options);
}
