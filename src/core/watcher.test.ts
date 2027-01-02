import { describe, expect, it } from 'vitest';
import {
  buildSnapshot,
  coalesceEvents,
  createChangeCoalescer,
  diffSnapshots,
  isIgnoredPath,
  normalizeEvent,
  normalizeWatchPath,
} from './watcher';
import type { FileChangeEvent, FileSnapshot } from './watcher';

/** Фейковый планировщик: ручные часы и очередь таймеров, без setTimeout. */
function createClock() {
  let time = 0;
  let seq = 0;
  const timers = new Map<number, { at: number; cb: () => void }>();

  return {
    now: (): number => time,
    schedule(cb: () => void, delayMs: number): () => void {
      seq += 1;
      const id = seq;
      timers.set(id, { at: time + Math.max(0, delayMs), cb });
      return () => {
        timers.delete(id);
      };
    },
    advance(ms: number): void {
      const target = time + ms;
      for (;;) {
        let nextId: number | null = null;
        let nextTimer: { at: number; cb: () => void } | null = null;
        for (const [id, t] of timers) {
          if (t.at > target) continue;
          if (
            nextTimer === null ||
            t.at < nextTimer.at ||
            (t.at === nextTimer.at && nextId !== null && id < nextId)
          ) {
            nextTimer = t;
            nextId = id;
          }
        }
        if (nextId === null || nextTimer === null) break;
        timers.delete(nextId);
        if (nextTimer.at > time) time = nextTimer.at;
        nextTimer.cb();
      }
      time = target;
    },
    count(): number {
      return timers.size;
    },
  };
}

function snap(path: string, size: number, mtimeMs: number, hash?: string): FileSnapshot {
  return { path, size, mtimeMs, ...(hash !== undefined ? { hash } : {}) };
}

describe('watcher: пути и ignore-правила', () => {
  it('normalizeWatchPath приводит путь к относительному виду и отсекает traversal', () => {
    expect(normalizeWatchPath('src\\app.ts')).toBe('src/app.ts');
    expect(normalizeWatchPath('./src//app.ts')).toBe('src/app.ts');
    expect(normalizeWatchPath('/src/app.ts/')).toBe('src/app.ts');
    expect(normalizeWatchPath('src/./app.ts')).toBe('src/app.ts');
    expect(normalizeWatchPath('Заметки/Мой файл.md')).toBe('Заметки/Мой файл.md');
    expect(normalizeWatchPath('')).toBe('');
    expect(normalizeWatchPath('../secret')).toBe('');
    expect(normalizeWatchPath('src/../../secret')).toBe('');
    expect(normalizeWatchPath('a\u0000b')).toBe('');
    expect(normalizeWatchPath(null)).toBe('');
    expect(normalizeWatchPath(123)).toBe('');
  });

  it('isIgnoredPath игнорирует скрытые, node_modules и .git по умолчанию', () => {
    expect(isIgnoredPath('src/app.ts')).toBe(false);
    expect(isIgnoredPath('node_modules/pkg/index.js')).toBe(true);
    expect(isIgnoredPath('web/node_modules/pkg/index.js')).toBe(true);
    expect(isIgnoredPath('.git/config')).toBe(true);
    expect(isIgnoredPath('.git')).toBe(true);
    expect(isIgnoredPath('.gitignore')).toBe(true);
    expect(isIgnoredPath('notes/.obsidian/app.json')).toBe(true);
    expect(isIgnoredPath('')).toBe(true);
    expect(isIgnoredPath('../secret')).toBe(true);
  });

  it('isIgnoredPath учитывает includeHidden и defaults', () => {
    expect(isIgnoredPath('.env', { includeHidden: true })).toBe(false);
    expect(isIgnoredPath('.obsidian/app.json', { includeHidden: true })).toBe(false);
    // .git и node_modules остаются встроенными правилами даже с includeHidden.
    expect(isIgnoredPath('.git/config', { includeHidden: true })).toBe(true);
    expect(isIgnoredPath('node_modules/x.js', { includeHidden: true })).toBe(true);
    expect(isIgnoredPath('.git/config', { defaults: false })).toBe(false);
    expect(isIgnoredPath('node_modules/x.js', { defaults: false })).toBe(false);
  });

  it('isIgnoredPath поддерживает glob-подобные паттерны', () => {
    expect(isIgnoredPath('a.tmp', { patterns: ['*.tmp'] })).toBe(true);
    expect(isIgnoredPath('dir/sub/a.tmp', { patterns: ['*.tmp'] })).toBe(true);
    expect(isIgnoredPath('dir/a.md', { patterns: ['*.tmp'] })).toBe(false);
    expect(isIgnoredPath('dist/app.js', { patterns: ['dist/**'] })).toBe(true);
    expect(isIgnoredPath('dist/sub/app.js', { patterns: ['dist/**'] })).toBe(true);
    expect(isIgnoredPath('src/dist/app.js', { patterns: ['dist/**'] })).toBe(false);
    expect(isIgnoredPath('build/app.js', { patterns: ['build/'] })).toBe(true);
    expect(isIgnoredPath('docs/a.md', { patterns: ['docs/*.md'] })).toBe(true);
    expect(isIgnoredPath('docs/sub/a.md', { patterns: ['docs/*.md'] })).toBe(false);
    expect(isIgnoredPath('a.log', { patterns: ['**/*.log'] })).toBe(true);
    expect(isIgnoredPath('x/y/a.log', { patterns: ['**/*.log'] })).toBe(true);
    expect(isIgnoredPath('A.TMP', { patterns: ['*.tmp'] })).toBe(true);
    expect(isIgnoredPath('notes/draft.md', { patterns: ['notes/**/draft.md'] })).toBe(true);
    expect(isIgnoredPath('notes/sub/draft.md', { patterns: ['notes/**/draft.md'] })).toBe(true);
    expect(isIgnoredPath('cache/a.cache', { patterns: ['cache'] })).toBe(true);
    expect(isIgnoredPath('src/cache/a.cache', { patterns: ['cache'] })).toBe(true);
    expect(isIgnoredPath('src/app.ts', { patterns: ['', '   '] })).toBe(false);
  });
});

describe('watcher: снимки и различия', () => {
  it('buildSnapshot нормализует, сортирует, применяет ignore и убирает дубли', () => {
    expect(buildSnapshot([])).toEqual([]);
    expect(buildSnapshot(null)).toEqual([]);

    const built = buildSnapshot([
      { path: 'b.md', size: 2, mtimeMs: 20, hash: 'h2' },
      { path: './a.md', size: 1, mtimeMs: 10 },
      { path: 'node_modules/x.js', size: 5, mtimeMs: 5 },
      { path: '.hidden', size: 5, mtimeMs: 5 },
      { path: 'notes\\plan.md', size: 3, mtimeMs: 30, hash: '  h3  ' },
      { path: 'a.md', size: 7, mtimeMs: 99, hash: '' },
      { path: '../escape', size: 1, mtimeMs: 1 },
      { path: '', size: 1, mtimeMs: 1 },
    ]);
    expect(built).toEqual([
      { path: 'a.md', size: 7, mtimeMs: 99 },
      { path: 'b.md', size: 2, mtimeMs: 20, hash: 'h2' },
      { path: 'notes/plan.md', size: 3, mtimeMs: 30, hash: 'h3' },
    ]);
    expect(built.map((f) => f.path)).toEqual([...built.map((f) => f.path)].sort());

    const withCustom = buildSnapshot(
      [
        { path: 'a.log', size: 1, mtimeMs: 1 },
        { path: 'b.md', size: 1, mtimeMs: 1 },
      ],
      { patterns: ['*.log'] },
    );
    expect(withCustom.map((f) => f.path)).toEqual(['b.md']);

    const withHidden = buildSnapshot(
      [{ path: '.env', size: 1, mtimeMs: 1 }, { path: '.git/config', size: 1, mtimeMs: 1 }],
      { includeHidden: true },
    );
    expect(withHidden.map((f) => f.path)).toEqual(['.env']);
  });

  it('buildSnapshot приводит некорректные поля к значениям по умолчанию и соблюдает maxFiles', () => {
    const built = buildSnapshot([
      { path: 'bad.md', size: -5, mtimeMs: Number.NaN, hash: '   ' },
      { path: 'b.md', size: Number.POSITIVE_INFINITY, mtimeMs: 10 },
    ]);
    expect(built).toEqual([
      { path: 'b.md', size: 0, mtimeMs: 10 },
      { path: 'bad.md', size: 0, mtimeMs: 0 },
    ]);

    const limited = buildSnapshot(
      [
        { path: 'c.md', size: 1, mtimeMs: 1 },
        { path: 'a.md', size: 1, mtimeMs: 1 },
        { path: 'b.md', size: 1, mtimeMs: 1 },
      ],
      { maxFiles: 2 },
    );
    expect(limited.map((f) => f.path)).toEqual(['a.md', 'b.md']);
    expect(buildSnapshot([{ path: 'a.md', size: 1, mtimeMs: 1 }], { maxFiles: 0 })).toEqual([]);
    expect(() => buildSnapshot([], { maxFiles: -1 })).toThrow(RangeError);
    expect(() => buildSnapshot([], { maxFiles: Number.NaN })).toThrow(RangeError);
  });

  it('diffSnapshots пустой ввод и базовые категории', () => {
    const empty = diffSnapshots([], []);
    expect(empty).toEqual({ added: [], changed: [], deleted: [], unchanged: [], renamed: [] });
    expect(diffSnapshots(null, null)).toEqual({
      added: [],
      changed: [],
      deleted: [],
      unchanged: [],
      renamed: [],
    });

    const prev: FileSnapshot[] = [
      snap('same.md', 1, 10, 'h1'),
      snap('gone.md', 2, 20, 'h2'),
      snap('edit.md', 3, 30, 'h3'),
    ];
    const next: FileSnapshot[] = [
      snap('same.md', 1, 10, 'h1'),
      snap('edit.md', 4, 35, 'h3-new'),
      snap('new.md', 5, 40, 'h5'),
    ];
    const diff = diffSnapshots(prev, next);
    expect(diff.added.map((f) => f.path)).toEqual(['new.md']);
    expect(diff.deleted.map((f) => f.path)).toEqual(['gone.md']);
    expect(diff.changed.map((f) => f.path)).toEqual(['edit.md']);
    expect(diff.changed[0]).toEqual(snap('edit.md', 4, 35, 'h3-new'));
    expect(diff.unchanged.map((f) => f.path)).toEqual(['same.md']);
    expect(diff.unchanged[0]).toEqual(snap('same.md', 1, 10, 'h1'));
    expect(diff.renamed).toEqual([]);
  });

  it('diffSnapshots находит переименования по одинаковому hash', () => {
    const prev = [snap('old.md', 5, 1, 'hash-1')];
    const next = [snap('new.md', 5, 999, 'hash-1')];
    const diff = diffSnapshots(prev, next);
    expect(diff.renamed).toHaveLength(1);
    expect(diff.renamed[0]).toEqual({
      from: snap('old.md', 5, 1, 'hash-1'),
      to: snap('new.md', 5, 999, 'hash-1'),
    });
    expect(diff.added).toEqual([]);
    expect(diff.deleted).toEqual([]);
    expect(diff.changed).toEqual([]);
    expect(diff.unchanged).toEqual([]);

    const off = diffSnapshots(prev, next, { detectRenames: false });
    expect(off.renamed).toEqual([]);
    expect(off.deleted.map((f) => f.path)).toEqual(['old.md']);
    expect(off.added.map((f) => f.path)).toEqual(['new.md']);
  });

  it('diffSnapshots ищет переименование по уникальному размеру без hash', () => {
    const prev = [snap('old.txt', 10, 1)];
    const next = [snap('new.txt', 10, 500)];
    const diff = diffSnapshots(prev, next);
    expect(diff.renamed).toHaveLength(1);
    expect(diff.renamed[0].from.path).toBe('old.txt');
    expect(diff.renamed[0].to.path).toBe('new.txt');
    expect(diff.added).toEqual([]);
    expect(diff.deleted).toEqual([]);

    // Если hash есть у обеих сторон и различается — это не переименование.
    const bothHash = diffSnapshots([snap('old.txt', 10, 1, 'A')], [snap('new.txt', 10, 1, 'B')]);
    expect(bothHash.renamed).toEqual([]);
    expect(bothHash.deleted.map((f) => f.path)).toEqual(['old.txt']);
    expect(bothHash.added.map((f) => f.path)).toEqual(['new.txt']);

    // Hash только у одной стороны — размер всё ещё эвристика.
    const oneHash = diffSnapshots([snap('old.txt', 10, 1, 'A')], [snap('new.txt', 10, 1)]);
    expect(oneHash.renamed).toHaveLength(1);
  });

  it('diffSnapshots не соединяет неоднозначные размеры и сортирует переименования', () => {
    const ambiguous = diffSnapshots(
      [snap('a.txt', 10, 1), snap('b.txt', 10, 2)],
      [snap('x.txt', 10, 3), snap('y.txt', 10, 4)],
    );
    expect(ambiguous.renamed).toEqual([]);
    expect(ambiguous.deleted.map((f) => f.path)).toEqual(['a.txt', 'b.txt']);
    expect(ambiguous.added.map((f) => f.path)).toEqual(['x.txt', 'y.txt']);

    const two = diffSnapshots(
      [snap('z-old.md', 1, 1, 'hz'), snap('a-old.md', 2, 2, 'ha')],
      [snap('z-new.md', 1, 1, 'hz'), snap('a-new.md', 2, 2, 'ha')],
    );
    expect(two.renamed.map((r) => `${r.from.path}->${r.to.path}`)).toEqual([
      'a-old.md->a-new.md',
      'z-old.md->z-new.md',
    ]);

    // Одинаковый размер 0 у нескольких пустых файлов не даёт ложных пар.
    const zero = diffSnapshots([snap('e1', 0, 1), snap('e2', 0, 2)], [snap('n1', 0, 3)]);
    expect(zero.renamed).toEqual([]);
    expect(zero.deleted.map((f) => f.path)).toEqual(['e1', 'e2']);
    expect(zero.added.map((f) => f.path)).toEqual(['n1']);
  });

  it('diffSnapshots: изменение только mtime без hash считается changed, с hash — unchanged', () => {
    const noHash = diffSnapshots([snap('a.md', 1, 10)], [snap('a.md', 1, 11)]);
    expect(noHash.changed.map((f) => f.path)).toEqual(['a.md']);
    expect(noHash.unchanged).toEqual([]);

    const withHash = diffSnapshots([snap('a.md', 1, 10, 'H')], [snap('a.md', 1, 11, 'H')]);
    expect(withHash.unchanged.map((f) => f.path)).toEqual(['a.md']);
    expect(withHash.changed).toEqual([]);

    const otherContent = diffSnapshots([snap('a.md', 1, 10, 'H')], [snap('a.md', 1, 10, 'H2')]);
    expect(otherContent.changed.map((f) => f.path)).toEqual(['a.md']);
  });

  it('diffSnapshots применяет ignore-правила и стабильно сортирует', () => {
    const prev = [
      snap('b.md', 1, 1, 'b'),
      snap('.hidden', 1, 1, 'h'),
      snap('node_modules/x.js', 1, 1, 'n'),
      snap('a.md', 1, 1, 'a'),
      snap('c.tmp', 1, 1, 'c'),
    ];
    const next = [
      snap('a.md', 2, 2, 'a2'),
      snap('b.md', 1, 1, 'b'),
      snap('c.tmp', 2, 2, 'c2'),
    ];
    const diff = diffSnapshots(prev, next, { patterns: ['*.tmp'] });
    expect(diff.changed.map((f) => f.path)).toEqual(['a.md']);
    expect(diff.unchanged.map((f) => f.path)).toEqual(['b.md']);
    expect(diff.deleted).toEqual([]);
    expect(diff.added).toEqual([]);

    const includeHidden = diffSnapshots(prev, next, {
      includeHidden: true,
      defaults: false,
    });
    expect(includeHidden.changed.map((f) => f.path)).toEqual(['a.md', 'c.tmp']);
    expect(includeHidden.deleted.map((f) => f.path)).toEqual(['.hidden', 'node_modules/x.js']);
  });
});

describe('watcher: нормализация событий', () => {
  it('normalizeEvent понимает алиасы типов и нормализует пути', () => {
    expect(normalizeEvent({ path: 'src\\app.ts', type: 'MODIFY', at: 5 })).toEqual({
      path: 'src/app.ts',
      type: 'changed',
      at: 5,
    });
    expect(normalizeEvent({ path: './a.md', type: 'add', at: 0 })?.type).toBe('created');
    expect(normalizeEvent({ path: 'a.md', type: 'unlink', at: 1 })?.type).toBe('deleted');
    expect(normalizeEvent({ path: 'a.md', type: 'rename', at: 1 })?.type).toBe('changed');
    expect(normalizeEvent({ path: 'a.md', kind: 'updated', at: 1 })?.type).toBe('changed');
    expect(normalizeEvent({ path: 'a.md', type: 'created' }, { now: 42 })).toEqual({
      path: 'a.md',
      type: 'created',
      at: 42,
    });
    expect(normalizeEvent({ path: 'a.md' }, { now: 7, defaultType: 'changed' })).toEqual({
      path: 'a.md',
      type: 'changed',
      at: 7,
    });
    expect(normalizeEvent({ path: 'a.md', type: 'changed', at: -5 }, { now: 9 })?.at).toBe(9);
  });

  it('normalizeEvent отбрасывает некорректные события', () => {
    expect(normalizeEvent(null)).toBeNull();
    expect(normalizeEvent('a.md')).toBeNull();
    expect(normalizeEvent({ type: 'changed', at: 1 })).toBeNull();
    expect(normalizeEvent({ path: '', type: 'changed', at: 1 })).toBeNull();
    expect(normalizeEvent({ path: '../secret', type: 'changed', at: 1 })).toBeNull();
    expect(normalizeEvent({ path: 'a.md', type: 'unknown', at: 1 })).toBeNull();
    expect(normalizeEvent({ path: 'a.md', type: '', at: 1 })).toBeNull();
  });
});

describe('watcher: чистая коалесценция coalesceEvents', () => {
  it('пустой ввод даёт пустой результат, плохой windowMs — RangeError', () => {
    expect(coalesceEvents([], 1000)).toEqual([]);
    expect(coalesceEvents([null, 'bad', { path: '' }], 1000)).toEqual([]);
    expect(() => coalesceEvents([], 0)).toThrow(RangeError);
    expect(() => coalesceEvents([], -10)).toThrow(RangeError);
    expect(() => coalesceEvents([], Number.NaN)).toThrow(RangeError);
    expect(() => coalesceEvents([], Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it('объединяет повторы по path с приоритетом deleted > changed > created', () => {
    const events = [
      { path: 'a.md', type: 'created', at: 0 },
      { path: 'a.md', type: 'changed', at: 100 },
      { path: 'a.md', type: 'deleted', at: 200 },
      { path: 'b.md', type: 'changed', at: 50 },
      { path: 'b.md', type: 'created', at: 60 },
      { path: 'c.md', type: 'created', at: 10 },
      { path: 'd.md', type: 'deleted', at: 20 },
      { path: 'd.md', type: 'changed', at: 30 },
      { path: 'a.md', type: 'changed', at: 300 },
    ];
    const result = coalesceEvents(events, 1000);
    expect(result).toEqual([
      { path: 'a.md', type: 'deleted', at: 300 },
      { path: 'b.md', type: 'changed', at: 60 },
      { path: 'c.md', type: 'created', at: 10 },
      { path: 'd.md', type: 'deleted', at: 30 },
    ]);
  });

  it('разделяет события на временные окна от самого раннего события', () => {
    const events = [
      { path: 'a.md', type: 'changed', at: 150 },
      { path: 'a.md', type: 'deleted', at: 50 },
      { path: 'a.md', type: 'changed', at: 0 },
      { path: 'b.md', type: 'created', at: 100 },
    ];
    const result = coalesceEvents(events, 100);
    // Окно 0: [0,100) — a deleted@50, b created@100? 100 попадает во второе окно.
    expect(result).toEqual([
      { path: 'a.md', type: 'deleted', at: 50 },
      { path: 'b.md', type: 'created', at: 100 },
      { path: 'a.md', type: 'changed', at: 150 },
    ]);
    // b@100 — граница: idx = floor((100-0)/100) = 1.
    expect(coalesceEvents([{ path: 'b.md', type: 'created', at: 100 }], 100)).toEqual([
      { path: 'b.md', type: 'created', at: 100 },
    ]);
  });

  it('сортирует внутри окна по пути и пропускает некорректные события', () => {
    const result = coalesceEvents(
      [
        { path: 'z.md', type: 'create', at: 10 },
        { path: 'a.md', type: 'change', at: 5 },
        { path: '../bad', type: 'change', at: 6 },
        { path: 'm.md', type: 'unknown', at: 7 },
      ],
      500,
    );
    expect(result).toEqual([
      { path: 'a.md', type: 'changed', at: 5 },
      { path: 'z.md', type: 'created', at: 10 },
    ]);
  });
});

describe('watcher: планировщик createChangeCoalescer', () => {
  it('сбрасывает пакет после debounceMs тишины и объединяет повторы', () => {
    const clock = createClock();
    const flushed: FileChangeEvent[][] = [];
    const c = createChangeCoalescer({
      debounceMs: 300,
      onFlush: (events) => flushed.push(events),
      now: clock.now,
      schedule: clock.schedule,
    });

    expect(c.size()).toBe(0);
    expect(c.flush()).toEqual([]);
    expect(flushed).toEqual([]);

    expect(c.push({ path: 'notes\\a.md', type: 'change' })).toEqual({
      path: 'notes/a.md',
      type: 'changed',
      at: 0,
    });
    clock.advance(200);
    c.push({ path: 'notes/a.md', type: 'delete' });
    c.push({ path: 'b.md', type: 'add', at: 150 });
    expect(c.size()).toBe(2);
    expect(c.pending()).toEqual([
      { path: 'b.md', type: 'created', at: 150 },
      { path: 'notes/a.md', type: 'deleted', at: 200 },
    ]);

    clock.advance(299);
    expect(flushed).toEqual([]);
    clock.advance(1);
    expect(flushed).toEqual([
      [
        { path: 'b.md', type: 'created', at: 150 },
        { path: 'notes/a.md', type: 'deleted', at: 200 },
      ],
    ]);
    expect(c.size()).toBe(0);
    expect(c.pending()).toEqual([]);

    // После сброса новый пакет планируется заново.
    c.push({ path: 'c.md', type: 'created' });
    clock.advance(300);
    expect(flushed).toHaveLength(2);
    expect(flushed[1]).toEqual([{ path: 'c.md', type: 'created', at: 500 }]);
  });

  it('maxWaitMs ограничивает задержку при непрерывном потоке событий', () => {
    const clock = createClock();
    const flushed: FileChangeEvent[][] = [];
    const c = createChangeCoalescer({
      debounceMs: 100,
      maxWaitMs: 300,
      onFlush: (events) => flushed.push(events),
      now: clock.now,
      schedule: clock.schedule,
    });

    const names = ['a.md', 'b.md', 'c.md', 'd.md', 'e.md', 'f.md'];
    for (const name of names) {
      c.push({ path: name, type: 'changed', at: clock.now() });
      clock.advance(50);
    }
    // События шли каждые 50 мс, но на 300-й мс пакет обязан сброситься.
    expect(clock.now()).toBe(300);
    expect(flushed).toHaveLength(1);
    expect(flushed[0]?.map((e) => e.path)).toEqual(names);
    expect(c.size()).toBe(0);
    // Позже повторный таймер не срабатывает дважды.
    clock.advance(1000);
    expect(flushed).toHaveLength(1);
  });

  it('без maxWaitMs таймер продлевается при каждом новом событии', () => {
    const clock = createClock();
    const flushed: FileChangeEvent[][] = [];
    const c = createChangeCoalescer({
      debounceMs: 200,
      onFlush: (events) => flushed.push(events),
      now: clock.now,
      schedule: clock.schedule,
    });
    c.push({ path: 'a.md', type: 'changed' });
    clock.advance(150);
    c.push({ path: 'b.md', type: 'changed' });
    clock.advance(150);
    // Прошло 300 мс от первого, но лишь 150 от последнего — тишины 200 ещё нет.
    expect(flushed).toEqual([]);
    clock.advance(49);
    expect(flushed).toEqual([]);
    clock.advance(1);
    expect(flushed).toHaveLength(1);
    expect(flushed[0]?.map((e) => e.path)).toEqual(['a.md', 'b.md']);
  });

  it('flush сбрасывает вручную, отменяет таймер и не вызывает onFlush дважды', () => {
    const clock = createClock();
    const flushed: FileChangeEvent[][] = [];
    const c = createChangeCoalescer({
      debounceMs: 100,
      onFlush: (events) => flushed.push(events),
      now: clock.now,
      schedule: clock.schedule,
    });
    c.push({ path: 'a.md', type: 'changed', at: 1 });
    clock.advance(50);
    const events = c.flush();
    expect(events).toEqual([{ path: 'a.md', type: 'changed', at: 1 }]);
    expect(flushed).toEqual([events]);
    expect(c.size()).toBe(0);
    expect(c.flush()).toEqual([]);
    expect(flushed).toHaveLength(1);
    clock.advance(500);
    expect(flushed).toHaveLength(1);
    expect(clock.count()).toBe(0);
  });

  it('dispose отменяет таймер и сбрасывает пакет без onFlush', () => {
    const clock = createClock();
    const flushed: FileChangeEvent[][] = [];
    const c = createChangeCoalescer({
      debounceMs: 100,
      onFlush: (events) => flushed.push(events),
      now: clock.now,
      schedule: clock.schedule,
    });
    c.push({ path: 'a.md', type: 'changed' });
    c.dispose();
    expect(c.size()).toBe(0);
    expect(c.pending()).toEqual([]);
    clock.advance(1000);
    expect(flushed).toEqual([]);
    expect(clock.count()).toBe(0);
  });

  it('уважает ignore-правила и maxPendingPaths, поддерживает pushMany', () => {
    const clock = createClock();
    const flushed: FileChangeEvent[][] = [];
    const c = createChangeCoalescer({
      debounceMs: 10,
      onFlush: (events) => flushed.push(events),
      now: clock.now,
      schedule: clock.schedule,
      ignore: { patterns: ['*.tmp'] },
      maxPendingPaths: 2,
    });

    expect(c.push({ path: 'node_modules/x.js', type: 'changed' })).toBeNull();
    expect(c.push({ path: 'a.tmp', type: 'changed' })).toBeNull();
    expect(c.push({ path: '../escape', type: 'changed' })).toBeNull();
    expect(c.push({ path: 'a.md', type: 'created' })).not.toBeNull();
    expect(c.push({ path: 'b.md', type: 'created' })).not.toBeNull();
    // Лимит новых путей исчерпан.
    expect(c.push({ path: 'c.md', type: 'created' })).toBeNull();
    // Обновление уже ожидающего пути разрешено.
    expect(c.push({ path: 'a.md', type: 'deleted' })).toEqual({
      path: 'a.md',
      type: 'deleted',
      at: 0,
    });
    expect(c.size()).toBe(2);

    c.dispose();
    c.pushMany([
      { path: 'x.md', type: 'change' },
      { path: 'y.md', type: 'add' },
      { path: 'x.md', type: 'delete' },
    ]);
    expect(c.pending()).toEqual([
      { path: 'x.md', type: 'deleted', at: 0 },
      { path: 'y.md', type: 'created', at: 0 },
    ]);
    clock.advance(10);
    expect(flushed).toHaveLength(1);
    expect(flushed[0]).toHaveLength(2);
  });

  it('валидирует параметры планировщика', () => {
    const clock = createClock();
    const noop = () => {};
    expect(() =>
      createChangeCoalescer({ debounceMs: -1, onFlush: noop, now: clock.now, schedule: clock.schedule }),
    ).toThrow(RangeError);
    expect(() =>
      createChangeCoalescer({
        debounceMs: 100,
        maxWaitMs: 50,
        onFlush: noop,
        now: clock.now,
        schedule: clock.schedule,
      }),
    ).toThrow(RangeError);
    expect(() =>
      createChangeCoalescer({ debounceMs: 10, maxWaitMs: Number.NaN, onFlush: noop }),
    ).toThrow(RangeError);
    expect(() =>
      createChangeCoalescer({
        debounceMs: 10,
        onFlush: noop,
        maxPendingPaths: 0,
      }),
    ).toThrow(RangeError);
    expect(() =>
      createChangeCoalescer({
        debounceMs: 10,
        onFlush: 'no' as unknown as (events: FileChangeEvent[]) => void,
      }),
    ).toThrow(TypeError);
    expect(() => createChangeCoalescer(null as unknown as Parameters<typeof createChangeCoalescer>[0])).toThrow(
      TypeError,
    );
  });
});
