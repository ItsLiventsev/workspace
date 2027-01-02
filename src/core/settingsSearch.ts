import { tr } from './i18n';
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
    label: tr("Основные"),
    icon: 'sliders',
    keywords: tr("основные язык запуск старт обновления"),
    fields: [
      { id: 'language', label: tr("Язык интерфейса"), keywords: tr("русский english локаль язык") },
      {
        id: 'autoCheckUpdates',
        label: tr("Проверять обновления при запуске"),
        keywords: tr("автообновление обновления github авто старт"),
      },
      {
        id: 'launchAtLogin',
        label: tr("Запуск при входе в систему"),
        keywords: tr("автозапуск система startup"),
      },
      { id: 'resetSettings', label: tr("Сброс настроек"), keywords: tr("сбросить восстановить по умолчанию очистить") },
    ],
  },
  {
    id: 'appearance',
    label: tr("Внешний вид"),
    icon: 'palette',
    keywords: tr("тема шрифт цвет оформление"),
    fields: [
      { id: 'accent', label: tr("Акцентная палитра"), keywords: tr("цвет тема акцент") },
      { id: 'font', label: tr("Шрифт текста"), keywords: tr("шрифт гарнитура") },
      { id: 'fontSize', label: tr("Размер текста"), keywords: tr("кегль размер шрифта") },
      { id: 'density', label: tr("Плотность интерфейса"), keywords: tr("компактная обычная просторная") },
      { id: 'radius', label: tr("Скругление углов"), keywords: tr("радиус углы") },
      { id: 'sidebarWidth', label: tr("Ширина боковой панели"), keywords: tr("сайдбар меню панель ширина") },
      { id: 'dockWidth', label: tr("Ширина правой панели"), keywords: tr("док панель ширина") },
      { id: 'theme', label: tr("Тема оформления"), keywords: tr("светлая тёмная темная системная") },
      { id: 'showTabs', label: tr("Меню вкладок"), keywords: tr("вкладки панель вкладок tabs скрыть показать") },
    ],
  },
  {
    id: 'editor',
    label: tr("Редактор"),
    icon: 'pencil',
    keywords: tr("текст код блоки markdown"),
    fields: [
      { id: 'codeWrap', label: tr("Перенос строк в коде"), keywords: tr("wrap перенос код") },
      { id: 'codeNumbers', label: tr("Номера строк в коде"), keywords: tr("нумерация строк код") },
      {
        id: 'markdownShortcuts',
        label: tr("Markdown-сокращения"),
        keywords: tr("markdown разметка шорткаты сокращения"),
      },
      { id: 'contentWidth', label: tr("Ширина контента"), keywords: tr("колонка текст ширина") },
      { id: 'autosave', label: tr("Автосохранение"), keywords: tr("сохранение авто") },
    ],
  },
  {
    id: 'navigation',
    label: tr("Навигация и меню"),
    icon: 'panel',
    keywords: tr("меню сайдбар дерево разделы"),
    fields: [
      { id: 'menuSections', label: tr("Секции меню"), keywords: tr("сайдбар секции дерево страницы теги") },
      { id: 'sectionOrder', label: tr("Порядок разделов"), keywords: tr("порядок перестановка разделы") },
      { id: 'collapsedSections', label: tr("Свёрнутые секции"), keywords: tr("свернуть секции дерево") },
      { id: 'quickActions', label: tr("Быстрые действия"), keywords: tr("кнопки действия поиск новая страница") },
    ],
  },
  {
    id: 'notifications',
    label: tr("Уведомления"),
    icon: 'bell',
    keywords: tr("напоминания трей звук"),
    fields: [
      { id: 'taskReminders', label: tr("Напоминания о задачах"), keywords: tr("задачи напоминания срок due") },
      { id: 'notificationSound', label: tr("Звук уведомлений"), keywords: tr("звук сигнал") },
      { id: 'trayNotifications', label: tr("Уведомления в трее"), keywords: tr("трей фон система") },
    ],
  },
  {
    id: 'sync',
    label: tr("Синхронизация"),
    icon: 'cloud',
    keywords: tr("папка webdav облако облачное хранилище"),
    fields: [
      { id: 'syncMode', label: tr("Синхронизация"), keywords: tr("папка webdav облако режим диск") },
      { id: 'webdavUrl', label: 'WebDAV', keywords: tr("сервер облако диск") },
      { id: 'webdavUrlField', label: tr("Адрес WebDAV"), keywords: tr("url адрес сервера") },
      { id: 'webdavUser', label: tr("Логин"), keywords: tr("пользователь webdav") },
      { id: 'webdavPass', label: tr("Пароль"), keywords: tr("пароль webdav") },
      { id: 'autoSync', label: tr("Автосинхронизация"), keywords: tr("каждые 5 минут автоматически") },
    ],
  },
  {
    id: 'ai',
    label: tr("ИИ-помощник"),
    icon: 'sparkles',
    keywords: tr("ии нейросеть модель провайдер"),
    fields: [
      { id: 'aiEnabled', label: tr("ИИ-помощник"), keywords: tr("ии нейросеть интеллект") },
      { id: 'aiProvider', label: tr("Провайдер"), keywords: 'openai openrouter ollama' },
      { id: 'aiBaseUrl', label: tr("Адрес API"), keywords: 'base url endpoint' },
      { id: 'aiModel', label: tr("Модель"), keywords: 'model gpt llm' },
      { id: 'aiApiKey', label: tr("API-ключ"), keywords: tr("ключ токен key") },
      { id: 'aiTemperature', label: tr("Температура"), keywords: 'temperature' },
    ],
  },
  {
    id: 'plugins',
    label: tr("Плагины"),
    icon: 'puzzle',
    keywords: tr("расширения плагины темы"),
    fields: [
      { id: 'plugins', label: tr("Плагины"), keywords: tr("расширения плагин") },
      { id: 'pluginsApi', label: tr("API плагинов"), keywords: tr("window.itsnotesPlugins команды плагинов") },
      { id: 'pluginSandbox', label: tr("Песочница плагинов"), keywords: tr("sandbox права безопасность изоляция") },
      { id: 'pluginCatalog', label: tr("Каталог плагинов"), keywords: tr("каталог маркетплейс установка тем") },
    ],
  },
  {
    id: 'privacy',
    label: tr("Приватность"),
    icon: 'eye',
    keywords: tr("блокировка pin шифрование безопасность"),
    fields: [
      { id: 'appLock', label: tr("Блокировка приложения"), keywords: tr("pin пароль app lock блокировка") },
      { id: 'lockTimeout', label: tr("Таймаут бездействия"), keywords: tr("автоблокировка время") },
      { id: 'panicPin', label: tr("Тревожный PIN"), keywords: tr("panic тревога пароль") },
      { id: 'encryptedBackup', label: tr("Шифрованный бэкап"), keywords: tr("шифрование архив резервная копия") },
      { id: 'webauthn', label: tr("WebAuthn и биометрия"), keywords: tr("отпечаток биометрия вход") },
    ],
  },
  {
    id: 'updates',
    label: tr("Обновления"),
    icon: 'refresh',
    keywords: tr("обновление версия релиз github"),
    fields: [
      { id: 'checkNow', label: tr("Проверка обновлений"), keywords: tr("обновление github релиз версия update") },
      {
        id: 'updateChannel',
        label: tr("Канал обновлений"),
        keywords: tr("stable beta nightly стабильный бета ночной"),
      },
      { id: 'skipVersion', label: tr("Пропустить версию"), keywords: tr("пропустить напомнить позже релиз") },
      { id: 'whatsNew', label: tr("Что нового"), keywords: tr("изменения changelog история версий") },
    ],
  },
  {
    id: 'about',
    label: tr("О программе и право"),
    icon: 'info',
    keywords: tr("лицензия право политика версия программа"),
    fields: [
      { id: 'aboutApp', label: tr("О программе"), keywords: tr("версия сборка electron chromium node") },
      { id: 'license', label: tr("Лицензия"), keywords: tr("mit license лицензия авторское право") },
      {
        id: 'thirdParty',
        label: tr("Сторонние компоненты"),
        keywords: tr("third party notices зависимости библиотеки"),
      },
      {
        id: 'privacyPolicy',
        label: tr("Политика конфиденциальности"),
        keywords: tr("данные приватность политика конфиденциальность"),
      },
      { id: 'terms', label: tr("Условия использования"), keywords: tr("соглашение terms условия") },
      { id: 'diagnostics', label: tr("Диагностика"), keywords: tr("лог проверка окружения health ошибка") },
      { id: 'dataFolder', label: tr("Папка данных"), keywords: tr("userdata проводник файлы") },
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
