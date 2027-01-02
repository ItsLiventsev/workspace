import { describe, expect, it } from 'vitest';
import { evaluateCondition, executeQuery, parseQuery, runQuery } from './query';
import type { Page } from './types';

const mk = (
  id: string,
  title: string,
  tags: string[],
  texts: string[],
  properties?: Record<string, string>,
): Page => ({
  id,
  title,
  tags,
  blocks: texts.map((text, i) => ({ id: `${id}-b${i}`, type: 'p', text })),
  ...(properties ? { properties } : {}),
});

const pages: Page[] = [
  mk('a', 'Сеть дома', ['сеть', 'учёба'], ['как настроить роутер и сеть'], {
    status: 'done',
    priority: '2',
    due: '2025-01-10',
  }),
  mk('b', 'Рецепт пирога', ['кухня'], ['мука, масло, яблоки', 'выпекать сорок минут'], {
    status: 'open',
    priority: '10',
    due: '2025-03-01',
  }),
  mk('c', 'Планы', ['работа', 'сеть'], ['отчёт по проекту сети'], {
    status: 'open',
    priority: '5',
  }),
  mk('d', 'Без свойств', [], ['просто текст без тегов']),
];

describe('parseQuery: разбор DSL', () => {
  it('разбирает полный запрос LIST FROM #тег WHERE ... SORT ... LIMIT', () => {
    const res = parseQuery(
      'LIST FROM #сеть WHERE text CONTAINS "роутер" AND prop.status = done SORT prop.priority DESC LIMIT 5',
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.ast.tags).toEqual(['сеть']);
    expect(res.ast.limit).toBe(5);
    expect(res.ast.sort).toEqual([
      { field: { kind: 'prop', key: 'priority' }, direction: 'desc' },
    ]);
    expect(res.ast.where?.type).toBe('and');
  });

  it('поддерживает ORDER BY как синоним SORT и несколько полей сортировки', () => {
    const res = parseQuery('LIST FROM #сеть ORDER BY prop.status ASC, title DESC');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.ast.sort).toHaveLength(2);
    expect(res.ast.sort[0].field).toEqual({ kind: 'prop', key: 'status' });
    expect(res.ast.sort[0].direction).toBe('asc');
    expect(res.ast.sort[1].field).toEqual({ kind: 'title' });
    expect(res.ast.sort[1].direction).toBe('desc');
  });

  it('поддерживает FROM ALL, несколько тегов через запятую и отсутствие FROM', () => {
    expect(parseQuery('LIST FROM ALL')).toEqual({
      ok: true,
      ast: { tags: [], sort: [] },
    });
    const multi = parseQuery('LIST FROM #сеть, #учёба');
    expect(multi.ok).toBe(true);
    if (multi.ok) expect(multi.ast.tags).toEqual(['сеть', 'учёба']);
    expect(parseQuery('LIST').ok).toBe(true);
  });

  it('клаузы WHERE / SORT / LIMIT допускаются в разном порядке', () => {
    const res = parseQuery('LIST FROM #сеть LIMIT 2 SORT title WHERE status = open');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.ast.limit).toBe(2);
    expect(res.ast.tags).toEqual(['сеть']);
    expect(res.ast.where).toBeDefined();
  });

  it('разбирает скобки, OR и NOT', () => {
    const res = parseQuery('LIST WHERE (status = open OR status = done) AND NOT priority > 7');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.ast.where?.type).toBe('and');
    if (res.ast.where?.type === 'and') {
      expect(res.ast.where.left.type).toBe('or');
      expect(res.ast.where.right.type).toBe('not');
    }
  });

  it('разбирает даты, числа, булевы значения и строки в кавычках', () => {
    const res = parseQuery(
      'LIST WHERE due < 2025-02-01 AND priority >= 5 AND title CONTAINS \'пирог\' AND flag = true',
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const where = res.ast.where;
    expect(where?.type).toBe('and');
  });

  it('возвращает понятную ошибку для запроса без LIST', () => {
    const res = parseQuery('FROM #сеть');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('LIST');
      expect(res.error).toContain('позиции 0');
    }
  });

  it('возвращает ошибку для пустого запроса', () => {
    const res = parseQuery('   ');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('Пустой запрос');
  });

  it('возвращает ошибку для незакрытой кавычки', () => {
    const res = parseQuery('LIST WHERE text CONTAINS "мука');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('Незакрытая кавычка');
  });

  it('возвращает ошибку для неизвестного оператора и отсутствующего значения', () => {
    const op = parseQuery('LIST WHERE status ~ open');
    expect(op.ok).toBe(false);
    if (!op.ok) expect(op.error).toContain('Неожиданный символ «~»');

    const op2 = parseQuery('LIST WHERE status <> open');
    expect(op2.ok).toBe(false);
    if (!op2.ok) expect(op2.error).toContain('оператор');

    const noValue = parseQuery('LIST WHERE status =');
    expect(noValue.ok).toBe(false);
    if (!noValue.ok) expect(noValue.error).toContain('Ожидалось значение');
  });

  it('возвращает ошибку для некорректного LIMIT и лишнего текста', () => {
    const badLimit = parseQuery('LIST LIMIT abc');
    expect(badLimit.ok).toBe(false);
    if (!badLimit.ok) expect(badLimit.error).toContain('LIMIT');

    const extra = parseQuery('LIST FROM #сеть лишнее');
    expect(extra.ok).toBe(false);
    if (!extra.ok) expect(extra.error).toContain('Лишний текст');
  });

  it('возвращает ошибку для некорректной даты и незакрытой скобки', () => {
    const badDate = parseQuery('LIST WHERE due < 2025-13-45');
    expect(badDate.ok).toBe(false);
    if (!badDate.ok) expect(badDate.error).toContain('Некорректная дата');

    const badParen = parseQuery('LIST WHERE (status = open');
    expect(badParen.ok).toBe(false);
    if (!badParen.ok) expect(badParen.error).toContain('скобка');
  });

  it('не использует eval: опасный ввод трактуется как ошибка или строковое значение', () => {
    const res = parseQuery('LIST WHERE title = "__import__(\'os\').system(\'id\')"');
    expect(res.ok).toBe(true);
    const exec = runQuery('LIST WHERE title = "__import__(\'os\').system(\'id\')"', pages);
    expect(exec.ok).toBe(true);
    if (exec.ok) expect(exec.result.rows).toHaveLength(0);
  });
});

describe('executeQuery: выполнение по страницам', () => {
  it('фильтрует по тегу из FROM (включая инлайн-теги)', () => {
    const res = runQuery('LIST FROM #сеть', pages);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.result.rows.map((r) => r.page.id)).toEqual(['a', 'c']);
    expect(res.result.total).toBe(2);
    expect(res.result.limited).toBe(false);
  });

  it('требует наличия всех тегов из FROM', () => {
    const res = runQuery('LIST FROM #сеть, #учёба', pages);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.result.rows.map((r) => r.page.id)).toEqual(['a']);
  });

  it('WHERE text CONTAINS ищет подстроку без учёта регистра', () => {
    const res = runQuery('LIST WHERE text CONTAINS "МУКА"', pages);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.result.rows.map((r) => r.page.id)).toEqual(['b']);
  });

  it('сравнивает свойства по равенству и неравенству', () => {
    const open = runQuery('LIST WHERE prop.status = open', pages);
    expect(open.ok).toBe(true);
    if (open.ok) expect(open.result.rows.map((r) => r.page.id)).toEqual(['b', 'c']);

    const notDone = runQuery('LIST WHERE prop.status != done', pages);
    expect(notDone.ok).toBe(true);
    if (notDone.ok) expect(notDone.result.rows.map((r) => r.page.id)).toEqual(['b', 'c', 'd']);
  });

  it('сравнивает числа числово, а не как строки', () => {
    const res = runQuery('LIST WHERE priority > 5', pages);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // 10 > 5, хотя строковое "10" < "5".
    expect(res.result.rows.map((r) => r.page.id)).toEqual(['b']);
  });

  it('сравнивает даты как календарные значения', () => {
    const res = runQuery('LIST WHERE due < 2025-02-01', pages);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.result.rows.map((r) => r.page.id)).toEqual(['a']);
  });

  it('поддерживает OR, AND и NOT с приоритетами', () => {
    const res = runQuery('LIST WHERE status = open OR status = done AND priority > 7', pages);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // AND выше OR: status=open ИЛИ (status=done И priority>7).
    expect(res.result.rows.map((r) => r.page.id)).toEqual(['b', 'c']);

    const notRes = runQuery('LIST WHERE NOT prop.status = open', pages);
    expect(notRes.ok).toBe(true);
    if (notRes.ok) expect(notRes.result.rows.map((r) => r.page.id)).toEqual(['a', 'd']);
  });

  it('поддерживает сравнение поля tags', () => {
    const eq = runQuery('LIST WHERE tags = кухня', pages);
    expect(eq.ok).toBe(true);
    if (eq.ok) expect(eq.result.rows.map((r) => r.page.id)).toEqual(['b']);

    const contains = runQuery('LIST WHERE tags CONTAINS рабо', pages);
    expect(contains.ok).toBe(true);
    if (contains.ok) expect(contains.result.rows.map((r) => r.page.id)).toEqual(['c']);
  });

  it('сортирует по числовому свойству ASC и DESC', () => {
    const asc = runQuery('LIST WHERE status = open SORT prop.priority ASC', pages);
    expect(asc.ok).toBe(true);
    if (asc.ok) expect(asc.result.rows.map((r) => r.page.id)).toEqual(['c', 'b']);

    const desc = runQuery('LIST WHERE status = open SORT priority DESC', pages);
    expect(desc.ok).toBe(true);
    if (desc.ok) expect(desc.result.rows.map((r) => r.page.id)).toEqual(['b', 'c']);
  });

  it('сортирует по дате и заголовку, пустые значения в конце', () => {
    const dates = runQuery('LIST WHERE status = open SORT due ASC', pages);
    expect(dates.ok).toBe(true);
    if (!dates.ok) return;
    // У c нет due — она последняя.
    expect(dates.result.rows.map((r) => r.page.id)).toEqual(['b', 'c']);

    const byTitle = runQuery('LIST SORT title ASC', pages);
    expect(byTitle.ok).toBe(true);
    if (byTitle.ok) {
      expect(byTitle.result.rows.map((r) => r.page.title)).toEqual([
        'Без свойств',
        'Планы',
        'Рецепт пирога',
        'Сеть дома',
      ]);
    }
  });

  it('применяет LIMIT, сохраняя total как число совпадений до ограничения', () => {
    const res = runQuery('LIST FROM #сеть SORT title ASC LIMIT 1', pages);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.result.rows).toHaveLength(1);
    expect(res.result.rows[0].page.id).toBe('c');
    expect(res.result.total).toBe(2);
    expect(res.result.limited).toBe(true);
  });

  it('возвращает колонки и строки с заголовком, тегами и свойствами', () => {
    const res = runQuery(
      'LIST FROM #сеть WHERE priority >= 2 SORT priority ASC',
      pages,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.result.columns).toEqual([
      { key: 'title', label: 'Заголовок', type: 'text' },
      { key: 'tags', label: 'Теги', type: 'list' },
      { key: 'prop.priority', label: 'priority', type: 'number' },
    ]);
    expect(res.result.rows).toHaveLength(2);
    const first = res.result.rows[0];
    expect(first.page.id).toBe('a');
    expect(first.cells).toEqual({
      title: 'Сеть дома',
      tags: 'сеть, учёба',
      'prop.priority': '2',
    });
  });

  it('колонка даты определяется по сравнению с датой', () => {
    const res = runQuery('LIST WHERE due <= 2025-12-31 SORT due ASC', pages);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const col = res.result.columns.find((c) => c.key === 'prop.due');
    expect(col?.type).toBe('date');
    expect(res.result.rows.map((r) => r.cells['prop.due'])).toEqual(['2025-01-10', '2025-03-01']);
  });

  it('executeQuery работает с готовым AST', () => {
    const parsed = parseQuery('LIST FROM #кухня');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const result = executeQuery(parsed.ast, pages);
    expect(result.rows.map((r) => r.page.id)).toEqual(['b']);
  });

  it('пустой список страниц и пустой результат не ломают выполнение', () => {
    const empty = runQuery('LIST FROM #сеть', []);
    expect(empty.ok).toBe(true);
    if (empty.ok) {
      expect(empty.result.rows).toEqual([]);
      expect(empty.result.total).toBe(0);
    }
    const none = runQuery('LIST WHERE status = missing', pages);
    expect(none.ok).toBe(true);
    if (none.ok) expect(none.result.rows).toEqual([]);
  });

  it('evaluateCondition экспортирована и проверяет условие напрямую', () => {
    const parsed = parseQuery('LIST WHERE text CONTAINS роутер');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || !parsed.ast.where) return;
    expect(evaluateCondition(pages[0], parsed.ast.where)).toBe(true);
    expect(evaluateCondition(pages[1], parsed.ast.where)).toBe(false);
  });

  it('runQuery возвращает ошибку парсинга в ok:false', () => {
    const res = runQuery('LIST WHERE', pages);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.length).toBeGreaterThan(0);
  });
});
