import { describe, expect, it } from 'vitest';
import {
  applyPatch,
  approveReview,
  changedRanges,
  createReviewDraft,
  diffLines,
  diffStats,
  generatePatch,
  listReviewDrafts,
  threeWayMerge,
  parseDrafts,
  rejectReview,
  reviewDiff,
  serializeDrafts,
} from './threeWayMerge';

describe('threeWayMerge: diff и патчи', () => {
  it('diffLines находит общие, удалённые и добавленные строки', () => {
    const ops = diffLines('a\nb\nc', 'a\nx\nc');
    const types = ops.map((o) => `${o.type}:${o.line}`);
    expect(types).toContain('equal:a');
    expect(types).toContain('delete:b');
    expect(types).toContain('insert:x');
    expect(types).toContain('equal:c');
  });

  it('дифф одинаковых текстов — только equal', () => {
    const ops = diffLines('один\nдва', 'один\nдва');
    expect(ops.every((o) => o.type === 'equal')).toBe(true);
  });

  it('changedRanges указывает изменённые диапазоны нового текста', () => {
    const ranges = changedRanges('a\nb\nc', 'a\nX\ny\nc');
    expect(ranges).toEqual([{ start: 1, end: 3, lines: ['X', 'y'] }]);
  });

  it('generatePatch/applyPatch — roundtrip и только изменённые диапазоны', () => {
    const base = '1\n2\n3\n4\n5';
    const next = '1\n2\nтри\n4\n5\n6';
    const patch = generatePatch(base, next);
    // Два отдельных ханка: замена «3» → «три» и вставка «6» в конец.
    expect(patch.hunks.length).toBe(2);
    expect(patch.hunks[0].lines).toEqual(['три']);
    expect(patch.hunks[1].lines).toEqual(['6']);
    expect(applyPatch(base, patch)).toBe(next);
  });

  it('diffStats считает добавленные и удалённые строки', () => {
    expect(diffStats('a\nb', 'a\nc\nd')).toEqual({ added: 2, removed: 1 });
    expect(diffStats('x', 'x')).toEqual({ added: 0, removed: 0 });
  });
});

describe('threeWayMerge: трёхстороннее слияние', () => {
  const base = 'строка 1\nстрока 2\nстрока 3\nстрока 4\nстрока 5';

  it('непересекающиеся правки сливаются без конфликтов', () => {
    const local = 'LOCAL\nстрока 2\nстрока 3\nстрока 4\nстрока 5';
    const remote = 'строка 1\nстрока 2\nстрока 3\nстрока 4\nREMOTE';
    const res = threeWayMerge(base, local, remote);
    expect(res.clean).toBe(true);
    expect(res.conflicts).toEqual([]);
    expect(res.text).toBe('LOCAL\nстрока 2\nстрока 3\nстрока 4\nREMOTE');
  });

  it('одинаковые изменения с обеих сторон не конфликтуют', () => {
    const same = 'строка 1\nстрока 2\nОБЩЕЕ\nстрока 4\nстрока 5';
    const res = threeWayMerge(base, same, same);
    expect(res.clean).toBe(true);
    expect(res.text).toBe(same);
  });

  it('пересекающиеся правки дают конфликт и маркеры', () => {
    const local = 'строка 1\nL\nстрока 3\nстрока 4\nстрока 5';
    const remote = 'строка 1\nR\nстрока 3\nстрока 4\nстрока 5';
    const res = threeWayMerge(base, local, remote);
    expect(res.clean).toBe(false);
    expect(res.conflicts).toHaveLength(1);
    expect(res.conflicts[0]).toMatchObject({ start: 1, end: 2, local: 'L', remote: 'R' });
    expect(res.text).toContain('<<<<<<< local\nL\n=======\nR\n>>>>>>> remote');
  });

  it('вставки с двух сторон в разных местах сливаются', () => {
    const local = 'новая в начале\n' + base;
    const remote = base + '\nновая в конце';
    const res = threeWayMerge(base, local, remote);
    expect(res.clean).toBe(true);
    expect(res.text).toBe('новая в начале\n' + base + '\nновая в конце');
  });

  it('удаление с одной стороны и правка в другом месте — чисто', () => {
    const local = 'строка 1\nстрока 3\nстрока 4\nстрока 5';
    const remote = 'строка 1\nстрока 2\nстрока 3\nстрока 4\nстрока 5 изм.';
    const res = threeWayMerge(base, local, remote);
    expect(res.clean).toBe(true);
    expect(res.text).toBe('строка 1\nстрока 3\nстрока 4\nстрока 5 изм.');
  });

  it('пустой base: изменения с одной стороны проходят', () => {
    const res = threeWayMerge('', 'локально', '');
    expect(res.clean).toBe(true);
    expect(res.text).toBe('локально');
  });

  it('без изменений возвращает base', () => {
    const res = threeWayMerge(base, base, base);
    expect(res.clean).toBe(true);
    expect(res.text).toBe(base);
  });

  it('вставки в одну позицию с разным текстом дают конфликт', () => {
    // LCS сохраняет строку «c», поэтому обе правки — вставки перед ней (start=end=2).
    const local = 'a\nb\nX\nc';
    const remote = 'a\nb\nY\nc';
    const res = threeWayMerge('a\nb\nc', local, remote);
    expect(res.clean).toBe(false);
    expect(res.conflicts).toHaveLength(1);
    expect(res.conflicts[0]).toMatchObject({ start: 2, end: 2, local: 'X', remote: 'Y' });
  });
});

describe('threeWayMerge: ревью-ветки draft → diff → approve', () => {
  const base = '# Заголовок\n\nТекст один.';
  const proposed = '# Заголовок\n\nТекст один, уточнённый.';

  it('createReviewDraft создаёт черновик с статистикой', () => {
    const now = new Date('2027-01-01T10:00:00Z');
    const d = createReviewDraft('file.md', base, proposed, now);
    expect(d.status).toBe('draft');
    expect(d.fileName).toBe('file.md');
    expect(d.id).toMatch(/^rv/);
    expect(d.createdAt).toBe(now.toISOString());
    expect(d.stats.removed).toBe(1);
    expect(d.stats.added).toBe(1);
  });

  it('reviewDiff показывает удалённые и добавленные строки', () => {
    const d = createReviewDraft('file.md', 'a\nb', 'a\nc');
    const lines = reviewDiff(d);
    expect(lines).toContain('- b');
    expect(lines).toContain('+ c');
    expect(lines).toContain('  a');
  });

  it('approveReview возвращает предложенный markdown, reject отклоняет', () => {
    const d = createReviewDraft('file.md', base, proposed);
    const ok = approveReview(d, new Date('2027-01-01T12:00:00Z'));
    expect(ok.status).toBe('approved');
    expect(ok.md).toBe(proposed);
    expect(ok.decidedAt).toBe('2027-01-01T12:00:00.000Z');
    const no = rejectReview(d);
    expect(no.status).toBe('rejected');
    expect((no as unknown as { md?: string }).md).toBeUndefined();
  });

  it('listReviewDrafts оставляет только черновики', () => {
    const d1 = createReviewDraft('a.md', 'a', 'b');
    const d2 = approveReview(createReviewDraft('b.md', 'a', 'b'));
    expect(listReviewDrafts([d1, d2]).map((x) => x.id)).toEqual([d1.id]);
  });

  it('serializeDrafts/parseDrafts переживают битые данные', () => {
    const list = [createReviewDraft('a.md', 'x', 'y'), approveReview(createReviewDraft('b.md', 'p', 'q'))];
    const back = parseDrafts(serializeDrafts(list));
    expect(back).toHaveLength(2);
    expect(back[0]).toMatchObject({ fileName: 'a.md', status: 'draft' });
    expect(back[1]).toMatchObject({ fileName: 'b.md', status: 'approved' });
    expect(parseDrafts('не json')).toEqual([]);
    expect(parseDrafts(JSON.stringify([null, { id: 1 }, { id: 'ok', fileName: 'f.md', baseMd: 'a', proposedMd: 'b' }]))).toHaveLength(1);
  });
});
