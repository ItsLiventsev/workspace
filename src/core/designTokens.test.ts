import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrastRatio, evaluateContrast, WCAG_THRESHOLDS } from './a11y';

const tokensCss = readFileSync(new URL('../styles/tokens.css', import.meta.url), 'utf8');
const appCss = readFileSync(new URL('../styles/app.css', import.meta.url), 'utf8');
const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const allCss = `${tokensCss}\n${appCss}`;

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function extractBlock(css: string, selectorRegex: RegExp): string {
  const match = selectorRegex.exec(css);
  if (!match) return '';
  const open = css.indexOf('{', match.index);
  if (open === -1) return '';
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}') {
      depth--;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  return '';
}

function parseCustomProperties(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /(--[a-z0-9-]+)\s*:\s*([^;]+);?/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    out[m[1]] = m[2].trim();
  }
  return out;
}

function resolveVar(name: string, vars: Record<string, string>, seen: Set<string> = new Set()): string | null {
  if (seen.has(name)) return null;
  const raw = vars[name];
  if (!raw) return null;
  const ref = /^var\(\s*(--[a-z0-9-]+)\s*(?:,\s*(.+))?\)$/i.exec(raw.trim());
  if (!ref) return raw.trim();
  const next = new Set(seen);
  next.add(name);
  const resolved = resolveVar(ref[1], vars, next);
  if (resolved) return resolved;
  return ref[2] ? ref[2].trim() : null;
}

const cleanTokens = stripComments(tokensCss);
const lightVars = parseCustomProperties(extractBlock(cleanTokens, /:root\s*\{/));
const darkBlock = extractBlock(cleanTokens, /:root\[data-theme='dark'\]\s*\{/);
const darkVars: Record<string, string> = { ...lightVars, ...parseCustomProperties(darkBlock) };

const themes: Array<{ name: string; vars: Record<string, string> }> = [
  { name: 'light', vars: lightVars },
  { name: 'dark', vars: darkVars },
];

const CONTRAST_PAIRS: Array<[string, string]> = [
  ['--hn-ink', '--hn-bg'],
  ['--hn-ink-2', '--hn-bg'],
  ['--hn-muted', '--hn-bg'],
  ['--ws-accent', '--hn-bg'],
  ['--ws-accent', '--ws-accent-soft'],
  ['--hn-clay', '--hn-bg'],
  ['--hn-clay', '--hn-clay-soft'],
  ['--hn-olive', '--hn-bg'],
  ['--hn-olive', '--hn-olive-soft'],
  ['--hn-steel', '--hn-bg'],
  ['--hn-steel', '--hn-steel-soft'],
  ['--hn-plum', '--hn-bg'],
  ['--hn-plum', '--hn-plum-soft'],
  ['--hn-ochre', '--hn-bg'],
  ['--hn-ochre', '--hn-ochre-soft'],
  ['--hn-violet', '--hn-bg'],
  ['--hn-violet', '--hn-violet-soft'],
  ['--hn-green', '--hn-bg'],
  ['--hn-green', '--hn-green-soft'],
  ['--ws-danger', '--hn-bg'],
];

function splitTopLevelCommas(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of value) {
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current);
  return parts;
}

const LAYOUT_PROPS = new Set([
  'width',
  'min-width',
  'max-width',
  'height',
  'min-height',
  'max-height',
  'top',
  'right',
  'bottom',
  'left',
  'inset',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'font-size',
  'stroke-width',
]);

function transitionPropertyNames(css: string): string[] {
  const clean = stripComments(css);
  const names: string[] = [];
  const re = /transition\s*:\s*([^;]+);/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean))) {
    for (const part of splitTopLevelCommas(m[1])) {
      const prop = part.trim().split(/\s+/)[0]?.toLowerCase();
      if (prop) names.push(prop);
    }
  }
  return names;
}

function keyframeLayoutProperties(css: string): Array<{ name: string; prop: string }> {
  const clean = stripComments(css);
  const found: Array<{ name: string; prop: string }> = [];
  const re = /@keyframes\s+([\w-]+)\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean))) {
    const open = clean.indexOf('{', m.index);
    let depth = 0;
    let end = clean.length;
    for (let i = open; i < clean.length; i++) {
      if (clean[i] === '{') depth++;
      else if (clean[i] === '}') {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    const block = clean.slice(open + 1, end);
    const declRe = /(?:^|[;{\s])([a-z-]+)\s*:/gi;
    let d: RegExpExecArray | null;
    while ((d = declRe.exec(block))) {
      const prop = d[1].toLowerCase();
      if (LAYOUT_PROPS.has(prop)) found.push({ name: m[1], prop });
    }
  }
  return found;
}

describe('design tokens: контрастность', () => {
  for (const theme of themes) {
    describe(`${theme.name}`, () => {
      for (const [fgToken, bgToken] of CONTRAST_PAIRS) {
        it(`${fgToken} на ${bgToken} — WCAG AA normal`, () => {
          const fg = resolveVar(fgToken, theme.vars);
          const bg = resolveVar(bgToken, theme.vars);
          expect(fg, `${fgToken} должен быть определён`).toBeTruthy();
          expect(bg, `${bgToken} должен быть определён`).toBeTruthy();

          const report = evaluateContrast(fg, bg);
          expect(report.valid, `${fgToken}=${fg} / ${bgToken}=${bg}`).toBe(true);
          expect(report.ratio).toBeGreaterThanOrEqual(WCAG_THRESHOLDS.AA.normal);
          expect(report.aaNormal).toBe(true);
          expect(contrastRatio(fg, bg)).toBeCloseTo(report.ratio, 5);
        });
      }
    });
  }

  it('объявляет алиасы --hn-border и --hn-font-mono', () => {
    expect(lightVars['--hn-border']).toBeTruthy();
    expect(lightVars['--hn-font-mono']).toBeTruthy();
    expect(resolveVar('--hn-border', lightVars)).toBe(resolveVar('--hn-line', lightVars));
    expect(resolveVar('--hn-font-mono', lightVars)).toBe(resolveVar('--hn-mono', lightVars));
  });

  it('тёмная тема переопределяет базовые цвета', () => {
    expect(resolveVar('--hn-bg', darkVars)).not.toBe(resolveVar('--hn-bg', lightVars));
    expect(darkVars['--hn-ink']).toBeTruthy();
  });
});

describe('design tokens: CSS-возможности доступности и адаптивности', () => {
  it('содержит prefers-reduced-motion и не ломает reduced-motion правила', () => {
    expect(allCss).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
    expect(allCss).toContain('scroll-behavior: auto !important');
  });

  it('содержит :focus-visible стили', () => {
    expect(allCss).toMatch(/:focus-visible\s*\{/);
    expect(appCss).toMatch(/\.btn:focus-visible/);
    expect(appCss).toMatch(/\.table-grid__cell:focus-visible/);
  });

  it('содержит prefers-contrast: more и forced-colors: active', () => {
    expect(appCss).toMatch(/@media\s*\(prefers-contrast:\s*more\)/);
    expect(appCss).toMatch(/@media\s*\(forced-colors:\s*active\)/);
    expect(appCss).toContain('forced-color-adjust');
  });

  it('использует container queries для ключевых контейнеров', () => {
    expect(appCss).toMatch(/container-type:\s*inline-size/);
    expect(appCss).toMatch(/@container\s+[a-z-]+\s*\(max-width:\s*\d+px\)/);
    expect(appCss).toMatch(/container-name:\s*workspace/);
    expect(appCss).toMatch(/container-name:\s*dock/);
    expect(appCss).toMatch(/container-name:\s*db/);
    expect(appCss).toMatch(/container-name:\s*table/);
    expect(appCss).toMatch(/container-name:\s*sidebar/);
  });

  it('учитывает safe-area и viewport-fit=cover', () => {
    expect(appCss).toMatch(/env\(safe-area-inset-(top|right|bottom|left)/);
    expect(appCss).toContain('env(safe-area-inset-top');
    expect(appCss).toContain('env(safe-area-inset-bottom');
    expect(appCss).toContain('env(safe-area-inset-left');
    expect(appCss).toMatch(/env\(safe-area-inset-right/);
    expect(indexHtml).toContain('viewport-fit=cover');
  });

  it('задаёт touch-правила для hover: none и pointer: coarse', () => {
    expect(appCss).toMatch(/@media\s*\(hover:\s*none\),\s*\(pointer:\s*coarse\)/);
    expect(appCss).toMatch(/\.code-block__bar\s*\{[\s\S]*?opacity:\s*1/);
  });

  it('задаёт scroll-padding-top для прокрутки под верхнюю панель', () => {
    expect(appCss).toMatch(/scroll-padding-top:\s*calc\(/);
    expect(appCss).toMatch(/scroll-margin-top:\s*calc\(/);
  });
});

describe('design tokens: движение без layout/paint-свойств', () => {
  it('не анимирует width/height/top/left/margin/padding/font-size/stroke-width через transition', () => {
    const props = transitionPropertyNames(allCss);
    const offenders = props.filter((prop) => LAYOUT_PROPS.has(prop));
    expect(offenders).toEqual([]);
    expect(props).not.toContain('width');
    expect(props).not.toContain('stroke-width');
  });

  it('не использует layout-свойства в @keyframes', () => {
    const offenders = keyframeLayoutProperties(allCss);
    expect(offenders).toEqual([]);
  });

  it('использует transform/opacity/clip-path для сворачивания сайдбара', () => {
    expect(appCss).toMatch(/\.sidebar-wrap\s*\{[\s\S]*?transition:\s*clip-path/);
    expect(appCss).toMatch(/\.sidebar-wrap:not\(\.is-open\)\s*\{[\s\S]*?clip-path:\s*inset\(0 100% 0 0\)/);
    expect(appCss).toMatch(/\.sidebar-wrap:not\(\.is-open\)\s+\.sidebar\s*\{[\s\S]*?transform:\s*translateX\(-100%\)/);
  });

  it('не содержит transition по stroke-width у коннектора', () => {
    expect(appCss).not.toMatch(/transition\s*:[^;]*stroke-width/);
  });
});
