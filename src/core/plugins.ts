import { tr } from './i18n';
/**
 * Открытый API плагинов itsnotes.
 *
 * Модуль не зависит от DOM и других модулей приложения: плагин описывает
 * манифест и функцию setup, которая через PluginApi добавляет команды для
 * палитры команд, пункты слэш-меню, темы и типы блоков. Реестр хранит вклады
 * каждого плагина отдельно и отдаёт объединённые списки только включённых
 * плагинов в порядке регистрации.
 */

const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]*$/;

/** Манифест плагина: краткие сведения, по которым плагин опознаётся в реестре. */
export interface PluginManifest {
  /** Уникальный идентификатор: строчные латинские буквы, цифры, «-», «_» и «.», первый символ — буква или цифра. */
  id: string;
  /** Человекочитаемое название плагина. */
  name: string;
  /** Версия плагина, например «1.0.0». */
  version: string;
  /** Необязательное описание возможностей плагина. */
  description?: string;
  /** Необязательный автор плагина. */
  author?: string;
}

/** Команда плагина для палитры команд. */
export interface PluginCommand {
  /** Идентификатор команды; должен быть уникален среди команд включённых плагинов. */
  id: string;
  /** Название команды в палитре. */
  title: string;
  /** Короткая подсказка под названием. */
  hint?: string;
  /** Действие команды; должно быть безопасным и не зависеть от DOM. */
  run: () => void;
}

/** Пункт слэш-меню, который плагин добавляет в редактор. */
export interface PluginSlashItem {
  /** Идентификатор пункта; должен быть уникален среди пунктов включённых плагинов. */
  id: string;
  /** Название пункта в меню. */
  title: string;
  /** Короткая подсказка к пункту. */
  hint?: string;
  /** Тип блока, который вставляет пункт (собственный тип плагина или встроенный). */
  blockType?: string;
  /** Короткий значок пункта (символ или эмодзи). */
  icon?: string;
}

/** Тема оформления, которую плагин добавляет в приложение. */
export interface PluginTheme {
  /** Идентификатор темы; должен быть уникален среди тем включённых плагинов. */
  id: string;
  /** Название темы для списка тем. */
  name: string;
  /** CSS-переменные темы, например «--ws-accent»: «#2f5b74». */
  vars: Record<string, string>;
  /** Признак тёмной темы. */
  dark?: boolean;
}

/** Собственный тип блока, который регистрирует плагин. */
export interface PluginBlockType {
  /** Строковый тип блока; должен быть уникален среди типов блоков включённых плагинов. */
  type: string;
  /** Название типа блока. */
  title: string;
  /** Короткий значок типа блока. */
  icon?: string;
}

/**
 * Интерфейс, который реестр передаёт в setup плагина.
 * Методы действуют, только пока плагин включён: вызовы после отключения
 * (и через старый api после повторного включения) игнорируются.
 */
export interface PluginApi {
  /** Добавляет команду в палитру команд. */
  registerCommand(cmd: PluginCommand): void;
  /** Добавляет пункт в слэш-меню редактора. */
  registerSlashItem(item: PluginSlashItem): void;
  /** Добавляет тему оформления. */
  registerTheme(theme: PluginTheme): void;
  /** Добавляет собственный тип блока. */
  registerBlockType(block: PluginBlockType): void;
  /** Идентификатор плагина, которому выдан этот api. */
  readonly pluginId: string;
}

/** Плагин приложения: манифест и функция настройки, получающая PluginApi. */
export interface AppPlugin {
  /** Манифест с валидным id, названием и версией. */
  manifest: PluginManifest;
  /** Регистрирует вклады плагина; вызывается реестром при включении плагина. */
  setup(api: PluginApi): void;
}

/** Сведения о плагине в реестре: манифест и текущее состояние включения. */
export interface PluginInfo {
  /** Манифест плагина. */
  manifest: PluginManifest;
  /** true, если плагин включён и его вклады видны в объединённых списках. */
  enabled: boolean;
}

/**
 * Проверяет манифест плагина и выбрасывает ошибку с понятным русским текстом,
 * если id, название или версия заданы неверно.
 */
function validateManifest(manifest: PluginManifest): void {
  if (!manifest || typeof manifest !== 'object') {
    throw new Error(tr("Манифест плагина обязателен."));
  }
  const id = typeof manifest.id === 'string' ? manifest.id : '';
  if (id.trim().length === 0) {
    throw new Error(tr("Идентификатор плагина (id) не может быть пустым."));
  }
  if (!PLUGIN_ID_RE.test(id)) {
    throw new Error(
      tr("Некорректный id плагина «{0}»: допустимы строчные латинские буквы, цифры, дефис, подчёркивание и точка; первый символ — буква или цифра.", id),
    );
  }
  if (typeof manifest.name !== 'string' || manifest.name.trim().length === 0) {
    throw new Error(tr("У плагина «{0}» не заполнено название (name).", id));
  }
  if (typeof manifest.version !== 'string' || manifest.version.trim().length === 0) {
    throw new Error(tr("У плагина «{0}» не заполнена версия (version).", id));
  }
}

/**
 * Создаёт описание плагина и сразу проверяет его манифест.
 * Бросает Error, если id не соответствует шаблону [a-z0-9][a-z0-9._-]*,
 * а также если название или версия пустые.
 */
export function definePlugin(
  manifest: PluginManifest,
  setup: (api: PluginApi) => void,
): AppPlugin {
  validateManifest(manifest);
  return { manifest, setup };
}

/** Внутреннее состояние плагина в реестре: его вклады хранятся отдельно от других плагинов. */
interface PluginEntry {
  plugin: AppPlugin;
  enabled: boolean;
  /** Текущая сессия сбора вкладов; после отключения обнуляется, старый api перестаёт действовать. */
  session: object | null;
  commands: PluginCommand[];
  slashItems: PluginSlashItem[];
  themes: PluginTheme[];
  blockTypes: PluginBlockType[];
}

/**
 * Запускает setup плагина и собирает его вклады в свежие списки.
 * Вызывать только при entry.enabled === true: api добавляет элементы,
 * лишь пока плагин включён и сессия сбора ещё актуальна.
 */
function collectContributions(entry: PluginEntry): void {
  const session = {};
  entry.session = session;
  entry.commands = [];
  entry.slashItems = [];
  entry.themes = [];
  entry.blockTypes = [];
  const pluginId = entry.plugin.manifest.id;
  const isActive = (): boolean => entry.enabled && entry.session === session;
  const api: PluginApi = {
    get pluginId(): string {
      return pluginId;
    },
    registerCommand(cmd: PluginCommand): void {
      if (isActive()) entry.commands.push(cmd);
    },
    registerSlashItem(item: PluginSlashItem): void {
      if (isActive()) entry.slashItems.push(item);
    },
    registerTheme(theme: PluginTheme): void {
      if (isActive()) entry.themes.push(theme);
    },
    registerBlockType(block: PluginBlockType): void {
      if (isActive()) entry.blockTypes.push(block);
    },
  };
  entry.plugin.setup(api);
}

/**
 * Реестр плагинов: хранит описания и вклады каждого плагина по отдельности
 * и отдаёт объединённые представления только включённых плагинов.
 *
 * Правила:
 * - повторная регистрация id выбрасывает ошибку;
 * - плагин включается по умолчанию, кроме id из initialEnabled со значением false;
 * - setup вызывается при регистрации (если плагин включён) и при каждом включении
 *   через setEnabled — вклады собираются заново;
 * - отключение (setEnabled(id, false)) скрывает вклады плагина, не удаляя описание;
 * - при совпадении id двух вкладов (команды, пункта, темы или типа блока)
 *   у включённых плагинов остаётся вклад плагина, зарегистрированного раньше;
 *   совпадающий вклад более позднего плагина игнорируется без исключения.
 */
export class PluginRegistry {
  private readonly entries = new Map<string, PluginEntry>();
  private readonly initialEnabled: Record<string, boolean>;

  /**
   * @param initialEnabled карта «id плагина → включать ли при регистрации»;
   *   плагин с false в этой карте регистрируется выключенным.
   */
  constructor(initialEnabled?: Record<string, boolean>) {
    this.initialEnabled = initialEnabled ? { ...initialEnabled } : {};
  }

  /**
   * Регистрирует плагин. Проверяет манифест и уникальность id (иначе бросает Error).
   * Если плагин включён (initialEnabled[id] !== false), сразу вызывает setup и собирает вклады.
   */
  register(plugin: AppPlugin): void {
    validateManifest(plugin.manifest);
    const id = plugin.manifest.id;
    if (this.entries.has(id)) {
      throw new Error(tr("Плагин «{0}» уже зарегистрирован.", id));
    }
    const entry: PluginEntry = {
      plugin,
      enabled: false,
      session: null,
      commands: [],
      slashItems: [],
      themes: [],
      blockTypes: [],
    };
    this.entries.set(id, entry);
    if (this.initialEnabled[id] !== false) {
      entry.enabled = true;
      try {
        collectContributions(entry);
      } catch (err) {
        entry.enabled = false;
        entry.session = null;
        this.entries.delete(id);
        throw err;
      }
    }
  }

  /** Удаляет плагин и все его вклады; для неизвестного id ничего не делает. */
  unregister(id: string): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    entry.enabled = false;
    entry.session = null;
    this.entries.delete(id);
  }

  /**
   * Включает или отключает плагин.
   * Возвращает false для неизвестного плагина. При включении setup вызывается заново
   * и вклады собираются с нуля; при отключении вклады перестают отдаваться,
   * но описание плагина остаётся в реестре. Для уже включённого/выключенного плагина
   * повторный вызов ничего не меняет.
   */
  setEnabled(id: string, enabled: boolean): boolean {
    const entry = this.entries.get(id);
    if (!entry) return false;
    if (entry.enabled === enabled) return true;
    if (!enabled) {
      entry.enabled = false;
      entry.session = null;
      return true;
    }
    entry.enabled = true;
    try {
      collectContributions(entry);
    } catch (err) {
      entry.enabled = false;
      entry.session = null;
      throw err;
    }
    return true;
  }

  /** Сообщает, включён ли плагин; для неизвестного id возвращает false. */
  isEnabled(id: string): boolean {
    return this.entries.get(id)?.enabled === true;
  }

  /** Возвращает сведения о всех зарегистрированных плагинах в порядке регистрации. */
  list(): PluginInfo[] {
    return [...this.entries.values()].map((e) => ({
      manifest: e.plugin.manifest,
      enabled: e.enabled,
    }));
  }

  /** Возвращает описание плагина по id или undefined, если он не зарегистрирован. */
  get(id: string): AppPlugin | undefined {
    return this.entries.get(id)?.plugin;
  }

  /** Команды включённых плагинов в порядке регистрации; совпадающие id пропускаются. */
  commands(): PluginCommand[] {
    return this.merged(
      (e) => e.commands,
      (c) => c.id,
    );
  }

  /** Пункты слэш-меню включённых плагинов в порядке регистрации; совпадающие id пропускаются. */
  slashItems(): PluginSlashItem[] {
    return this.merged(
      (e) => e.slashItems,
      (i) => i.id,
    );
  }

  /** Темы включённых плагинов в порядке регистрации; совпадающие id пропускаются. */
  themes(): PluginTheme[] {
    return this.merged(
      (e) => e.themes,
      (t) => t.id,
    );
  }

  /** Собственные типы блоков включённых плагинов в порядке регистрации; совпадающие type пропускаются. */
  blockTypes(): PluginBlockType[] {
    return this.merged(
      (e) => e.blockTypes,
      (b) => b.type,
    );
  }

  /** Ищет тему по id среди тем включённых плагинов. */
  getTheme(id: string): PluginTheme | undefined {
    return this.themes().find((t) => t.id === id);
  }

  /** Очищает реестр: удаляет все плагины и их вклады. */
  clear(): void {
    for (const entry of this.entries.values()) {
      entry.enabled = false;
      entry.session = null;
    }
    this.entries.clear();
  }

  /** Собирает вклады включённых плагинов в порядке регистрации, отбрасывая повторы по ключу. */
  private merged<T>(pick: (entry: PluginEntry) => T[], key: (item: T) => string): T[] {
    const out: T[] = [];
    const seen = new Set<string>();
    for (const entry of this.entries.values()) {
      if (!entry.enabled) continue;
      for (const item of pick(entry)) {
        const k = key(item);
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(item);
      }
    }
    return out;
  }
}

/** Создаёт новый реестр плагинов с необязательной картой начального включения. */
export function createPluginRegistry(
  initialEnabled?: Record<string, boolean>,
): PluginRegistry {
  return new PluginRegistry(initialEnabled);
}

/**
 * Встроенные плагины-примеры. Они чисто декларативные: не обращаются к DOM
 * и не имеют побочных эффектов, поэтому безопасны для тестов и демонстрации API.
 */
export const builtinPlugins: AppPlugin[] = [
  definePlugin(
    {
      id: 'word-count',
      name: tr("Счётчик слов"),
      version: '1.0.0',
      description: tr("Добавляет команду «Посчитать слова» и пункт слэш-меню для подсчёта слов в заметке."),
      author: 'itsnotes',
    },
    (api) => {
      api.registerCommand({
        id: 'word-count.count',
        title: tr("Посчитать слова"),
        hint: tr("Подсчитывает количество слов в текущей заметке"),
        run: () => {},
      });
      api.registerSlashItem({
        id: 'word-count.slash',
        title: tr("Счётчик слов"),
        hint: tr("Вставить заметку со счётчиком слов"),
        icon: '#',
      });
    },
  ),
  definePlugin(
    {
      id: 'focus-timer',
      name: tr("Таймер фокуса"),
      version: '1.0.0',
      description: tr("Добавляет спокойную тему «Океан» и блок для заметок о фокусе."),
      author: 'itsnotes',
    },
    (api) => {
      api.registerTheme({
        id: 'ocean',
        name: tr("Океан"),
        vars: { '--ws-accent': '#2f5b74', '--ws-accent-soft': '#e1ecf1' },
        dark: false,
      });
      api.registerBlockType({
        type: 'focus-note',
        title: tr("Заметка фокуса"),
        icon: '◎',
      });
    },
  ),
];
