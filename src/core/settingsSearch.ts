/** Разделы диалога настроек и поиск по пунктам настроек. */
export type SettingsSectionId = 'sync' | 'appearance' | 'ai' | 'plugins' | 'privacy';

export interface SettingsSearchItem {
  /** Раздел настроек, где находится пункт. */
  section: SettingsSectionId;
  /** Название пункта (как в интерфейсе). */
  label: string;
  /** Синонимы и ключевые слова для поиска. */
  keywords?: string;
}

export const SETTINGS_SECTION_LABELS: Record<SettingsSectionId, string> = {
  sync: 'Синхронизация',
  appearance: 'Внешний вид',
  ai: 'ИИ-помощник',
  plugins: 'Плагины',
  privacy: 'Приватность',
};

/** Все пункты настроек (для поиска с переходом к нужному разделу). */
export const SETTINGS_SEARCH_ITEMS: SettingsSearchItem[] = [
  { section: 'sync', label: 'Синхронизация', keywords: 'папка webdav облако режим диск' },
  { section: 'sync', label: 'WebDAV', keywords: 'сервер облако диск' },
  { section: 'sync', label: 'Адрес WebDAV', keywords: 'url адрес сервера' },
  { section: 'sync', label: 'Логин', keywords: 'пользователь webdav' },
  { section: 'sync', label: 'Пароль', keywords: 'пароль webdav' },
  { section: 'sync', label: 'Автосинхронизация', keywords: 'каждые 5 минут автоматически' },
  { section: 'appearance', label: 'Акцентная палитра', keywords: 'цвет тема акцент' },
  { section: 'appearance', label: 'Шрифт текста', keywords: 'шрифт гарнитура' },
  { section: 'appearance', label: 'Размер текста', keywords: 'кегль размер шрифта' },
  { section: 'appearance', label: 'Плотность интерфейса', keywords: 'компактная обычная просторная' },
  { section: 'appearance', label: 'Скругление углов', keywords: 'радиус углы' },
  { section: 'ai', label: 'ИИ-помощник', keywords: 'ии нейросеть интеллект' },
  { section: 'ai', label: 'Провайдер', keywords: 'openai openrouter ollama' },
  { section: 'ai', label: 'Адрес API', keywords: 'base url endpoint' },
  { section: 'ai', label: 'Модель', keywords: 'model gpt llm' },
  { section: 'ai', label: 'API-ключ', keywords: 'ключ токен key' },
  { section: 'ai', label: 'Температура', keywords: 'temperature' },
  { section: 'plugins', label: 'Плагины', keywords: 'расширения плагин' },
  { section: 'plugins', label: 'API плагинов', keywords: 'window.itsnotesPlugins команды плагинов' },
  { section: 'privacy', label: 'Блокировка приложения', keywords: 'pin пароль app lock блокировка' },
  { section: 'privacy', label: 'Таймаут бездействия', keywords: 'автоблокировка время' },
  { section: 'privacy', label: 'Тревожный PIN', keywords: 'panic тревога пароль' },
  { section: 'privacy', label: 'Шифрованный бэкап', keywords: 'шифрование архив резервная копия' },
  { section: 'privacy', label: 'WebAuthn и биометрия', keywords: 'отпечаток биометрия вход' },
];

/** Поиск по названиям и ключевым словам пунктов настроек (без учёта регистра). */
export function searchSettings(query: string): SettingsSearchItem[] {
  const q = (query ?? '').trim().toLowerCase();
  if (!q) return [];
  return SETTINGS_SEARCH_ITEMS.filter((it) =>
    `${it.label} ${it.keywords ?? ''}`.toLowerCase().includes(q),
  );
}
