import { describe, expect, it } from 'vitest';
import { APP_NAME, LICENSE_NAME, LICENSE_TEXT, THIRD_PARTY_COMPONENTS, PRIVACY_POLICY, aboutInfo } from './about';

describe('about: юридическая информация', () => {
  it('aboutInfo возвращает базовые сведения и подставляет версию', () => {
    const info = aboutInfo('1.2.3');
    expect(info.name).toBe(APP_NAME);
    expect(info.version).toBe('1.2.3');
    expect(info.license).toBe(LICENSE_NAME);
    expect(info.licenseText).toBe(LICENSE_TEXT);
    expect(info.components.length).toBeGreaterThan(0);
    expect(info.privacy.length).toBeGreaterThan(0);
    expect(aboutInfo('').version).toBe('0.0.0');
  });

  it('лицензия MIT содержит ключевые фразы и copyright', () => {
    expect(LICENSE_TEXT).toContain('MIT License');
    expect(LICENSE_TEXT).toContain('Copyright (c) 2027 ItsLiventsev');
    expect(LICENSE_TEXT).toContain('THE SOFTWARE IS PROVIDED "AS IS"');
  });

  it('сторонние компоненты и политика имеют непустые поля', () => {
    for (const c of THIRD_PARTY_COMPONENTS) {
      expect(c.name.trim()).not.toBe('');
      expect(c.license.trim()).not.toBe('');
      expect(c.purpose.trim()).not.toBe('');
    }
    for (const p of PRIVACY_POLICY) {
      expect(p.trim().length).toBeGreaterThan(10);
    }
    expect(PRIVACY_POLICY.join(' ')).toContain('телеметрию');
    expect(PRIVACY_POLICY.join(' ')).toContain('safeStorage');
  });
});