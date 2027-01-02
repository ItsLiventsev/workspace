import { describe, expect, it } from 'vitest';
import { flattenMenu, MENU_MODEL } from './menu';
import { SUPPORTED_LOCALES, t } from './i18n';

describe('интеграция UI: команды меню и i18n', () => {
  it('в меню «Файл» есть команды веб-клипера, публикации и Git-экспорта', () => {
    const commands = flattenMenu(MENU_MODEL).map((l) => l.command);
    expect(commands).toContain('web-clip');
    expect(commands).toContain('publish-site');
    expect(commands).toContain('git-export');
  });

  it('ключи настроек языка и доступности есть в ru и en', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(t(locale, 'settings.general')).not.toBe('settings.general');
      expect(t(locale, 'settings.language')).not.toBe('settings.language');
      expect(t(locale, 'settings.language.ru')).not.toBe('settings.language.ru');
      expect(t(locale, 'settings.language.en')).not.toBe('settings.language.en');
      expect(t(locale, 'settings.accessibility')).not.toBe('settings.accessibility');
      expect(t(locale, 'settings.reduceMotion')).not.toBe('settings.reduceMotion');
    }
  });
});
