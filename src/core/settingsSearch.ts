/**
 * Реестр разделов и пунктов настроек itsnotes.
 *
 * Единый источник истины для навигации по настройкам, поиска и deep-link:
 * разделы описаны декларативно (id, название, иконка, поля), а поиск
 * строится автоматически из полей — добавлять пункты вручную не нужно.
 */

export type SettingsSectionId =
  | 'general'
  | 'appearance'
  | 'editor'
  | 'navigation'
  | 'notifications'
  | 'sync'
  | 'ai'
  | 'plugins'
  | 'privacy'
  | 'updates'
  | 'about';

export interface SettingsFieldSpec {
  /** Стабильный идентификатор поля (для deep-link и будущих миграций). */
  id: string;
  /** Название пункта как в интерфейсе. */
  label: string;
  /** Синонимы и ключевые слова для поиска. */
  keywords?: string;
}

export interface SettingsSectionDef {
  id: SettingsSectionId;
  label: string;
  /** Имя иконки из набора приложения (строка, чтобы ядро не зависело от UI). */
  icon: string;
  /** Синонимы и ключевые слова раздела. */
  keywords?: string;
  fields: readonly SettingsFieldSpec[];
}

export interface SettingsSearchItem {
  /** Раздел настроек, где находится пункт. */
  section: SettingsSectionId;
  /** Название пункта (как в интерфейсе). */
  label: string;
  /** Синонимы и ключевые слова для поиска. */
  keywords?: string;
  /** Идентификатор поля внутри раздела. */
  fieldId?: string;
}

/** Все разделы настроек в порядке отображения. */
export const SETTINGS_SECTIONS: readonly SettingsSectionDef[] = [
  {
    id: 'general',
    label: 'Общие',
    icon: 'sliders',
    keywords: 'основные язык запуск старт обновления',
    fields: [
      { id: 'language', label: 'Язык интерфейса', keywords: 'русский english локаль язык' },
      {
        id: 'autoCheckUpdates',
        label: 'Проверять обновления при запуске',
        keywords: 'автообновление обновления github авто старт',
      },
      {
        id: 'launchAtLogin',
        label: 'Запуск при входе в систему',
        keywords: 'автозапуск система startup',
      },
      { id: 'resetSettings', label: 'Сброс настроек', keywords: 'сбросить восстановить по умолчанию очистить' },
    ],
  },
  {
    id: 'appearance',
    label: 'Внешний вид',
    icon: 'palette',
    keywords: 'тема шрифт цвет оформление',
    fields: [
      { id: 'accent', label: 'Акцентная палитра', keywords: 'цвет тема акцент' },
      { id: 'font', label: 'Шрифт текста', keywords: 'шрифт гарнитура' },
      { id: 'fontSize', label: 'Размер текста', keywords: 'кегль размер шрифта' },
      { id: 'density', label: 'Плотность интерфейса', keywords: 'компактная обычная просторная' },
      { id: 'radius', label: 'Скругление углов', keywords: 'радиус углы' },
      { id: 'sidebarWidth', label: 'Ширина боковой панели', keywords: 'сайдбар меню панель ширина' },
      { id: 'dockWidth', label: 'Ширина правой панели', keywords: 'док панель ширина' },
      { id: 'theme', label: 'Тема оформления', keywords: 'светлая тёмная темная системная' },
      { id: 'showTabs', label: 'Меню вкладок', keywords: 'вкладки панель вкладок tabs скрыть показать' },
    ],
  },
  {
    id: 'editor',
    label: 'Редактор',
    icon: 'pencil',
    keywords: 'текст код блоки markdown',
    fields: [
      { id: 'codeWrap', label: 'Перенос строк в коде', keywords: 'wrap перенос код' },
      { id: 'codeNumbers', label: 'Номера строк в коде', keywords: 'нумерация строк код' },
      {
        id: 'markdownShortcuts',
        label: 'Markdown-сокращения',
        keywords: 'markdown разметка шорткаты сокращения',
      },
      { id: 'contentWidth', label: 'Ширина контента', keywords: 'колонка текст ширина' },
      { id: 'autosave', label: 'Автосохранение', keywords: 'сохранение авто' },
    ],
  },
  {
    id: 'navigation',
    label: 'Навигация и меню',
    icon: 'panel',
    keywords: 'меню сайдбар дерево разделы',
    fields: [
      { id: 'menuSections', label: 'Секции меню', keywords: 'сайдбар секции дерево страницы теги' },
      { id: 'sectionOrder', label: 'Порядок разделов', keywords: 'порядок перестановка разделы' },
      { id: 'collapsedSections', label: 'Свёрнутые секции', keywords: 'свернуть секции дерево' },
      { id: 'quickActions', label: 'Быстрые действия', keywords: 'кнопки действия поиск новая страница' },
    ],
  },
  {
    id: 'notifications',
    label: 'Уведомления',
    icon: 'bell',
    keywords: 'напоминания трей звук',
    fields: [
      { id: 'taskReminders', label: 'Напоминания о задачах', keywords: 'задачи напоминания срок due' },
      { id: 'notificationSound', label: 'Звук уведомлений', keywords: 'звук сигнал' },
      { id: 'trayNotifications', label: 'Уведомления в трее', keywords: 'трей фон система' },
    ],
  },
  {
    id: 'sync',
    label: 'Синхронизация',
    icon: 'cloud',
    keywords: 'папка webdav облако облачное хранилище',
    fields: [
      { id: 'syncMode', label: 'Синхронизация', keywords: 'папка webdav облако режим диск' },
      { id: 'webdavUrl', label: 'WebDAV', keywords: 'сервер облако диск' },
      { id: 'webdavUrlField', label: 'Адрес WebDAV', keywords: 'url адрес сервера' },
      { id: 'webdavUser', label: 'Логин', keywords: 'пользователь webdav' },
      { id: 'webdavPass', label: 'Пароль', keywords: 'пароль webdav' },
      { id: 'autoSync', label: 'Автосинхронизация', keywords: 'каждые 5 минут автоматически' },
    ],
  },
  {
    id: 'ai',
    label: 'ИИ-помощник',
    icon: 'sparkles',
    keywords: 'ии нейросеть модель провайдер',
    fields: [
      { id: 'aiEnabled', label: 'ИИ-помощник', keywords: 'ии нейросеть интеллект' },
      { id: 'aiProvider', label: 'Провайдер', keywords: 'openai openrouter ollama' },
      { id: 'aiBaseUrl', label: 'Адрес API', keywords: 'base url endpoint' },
      { id: 'aiModel', label: 'Модель', keywords: 'model gpt llm' },
      { id: 'aiApiKey', label: 'API-ключ', keywords: 'ключ токен key' },
      { id: 'aiTemperature', label: 'Температура', keywords: 'temperature' },
    ],
  },
  {
    id: 'plugins',
    label: 'Плагины',
    icon: 'puzzle',
    keywords: 'расширения плагины темы',
    fields: [
      { id: 'plugins', label: 'Плагины', keywords: 'расширения плагин' },
      { id: 'pluginsApi', label: 'API плагинов', keywords: 'window.itsnotesPlugins команды плагинов' },
      { id: 'pluginSandbox', label: 'Песочница плагинов', keywords: 'sandbox права безопасность изоляция' },
      { id: 'pluginCatalog', label: 'Каталог плагинов', keywords: 'каталог маркетплейс установка тем' },
    ],
  },
  {
    id: 'privacy',
    label: 'Приватность',
    icon: 'eye',
    keywords: 'блокировка pin шифрование безопасность',
    fields: [
      { id: 'appLock', label: 'Блокировка приложения', keywords: 'pin пароль app lock блокировка' },
      { id: 'lockTimeout', label: 'Таймаут бездействия', keywords: 'автоблокировка время' },
      { id: 'panicPin', label: 'Тревожный PIN', keywords: 'panic тревога пароль' },
      { id: 'encryptedBackup', label: 'Шифрованный бэкап', keywords: 'шифрование архив резервная копия' },
      { id: 'webauthn', label: 'WebAuthn и биометрия', keywords: 'отпечаток биометрия вход' },
    ],
  },
  {
    id: 'updates',
    label: 'Обновления',
    icon: 'refresh',
    keywords: 'обновление версия релиз github',
    fields: [
      { id: 'checkNow', label: 'Проверка обновлений', keywords: 'обновление github релиз версия update' },
      {
        id: 'updateChannel',
        label: 'Канал обновлений',
        keywords: 'stable beta nightly стабильный бета ночной',
      },
      { id: 'skipVersion', label: 'Пропустить версию', keywords: 'пропустить напомнить позже релиз' },
      { id: 'whatsNew', label: 'Что нового', keywords: 'изменения changelog история версий' },
    ],
  },
  {
    id: 'about',
    label: 'О программе и право',
    icon: 'info',
    keywords: 'лицензия право политика версия программа',
    fields: [
      { id: 'aboutApp', label: 'О программе', keywords: 'версия сборка electron chromium node' },
      { id: 'license', label: 'Лицензия', keywords: 'mit license лицензия авторское право' },
      {
        id: 'thirdParty',
        label: 'Сторонние компоненты',
        keywords: 'third party notices зависимости библиотеки',
      },
      {
        id: 'privacyPolicy',
        label: 'Политика конфиденциальности',
        keywords: 'данные приватность политика конфиденциальность',
      },
      { id: 'terms', label: 'Условия использования', keywords: 'соглашение terms условия' },
      { id: 'diagnostics', label: 'Диагностика', keywords: 'лог проверка окружения health ошибка' },
      { id: 'dataFolder', label: 'Папка данных', keywords: 'userdata проводник файлы' },
    ],
  },
];

/** Подписи разделов (производная от реестра для обратной совместимости). */
export const SETTINGS_SECTION_LABELS: Record<SettingsSectionId, string> = SETTINGS_SECTIONS.reduce(
  (acc, s) => {
    acc[s.id] = s.label;
    return acc;
  },
  {} as Record<SettingsSectionId, string>,
);

/** Плоский список всех пунктов настроек (строится из реестра разделов). */
export const SETTINGS_SEARCH_ITEMS: SettingsSearchItem[] = SETTINGS_SECTIONS.flatMap((section) =>
  section.fields.map((field) => ({
    section: section.id,
    label: field.label,
    keywords: field.keywords,
    fieldId: field.id,
  })),
);

/** Находит раздел настроек по id. */
export function settingsSection(id: SettingsSectionId): SettingsSectionDef | undefined {
  return SETTINGS_SECTIONS.find((s) => s.id === id);
}

/** Находит поле настройки по разделу и id поля. */
export function settingsField(
  section: SettingsSectionId,
  fieldId: string,
): SettingsFieldSpec | undefined {
  return settingsSection(section)?.fields.find((f) => f.id === fieldId);
}

/** Поиск по названиям и ключевым словам пунктов настроек (без учёта регистра). */
export function searchSettings(query: string): SettingsSearchItem[] {
  const q = (query ?? '').trim().toLowerCase();
  if (!q) return [];
  return SETTINGS_SEARCH_ITEMS.filter((it) =>
    `${it.label} ${it.keywords ?? ''}`.toLowerCase().includes(q),
  );
}
