import { describe, expect, it } from 'vitest';
import { parseMermaid, renderMermaidSvg } from './mermaid';
import type { MermaidEdge, MermaidGraph } from './mermaid';

/** Разбирает исходник и падает с понятной ошибкой, если получен null. */
function parseOk(src: string): MermaidGraph {
  const g = parseMermaid(src);
  if (!g) throw new Error(`Ожидался разобранный граф для:\n${src}`);
  return g;
}

/** Ищет связь по паре узлов. */
function edgeOf(g: MermaidGraph, from: string, to: string): MermaidEdge {
  const e = g.edges.find((x) => x.from === from && x.to === to);
  if (!e) throw new Error(`Не найдена связь ${from} -> ${to}`);
  return e;
}

/** Извлекает координаты левого верхнего угла прямоугольного узла из SVG. */
function nodeXY(svg: string, id: string): { x: number; y: number } {
  const re = new RegExp(
    `data-node-id="${id}">[\\s\\S]*?<rect class="mermaid__shape" x="([^"]+)" y="([^"]+)"`,
  );
  const m = re.exec(svg);
  if (!m) throw new Error(`Не найден прямоугольный узел ${id}`);
  return { x: Number(m[1]), y: Number(m[2]) };
}

/** Число вхождений подстроки. */
function count(svg: string, part: string): number {
  return svg.split(part).length - 1;
}

describe('parseMermaid — заголовок и направление', () => {
  it('разбирает graph TD', () => {
    const g = parseOk('graph TD\n  A --> B');
    expect(g.dir).toBe('TD');
    expect(g.nodes).toHaveLength(2);
  });

  it('разбирает flowchart LR', () => {
    expect(parseOk('flowchart LR\n  A --> B').dir).toBe('LR');
  });

  it('нормализует TB в TD', () => {
    expect(parseOk('graph TB\n  A --> B').dir).toBe('TD');
    expect(parseOk('flowchart tb\n  A --> B').dir).toBe('TD');
  });

  it('поддерживает RL и BT, регистр не важен', () => {
    expect(parseOk('graph RL\n  A --> B').dir).toBe('RL');
    expect(parseOk('GRAPH bt\n  A --> B').dir).toBe('BT');
    expect(parseOk('Flowchart Td\n  A --> B').dir).toBe('TD');
  });

  it('возвращает null без заголовка', () => {
    expect(parseMermaid('A --> B')).toBeNull();
    expect(parseMermaid('  A[Раз] --> B[Два]\n  B --> C')).toBeNull();
  });

  it('возвращает null для пустого исходника и одних комментариев', () => {
    expect(parseMermaid('')).toBeNull();
    expect(parseMermaid('   \n\n\t')).toBeNull();
    expect(parseMermaid('%% комментарий\n%% ещё один')).toBeNull();
  });

  it('возвращает null для неизвестного направления', () => {
    expect(parseMermaid('graph XX\n  A --> B')).toBeNull();
    expect(parseMermaid('flowchart ZZ\n  A --> B')).toBeNull();
  });

  it('возвращает null, если заголовок есть, а узлов нет', () => {
    expect(parseMermaid('graph TD')).toBeNull();
    expect(parseMermaid('flowchart LR\n  %% пусто\n  classDef red fill:#f00')).toBeNull();
  });

  it('пропускает комментарии до заголовка', () => {
    const g = parseOk('%%{init: {}}%%\n%% шапка\ngraph LR\n  A --> B');
    expect(g.dir).toBe('LR');
  });

  it('разбирает операторы в строке заголовка через ;', () => {
    const g = parseOk('graph TD; A-->B; B-->C');
    expect(g.nodes.map((n) => n.id)).toEqual(['A', 'B', 'C']);
    expect(g.edges).toHaveLength(2);
  });
});

describe('parseMermaid — узлы и формы', () => {
  it('распознаёт все четыре формы узла', () => {
    const g = parseOk(
      [
        'graph TD',
        '  A[Прямоугольник] --> B(Скруглённый)',
        '  B --> C([Стадион])',
        '  C --> D{Ромб}',
      ].join('\n'),
    );
    const byId = new Map(g.nodes.map((n) => [n.id, n]));
    expect(byId.get('A')).toEqual({ id: 'A', label: 'Прямоугольник', shape: 'rect' });
    expect(byId.get('B')).toEqual({ id: 'B', label: 'Скруглённый', shape: 'round' });
    expect(byId.get('C')).toEqual({ id: 'C', label: 'Стадион', shape: 'stadium' });
    expect(byId.get('D')).toEqual({ id: 'D', label: 'Ромб', shape: 'diamond' });
  });

  it('голые ссылки получают подпись, равную id, и форму rect', () => {
    const g = parseOk('graph TD\n  A --> B --> C');
    expect(g.nodes.map((n) => n.label)).toEqual(['A', 'B', 'C']);
    expect(g.nodes.every((n) => n.shape === 'rect')).toBe(true);
  });

  it('допускает кириллицу, цифры и подчёркивание в id', () => {
    const g = parseOk('graph TD\n  Шаг_1 --> Шаг2');
    expect(g.nodes.map((n) => n.id)).toEqual(['Шаг_1', 'Шаг2']);
  });

  it('снимает кавычки вокруг подписи', () => {
    const g = parseOk('graph TD\n  A["Текст в кавычках"] --> B');
    expect(g.nodes[0].label).toBe('Текст в кавычках');
  });

  it('при повторных ссылках с разными подписями побеждает первая', () => {
    const g = parseOk('graph TD\n  A{Первый} --> B(Второй)\n  A[Другой] --> B[Другая]');
    expect(g.nodes).toHaveLength(2);
    const a = g.nodes.find((n) => n.id === 'A');
    const b = g.nodes.find((n) => n.id === 'B');
    expect(a?.label).toBe('Первый');
    expect(a?.shape).toBe('diamond');
    expect(b?.label).toBe('Второй');
    expect(b?.shape).toBe('round');
  });

  it('явная подпись после голой ссылки применяется', () => {
    const g = parseOk('graph TD\n  A --> B[Текст]');
    const b = g.nodes.find((n) => n.id === 'B');
    expect(b?.label).toBe('Текст');
  });

  it('первое появление узла определяет порядок в списке', () => {
    const g = parseOk('graph TD\n  B --> A\n  C --> B');
    expect(g.nodes.map((n) => n.id)).toEqual(['B', 'A', 'C']);
  });
});

describe('parseMermaid — связи и подписи', () => {
  it('различает -->, --- и -.->', () => {
    const g = parseOk(
      ['graph LR', '  A --> B', '  B --- C', '  C -.-> D'].join('\n'),
    );
    expect(g.edges).toHaveLength(3);
    expect(edgeOf(g, 'A', 'B')).toEqual({ from: 'A', to: 'B', label: '', dashed: false });
    expect(edgeOf(g, 'B', 'C')).toEqual({ from: 'B', to: 'C', label: '', dashed: false });
    expect(edgeOf(g, 'C', 'D')).toEqual({ from: 'C', to: 'D', label: '', dashed: true });
  });

  it('разбирает подписи -->|да| и -- нет -->', () => {
    const g = parseOk(['graph TD', '  A -->|да| B', '  A -- нет --> C'].join('\n'));
    expect(edgeOf(g, 'A', 'B').label).toBe('да');
    expect(edgeOf(g, 'A', 'B').dashed).toBe(false);
    expect(edgeOf(g, 'A', 'C').label).toBe('нет');
    expect(edgeOf(g, 'A', 'C').dashed).toBe(false);
  });

  it('разбирает пунктирную связь с подписью -. текст .->', () => {
    const g = parseOk('graph TD\n  A -. подпись .-> B');
    expect(g.edges).toHaveLength(1);
    expect(edgeOf(g, 'A', 'B')).toEqual({ from: 'A', to: 'B', label: 'подпись', dashed: true });
  });

  it('разбирает подпись после пунктирной стрелки -.->|текст|', () => {
    const g = parseOk('graph TD\n  A -.->|пунктир| B');
    expect(edgeOf(g, 'A', 'B').label).toBe('пунктир');
    expect(edgeOf(g, 'A', 'B').dashed).toBe(true);
  });

  it('разбирает цепочку A --> B --> C в две связи', () => {
    const g = parseOk('graph TD\n  A --> B --> C');
    expect(g.nodes.map((n) => n.id)).toEqual(['A', 'B', 'C']);
    expect(g.edges).toHaveLength(2);
    expect(g.edges[0]).toMatchObject({ from: 'A', to: 'B' });
    expect(g.edges[1]).toMatchObject({ from: 'B', to: 'C' });
  });

  it('разбирает длинную цепочку с формами и подписями', () => {
    const g = parseOk('graph LR\n  A[Старт] --> B{Проверка?} -- да --> C([Готово]) --> D');
    expect(g.nodes).toHaveLength(4);
    expect(g.edges).toHaveLength(3);
    expect(edgeOf(g, 'B', 'C')).toMatchObject({ label: 'да', dashed: false });
  });

  it('подписи могут содержать пробелы, кириллицу и знаки препинания', () => {
    const g = parseOk('graph TD\n  A -- сначала подумать --> B\n  B -->|ну, поехали!| C');
    expect(edgeOf(g, 'A', 'B').label).toBe('сначала подумать');
    expect(edgeOf(g, 'B', 'C').label).toBe('ну, поехали!');
  });

  it('допускает несколько операторов в одной строке через ;', () => {
    const g = parseOk('graph TD;\n  A --> B; B --> C; A --> C');
    expect(g.nodes).toHaveLength(3);
    expect(g.edges).toHaveLength(3);
  });

  it('не разрывает подпись узла, содержащую точку с запятой', () => {
    const g = parseOk('graph TD\n  A[Раз; два] --> B[Три]');
    expect(g.nodes.map((n) => n.label)).toEqual(['Раз; два', 'Три']);
    expect(g.edges).toHaveLength(1);
  });

  it('поддерживает самосвязь A --> A', () => {
    const g = parseOk('graph TD\n  A --> A');
    expect(g.nodes).toHaveLength(1);
    expect(g.edges).toHaveLength(1);
    expect(g.edges[0]).toMatchObject({ from: 'A', to: 'A' });
  });

  it('цикл A --> B --> A разбирается без зависаний', () => {
    const g = parseOk('graph TD\n  A --> B\n  B --> A');
    expect(g.nodes).toHaveLength(2);
    expect(g.edges).toHaveLength(2);
  });
});

describe('parseMermaid — пропуск служебных и непонятных строк', () => {
  it('пропускает комментарии, classDef, class, style, linkStyle, click, subgraph/end', () => {
    const g = parseOk(
      [
        '%% Диаграмма процесса',
        'graph TD',
        '  subgraph Группа',
        '    A[Один] --> B[Два]',
        '  end',
        '  classDef red fill:#f00,color:#fff',
        '  class A red',
        '  style B fill:#0f0',
        '  linkStyle 0 stroke:#00f',
        '  click A callback',
        '  direction LR',
      ].join('\n'),
    );
    expect(g.nodes.map((n) => n.id)).toEqual(['A', 'B']);
    expect(g.edges).toHaveLength(1);
  });

  it('пропускает непонятные строки, но разбирает корректные', () => {
    const g = parseOk(
      [
        'graph TD',
        '  это не строка диаграммы ???',
        '  A[Раз] --> B[Два]',
        '  @@@ мусор',
        '  C -->',
        '  B --> C',
        '  A[Незакрытая --> D',
      ].join('\n'),
    );
    expect(g.nodes.map((n) => n.id)).toEqual(['A', 'B', 'C']);
    expect(g.nodes.find((n) => n.id === 'A')?.label).toBe('Раз');
    expect(edgeOf(g, 'A', 'B').label).toBe('');
    expect(g.edges).toHaveLength(2);
    expect(g.edges.map((e) => `${e.from}${e.to}`)).toEqual(['AB', 'BC']);
  });

  it('возвращает null, если корректных строк нет', () => {
    expect(parseMermaid('graph TD\n  ???\n  @@@\n  A -->')).toBeNull();
  });

  it('ограничивает число узлов двумястами', () => {
    const lines = ['graph TD'];
    for (let i = 0; i < 260; i++) lines.push(`  N${i}[Узел ${i}] --> N${i + 1}[Узел ${i + 1}]`);
    const g = parseOk(lines.join('\n'));
    expect(g.nodes).toHaveLength(200);
    expect(g.nodes[0].id).toBe('N0');
    expect(g.nodes[199].id).toBe('N199');
    expect(g.edges.length).toBeLessThanOrEqual(199);
  });
});

describe('renderMermaidSvg — общие свойства', () => {
  it('возвращает пустую строку для некорректного исходника', () => {
    expect(renderMermaidSvg('')).toBe('');
    expect(renderMermaidSvg('просто текст')).toBe('');
    expect(renderMermaidSvg('A --> B')).toBe('');
    expect(renderMermaidSvg('graph XX\n A --> B')).toBe('');
    expect(renderMermaidSvg('graph TD')).toBe('');
  });

  it('содержит корневой svg с классом, viewBox и подписью', () => {
    const svg = renderMermaidSvg('graph TD\n  A --> B');
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('class="mermaid__svg"');
    expect(svg).toMatch(/viewBox="0 0 [\d.]+ [\d.]+"/);
    expect(svg).toContain('role="img"');
    expect(svg).toContain('aria-label="Диаграмма"');
    expect(svg.endsWith('</svg>')).toBe(true);
  });

  it('рисует по группе на каждый узел с data-node-id', () => {
    const src = 'graph TD\n  A[Старт] --> B{Проверка}\n  B --> C[Готово]';
    const g = parseOk(src);
    const svg = renderMermaidSvg(src);
    expect(g.nodes).toHaveLength(3);
    expect(count(svg, 'class="mermaid__node"')).toBe(3);
    for (const n of g.nodes) expect(svg).toContain(`data-node-id="${n.id}"`);
    expect(svg).toContain('>Старт</text>');
    expect(svg).toContain('>Проверка</text>');
    expect(svg).toContain('>Готово</text>');
  });

  it('выбирает форму фигуры по типу узла', () => {
    const svg = renderMermaidSvg(
      'graph TD\n  A[Прямоугольник] --> B(Скруглённый) --> C([Стадион]) --> D{Ромб}',
    );
    expect(count(svg, 'class="mermaid__shape"')).toBe(4);
    expect(count(svg, '<polygon class="mermaid__shape"')).toBe(1);
    expect(count(svg, '<rect class="mermaid__shape"')).toBe(3);
    expect(svg).toContain('rx="4"');
    expect(svg).toContain('rx="12"');
    expect(svg).toContain('rx="18"'); // половина высоты 36 — форма «стадион»
  });

  it('экранирует спецсимволы XML в подписях', () => {
    const svg = renderMermaidSvg('graph TD\n  A[1 < 2 & "кавычки" \'апостроф\'] --> B[Конец]');
    expect(svg).toContain('&lt;');
    expect(svg).toContain('&amp;');
    expect(svg).toContain('&quot;');
    expect(svg).toContain('&#39;');
    expect(svg).toContain('1 &lt; 2 &amp; &quot;кавычки&quot; &#39;апостроф&#39;');
    expect(svg).not.toContain('1 < 2');
  });

  it('рисует по пути на каждую связь с data-edge-from/to', () => {
    const src = 'graph TD\n  A --> B\n  B --> C\n  A --> C';
    const g = parseOk(src);
    const svg = renderMermaidSvg(src);
    expect(count(svg, 'class="mermaid__edge"')).toBe(g.edges.length);
    expect(count(svg, 'data-edge-from="A"')).toBe(2);
    expect(svg).toContain('data-edge-from="B" data-edge-to="C"');
    expect(svg).toContain('marker-end="url(#mermaid-arrow)"');
  });

  it('пунктирная связь получает stroke-dasharray, сплошная — нет', () => {
    const svg = renderMermaidSvg('graph TD\n  A --> B\n  B -.-> C\n  C --- D');
    expect(count(svg, 'stroke-dasharray="5 4"')).toBe(1);
    const dashedPath = svg.split('\n').find((l) => l.includes('data-edge-from="B"'));
    expect(dashedPath).toContain('stroke-dasharray="5 4"');
    const solidPath = svg.split('\n').find((l) => l.includes('data-edge-from="A"'));
    expect(solidPath).not.toContain('stroke-dasharray');
  });

  it('рисует подпись связи, только если она не пустая', () => {
    const svg = renderMermaidSvg('graph TD\n  A -->|да| B\n  B -- нет --> C\n  C --> D');
    expect(count(svg, 'class="mermaid__edge-label"')).toBe(2);
    expect(svg).toContain('>да</text>');
    expect(svg).toContain('>нет</text>');
  });

  it('объявляет маркер-стрелку', () => {
    const svg = renderMermaidSvg('graph TD\n  A --> B');
    expect(svg).toContain('id="mermaid-arrow"');
    expect(svg).toContain('viewBox="0 0 10 10"');
    expect(svg).toContain('refX="9"');
    expect(svg).toContain('markerWidth="7"');
    expect(svg).toContain('orient="auto-start-reverse"');
    expect(svg).toContain('class="mermaid__arrowhead"');
    expect(svg).toContain('d="M 0 0 L 10 5 L 0 10 z"');
  });

  it('вывод детерминирован', () => {
    const src = 'graph LR\n  A[Один] --> B{Два} -->|три| C([Четыре])\n  A -.-> C';
    expect(renderMermaidSvg(src)).toBe(renderMermaidSvg(src));
  });

  it('обрезает длинную подпись до 28 символов с многоточием', () => {
    const long = 'Очень длинная подпись узла для проверки обрезки текста';
    expect(long.length).toBeGreaterThan(28);
    const svg = renderMermaidSvg(`graph TD\n  A[${long}] --> B[Коротко]`);
    expect(svg).toContain('…');
    expect(svg).not.toContain(long);
    expect(svg).toContain(`${long.slice(0, 27)}…</text>`);
    expect(svg).toContain('>Коротко</text>');
  });
});

describe('renderMermaidSvg — раскладка', () => {
  it('TD: слой растёт сверху вниз (y растёт)', () => {
    const svg = renderMermaidSvg('graph TD\n  A[Первый] --> B[Второй]');
    const a = nodeXY(svg, 'A');
    const b = nodeXY(svg, 'B');
    expect(b.y).toBeGreaterThan(a.y);
  });

  it('TD: узлы одного слоя не накладываются и идут в порядке появления', () => {
    const svg = renderMermaidSvg('graph TD\n  A[Первый] --> B[Второй]\n  A --> C[Третий]');
    const a = nodeXY(svg, 'A');
    const b = nodeXY(svg, 'B');
    const c = nodeXY(svg, 'C');
    expect(b.y).toBeGreaterThan(a.y);
    expect(c.y).toBe(b.y);
    expect(c.x).toBeGreaterThan(b.x);
    // Зазор 24 px: правый край B левее левого края C.
    const rectB = /data-node-id="B">[\s\S]*?<rect class="mermaid__shape" x="([^"]+)" y="[^"]+" width="([^"]+)"/.exec(svg);
    expect(rectB).not.toBeNull();
    expect(c.x - (Number(rectB![1]) + Number(rectB![2]))).toBeGreaterThanOrEqual(24);
  });

  it('LR: слой растёт слева направо (x растёт)', () => {
    const svg = renderMermaidSvg('graph LR\n  A[Первый] --> B[Второй]\n  B --> C[Третий]');
    const a = nodeXY(svg, 'A');
    const b = nodeXY(svg, 'B');
    const c = nodeXY(svg, 'C');
    expect(b.x).toBeGreaterThan(a.x);
    expect(c.x).toBeGreaterThan(b.x);
  });

  it('RL: слой растёт справа налево (x убывает)', () => {
    const svg = renderMermaidSvg('graph RL\n  A[Первый] --> B[Второй]');
    const a = nodeXY(svg, 'A');
    const b = nodeXY(svg, 'B');
    expect(b.x).toBeLessThan(a.x);
  });

  it('BT: слой растёт снизу вверх (y убывает)', () => {
    const svg = renderMermaidSvg('graph BT\n  A[Первый] --> B[Второй]');
    const a = nodeXY(svg, 'A');
    const b = nodeXY(svg, 'B');
    expect(b.y).toBeLessThan(a.y);
  });

  it('цикл A --> B --> A рисуется с двумя связями и не зависает', () => {
    const svg = renderMermaidSvg('graph TD\n  A --> B\n  B --> A');
    expect(svg).not.toBe('');
    expect(svg).toMatch(/viewBox="0 0 [\d.]+ [\d.]+"/);
    expect(count(svg, 'class="mermaid__edge"')).toBe(2);
    expect(count(svg, 'class="mermaid__node"')).toBe(2);
    expect(svg).toContain('data-edge-from="A" data-edge-to="B"');
    expect(svg).toContain('data-edge-from="B" data-edge-to="A"');
  });

  it('цикл с корневым узлом: все узлы в пределах диаграммы', () => {
    const svg = renderMermaidSvg('graph TD\n  R[Старт] --> A\n  A --> B\n  B --> A');
    expect(count(svg, 'class="mermaid__node"')).toBe(3);
    expect(count(svg, 'class="mermaid__edge"')).toBe(3);
    expect(nodeXY(svg, 'R').y).toBeLessThan(nodeXY(svg, 'A').y);
    expect(svg).not.toContain('NaN');
  });

  it('самосвязь не даёт NaN и координаты остаются числами', () => {
    const svg = renderMermaidSvg('graph TD\n  A[Один] --> A');
    expect(svg).not.toContain('NaN');
    expect(svg).not.toContain('Infinity');
    expect(count(svg, 'class="mermaid__edge"')).toBe(1);
  });

  it('координаты концов связей выходят из узлов наружу, а не из центров', () => {
    const svg = renderMermaidSvg('graph LR\n  A[Первый] --> B[Второй]');
    const m = /<path class="mermaid__edge"[^>]* d="M ([\d.-]+) ([\d.-]+) L ([\d.-]+) ([\d.-]+)"/.exec(svg);
    expect(m).not.toBeNull();
    const x1 = Number(m![1]);
    const x2 = Number(m![3]);
    const a = nodeXY(svg, 'A');
    const b = nodeXY(svg, 'B');
    const rectA = /data-node-id="A">[\s\S]*?<rect class="mermaid__shape" x="([^"]+)" y="[^"]+" width="([^"]+)"/.exec(svg);
    expect(rectA).not.toBeNull();
    const aRight = Number(rectA![1]) + Number(rectA![2]);
    expect(x1).toBeCloseTo(aRight, 0);
    // Стрелка заканчивается на левой границе целевого узла, а не в его центре.
    expect(x2).toBeCloseTo(b.x, 0);
    expect(x2).toBeGreaterThan(a.x);
  });

  it('диаграмма с двумястами узлами рендерится целиком', () => {
    const lines = ['graph TD'];
    for (let i = 0; i < 199; i++) lines.push(`  N${i}[Узел ${i}] --> N${i + 1}[Узел ${i + 1}]`);
    const svg = renderMermaidSvg(lines.join('\n'));
    expect(count(svg, 'class="mermaid__node"')).toBe(200);
    expect(count(svg, 'class="mermaid__edge"')).toBe(199);
  });
});
