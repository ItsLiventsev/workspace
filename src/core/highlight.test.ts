import { describe, expect, it } from 'vitest';
import {
  detectLanguage,
  highlightCode,
  normalizeLang,
  SUPPORTED_LANGUAGES,
  supportsHighlight,
  tokenize,
} from './highlight';

/** Убирает разметку `<span>` и возвращает текст в HTML-экранировании. */
function stripSpans(html: string): string {
  return html.replace(/<\/?span[^>]*>/g, '');
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

describe('normalizeLang / supportsHighlight', () => {
  it('приводит алиасы к каноническим идентификаторам', () => {
    expect(normalizeLang('ts')).toBe('ts');
    expect(normalizeLang('TSX')).toBe('ts');
    expect(normalizeLang('TypeScript')).toBe('ts');
    expect(normalizeLang('js')).toBe('js');
    expect(normalizeLang('jsx')).toBe('js');
    expect(normalizeLang('javascript')).toBe('js');
    expect(normalizeLang('py')).toBe('python');
    expect(normalizeLang('python')).toBe('python');
    expect(normalizeLang('sh')).toBe('bash');
    expect(normalizeLang('bash')).toBe('bash');
    expect(normalizeLang('shell')).toBe('bash');
    expect(normalizeLang('json')).toBe('json');
    expect(normalizeLang('jsonc')).toBe('json');
    expect(normalizeLang('html')).toBe('html');
    expect(normalizeLang('xml')).toBe('html');
    expect(normalizeLang('css')).toBe('css');
    expect(normalizeLang('scss')).toBe('css');
    expect(normalizeLang('md')).toBe('markdown');
    expect(normalizeLang('markdown')).toBe('markdown');
    expect(normalizeLang('sql')).toBe('sql');
    expect(normalizeLang('yaml')).toBe('yaml');
    expect(normalizeLang('yml')).toBe('yaml');
    expect(normalizeLang('diff')).toBe('diff');
    expect(normalizeLang('patch')).toBe('diff');
  });

  it('обрезает пробелы, берёт первый токен info-строки и убирает кавычки', () => {
    expect(normalizeLang('  JS  ')).toBe('js');
    expect(normalizeLang('js title="app.js"')).toBe('js');
    expect(normalizeLang('`ts`')).toBe('ts');
    expect(normalizeLang('')).toBe('');
    expect(normalizeLang(undefined)).toBe('');
    expect(normalizeLang(null)).toBe('');
  });

  it('неизвестный язык сохраняет в нижнем регистре', () => {
    expect(normalizeLang('Rust')).toBe('rust');
    expect(normalizeLang('kotlin')).toBe('kotlin');
  });

  it('supportsHighlight знает только поддерживаемые языки', () => {
    for (const lang of SUPPORTED_LANGUAGES) {
      expect(supportsHighlight(lang)).toBe(true);
    }
    expect(supportsHighlight('tsx')).toBe(true);
    expect(supportsHighlight('scss')).toBe(true);
    expect(supportsHighlight('rust')).toBe(false);
    expect(supportsHighlight('')).toBe(false);
    expect(supportsHighlight(undefined)).toBe(false);
    // Защита от ключей прототипа.
    expect(supportsHighlight('constructor')).toBe(false);
    expect(supportsHighlight('__proto__')).toBe(false);
  });
});

describe(' highlightCode: экранирование и безопасность', () => {
  it('экранирует HTML даже внутри токенов', () => {
    const html = highlightCode('const s = "<script>alert(1)</script>";', 'js');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(stripSpans(html)).toBe(escapeHtml('const s = "<script>alert(1)</script>";'));
  });

  it('неизвестный язык возвращает экранированный моно-текст без разметки', () => {
    const html = highlightCode('if (a < b && c > d) x = "1";', 'rust');
    expect(html).not.toContain('<span');
    expect(html).toBe(escapeHtml('if (a < b && c > d) x = "1";'));
  });

  it('без языка возвращает экранированный текст', () => {
    expect(highlightCode('<b>&"x"</b>')).toBe('&lt;b&gt;&amp;&quot;x&quot;&lt;/b&gt;');
    expect(highlightCode('', 'js')).toBe('');
  });

  it('html-язык не пропускает сырые теги в вывод', () => {
    const html = highlightCode('<div class="a">x & y</div>', 'html');
    expect(html).not.toContain('<div');
    expect(html).not.toContain('</div>');
    expect(html).toContain('<span class="tok-tag">&lt;div</span>');
    expect(html).toContain('<span class="tok-attr">class</span>');
    expect(stripSpans(html)).toBe(escapeHtml('<div class="a">x & y</div>'));
  });

  it('сумма токенов равна исходному коду (токенизатор без потерь)', () => {
    const samples: [string, string][] = [
      ['js', 'const x = 1; // комментарий\nconsole.log(`a${x}`);'],
      ['ts', 'interface A { x: number }\nconst y: A = { x: 1 };'],
      ['python', 'def f(x):\n    """doc"""\n    return x + 1  # ok'],
      ['json', '{\n  "a": [1, true, null],\n  "b": "x"\n}'],
      ['html', '<!-- c --><div class="a">A &amp; B</div>'],
      ['css', '.a:hover { color: #fff; margin: 4px; }'],
      ['bash', '# c\necho "$HOME" && ls -la | grep x'],
      ['sql', "SELECT name FROM users WHERE id = 1 -- c\nAND n > 2;"],
      ['markdown', '# H\n\n- **жирный** и `код` [ссылка](https://e.com)\n> цитата'],
      ['diff', '--- a\n+++ b\n@@ -1 +1 @@\n-old\n+new'],
      ['yaml', 'name: "test"\ncount: 3\nitems:\n  - one\n  - two # c'],
    ];
    for (const [lang, code] of samples) {
      const tokens = tokenize(code, lang);
      expect(tokens.map((t) => t.text).join('')).toBe(code);
      expect(stripSpans(highlightCode(code, lang))).toBe(escapeHtml(code));
    }
  });
});

describe('highlightCode: JavaScript / TypeScript', () => {
  it('подсвечивает ключевые слова, строки, числа, комментарии, функции и операторы', () => {
    const html = highlightCode(
      '// привет\nfunction add(a: number, b = 2) {\n  return a + b; // сумма\n}',
      'ts',
    );
    expect(html).toContain('<span class="tok-com">// привет</span>');
    expect(html).toContain('<span class="tok-kw">function</span>');
    expect(html).toContain('<span class="tok-fn">add</span>');
    expect(html).toContain('<span class="tok-type">number</span>');
    expect(html).toContain('<span class="tok-num">2</span>');
    expect(html).toContain('<span class="tok-kw">return</span>');
    expect(html).toContain('<span class="tok-op">+</span>');
  });

  it('алиасы tsx/jsx работают как ts/js', () => {
    expect(highlightCode('const x = 1;', 'tsx')).toContain('<span class="tok-kw">const</span>');
    expect(highlightCode('let y = "s";', 'jsx')).toContain('<span class="tok-str">&quot;s&quot;</span>');
  });

  it('не путает числа внутри идентификаторов', () => {
    const html = highlightCode('const item2 = 42;', 'js');
    expect(html).toContain('<span class="tok-num">42</span>');
    expect(html).not.toContain('tok-num">2<');
  });

  it('подсвечивает булевы значения, шаблонные строки и ключи объектов', () => {
    const html = highlightCode('const o = { key: true, tpl: `a${1}` };', 'js');
    expect(html).toContain('<span class="tok-bool">true</span>');
    expect(html).toContain('<span class="tok-str">`a${1}`</span>');
    expect(html).toContain('<span class="tok-key">key</span>');
  });
});

describe('highlightCode: Python, JSON, CSS, Bash, SQL', () => {
  it('Python: def, декоратор, строка, комментарий, встроенная функция', () => {
    const html = highlightCode('@cache\ndef greet(name):\n    print("hi", name)  # вывод\n    return None', 'py');
    expect(html).toContain('<span class="tok-meta">@cache</span>');
    expect(html).toContain('<span class="tok-kw">def</span>');
    expect(html).toContain('<span class="tok-fn">greet</span>');
    expect(html).toContain('<span class="tok-builtin">print</span>');
    expect(html).toContain('<span class="tok-str">&quot;hi&quot;</span>');
    expect(html).toContain('<span class="tok-com"># вывод</span>');
    expect(html).toContain('<span class="tok-bool">None</span>');
  });

  it('JSON: ключи, строки, числа, булевы', () => {
    const html = highlightCode('{"name": "x", "n": 12, "ok": false, "arr": [null]}', 'json');
    expect(html).toContain('<span class="tok-key">&quot;name&quot;</span>');
    expect(html).toContain('<span class="tok-str">&quot;x&quot;</span>');
    expect(html).toContain('<span class="tok-num">12</span>');
    expect(html).toContain('<span class="tok-bool">false</span>');
    expect(html).toContain('<span class="tok-bool">null</span>');
  });

  it('CSS: селектор, свойство, число с единицей, цвет, @-правило', () => {
    const html = highlightCode('@media (max-width: 600px) { .btn:hover { color: #fff; margin: 4px; } }', 'css');
    expect(html).toContain('<span class="tok-kw">@media</span>');
    expect(html).toContain('<span class="tok-sel">.btn:hover</span>');
    expect(html).toContain('<span class="tok-prop">color</span>');
    expect(html).toContain('<span class="tok-num">#fff</span>');
    expect(html).toContain('<span class="tok-num">4px</span>');
  });

  it('Bash: комментарий, переменная, ключевое слово, команда, строка, флаг', () => {
    const html = highlightCode('# сборка\nif [ -f "a.txt" ]; then\n  echo $HOME && npm run build\nfi', 'sh');
    expect(html).toContain('<span class="tok-com"># сборка</span>');
    expect(html).toContain('<span class="tok-kw">if</span>');
    expect(html).toContain('<span class="tok-kw">then</span>');
    expect(html).toContain('<span class="tok-kw">fi</span>');
    expect(html).toContain('<span class="tok-var">$HOME</span>');
    expect(html).toContain('<span class="tok-builtin">echo</span>');
    expect(html).toContain('<span class="tok-builtin">npm</span>');
    expect(html).toContain('<span class="tok-str">&quot;a.txt&quot;</span>');
    expect(html).toContain('<span class="tok-op">&amp;&amp;</span>');
  });

  it('SQL: ключевые слова без учёта регистра, строка, число, комментарий', () => {
    const html = highlightCode("SELECT name FROM users WHERE id = 42 AND note = 'it''s' -- коммент", 'sql');
    expect(html).toContain('<span class="tok-kw">SELECT</span>');
    expect(html).toContain('<span class="tok-kw">FROM</span>');
    expect(html).toContain('<span class="tok-kw">WHERE</span>');
    expect(html).toContain('<span class="tok-kw">AND</span>');
    expect(html).toContain('<span class="tok-num">42</span>');
    expect(html).toContain('<span class="tok-str">\'it\'\'s\'</span>');
    expect(html).toContain('<span class="tok-com">-- коммент</span>');
  });
});

describe('highlightCode: Markdown, diff, YAML', () => {
  it('Markdown: заголовок, код-спан, ссылка, жирный, цитата, fence', () => {
    const html = highlightCode('# Заголовок\n\n- **важно** и `код` [сайт](https://e.com)\n> цитата\n```js\nconst x = 1;\n```', 'md');
    expect(html).toContain('<span class="tok-head">#</span>');
    expect(html).toContain('<span class="tok-strong">**важно**</span>');
    expect(html).toContain('<span class="tok-str">`код`</span>');
    expect(html).toContain('<span class="tok-link">[сайт](https://e.com)</span>');
    expect(html).toContain('<span class="tok-quote">&gt; </span>');
    expect(html).toContain('<span class="tok-meta">```js</span>');
  });

  it('diff: добавленные, удалённые строки и заголовки', () => {
    const html = highlightCode('--- a.txt\n+++ b.txt\n@@ -1,2 +1,2 @@\n-old\n+new\n same', 'diff');
    expect(html).toContain('<span class="tok-meta">--- a.txt</span>');
    expect(html).toContain('<span class="tok-meta">@@ -1,2 +1,2 @@</span>');
    expect(html).toContain('<span class="tok-del">-old</span>');
    expect(html).toContain('<span class="tok-ins">+new</span>');
    expect(html).toContain('same');
  });

  it('YAML: ключи, значения, списки и комментарии', () => {
    const html = highlightCode('name: "demo"\ncount: 2\nflags:\n  - true\n  - item # комментарий', 'yaml');
    expect(html).toContain('<span class="tok-key">name</span>');
    expect(html).toContain('<span class="tok-str">&quot;demo&quot;</span>');
    expect(html).toContain('<span class="tok-num">2</span>');
    expect(html).toContain('<span class="tok-bool">true</span>');
    expect(html).toContain('<span class="tok-com"># комментарий</span>');
  });
});

describe('detectLanguage', () => {
  it('распознаёт основные языки по содержимому', () => {
    expect(detectLanguage('const a = 1;\nconsole.log(a);')).toBe('js');
    expect(detectLanguage('interface User { id: number }\nconst u: User = { id: 1 };')).toBe('ts');
    expect(detectLanguage('def add(a, b):\n    return a + b')).toBe('python');
    expect(detectLanguage('{"name": "x", "n": 1}')).toBe('json');
    expect(detectLanguage('<!DOCTYPE html>\n<html><body><div>x</div></body></html>')).toBe('html');
    expect(detectLanguage('<root><item id="1">x</item></root>')).toBe('html');
    expect(detectLanguage('body { color: red; margin: 0; }')).toBe('css');
    expect(detectLanguage('#!/bin/bash\necho "hi"')).toBe('bash');
    expect(detectLanguage('SELECT id FROM users WHERE active = 1;')).toBe('sql');
    expect(detectLanguage('# Заголовок\n\n- пункт\n- **жирный**')).toBe('markdown');
    expect(detectLanguage('@@ -1,2 +1,2 @@\n-old\n+new')).toBe('diff');
    expect(detectLanguage('name: demo\ncount: 2\nenabled: true')).toBe('yaml');
  });

  it('распознаёт shebang python/node', () => {
    expect(detectLanguage('#!/usr/bin/env python3\nprint(1)')).toBe('python');
    expect(detectLanguage('#!/usr/bin/env node\nconsole.log(1)')).toBe('js');
  });

  it('возвращает пустую строку для пустого/неопределимого текста', () => {
    expect(detectLanguage('')).toBe('');
    expect(detectLanguage('   \n  ')).toBe('');
    expect(detectLanguage('Просто текст без кода')).toBe('');
  });

  it('определённый язык поддерживается подсветкой', () => {
    for (const sample of [
      'const x = 1;',
      'def f():\n    pass',
      '{"a": 1}',
      '<div>x</div>',
      'SELECT * FROM t;',
      'a: 1\nb: 2',
    ]) {
      const lang = detectLanguage(sample);
      expect(lang).not.toBe('');
      expect(supportsHighlight(lang)).toBe(true);
    }
  });
});
