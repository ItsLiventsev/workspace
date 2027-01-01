import { beforeEach, describe, expect, it } from 'vitest';
import {
  SNAPSHOT_INTERVAL_MS,
  SNAPSHOT_PER_PAGE,
  conflictFileName,
  loadSnapshots,
  maybeSnapshot,
  snapshotsFor,
} from './snapshots';

const store = new Map<string, string>();
// @ts-expect-error — тестовый localStorage в node-окружении
globalThis.localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
};

beforeEach(() => {
  store.clear();
});

describe('maybeSnapshot', () => {
  it('creates the first snapshot immediately', () => {
    const s = maybeSnapshot('a.md', 'v1', 1_000_000);
    expect(s).not.toBeNull();
    expect(loadSnapshots()).toHaveLength(1);
  });

  it('skips snapshot while interval has not elapsed', () => {
    maybeSnapshot('a.md', 'v1', 1_000_000);
    expect(maybeSnapshot('a.md', 'v2', 1_000_000 + 1000)).toBeNull();
  });

  it('creates snapshot after interval when content changed', () => {
    maybeSnapshot('a.md', 'v1', 1_000_000);
    const s = maybeSnapshot('a.md', 'v2', 1_000_000 + SNAPSHOT_INTERVAL_MS + 1);
    expect(s).not.toBeNull();
    expect(snapshotsFor('a.md')).toHaveLength(2);
    expect(snapshotsFor('a.md')[0].md).toBe('v2');
  });

  it('does not duplicate identical content', () => {
    maybeSnapshot('a.md', 'v1', 1_000_000);
    expect(maybeSnapshot('a.md', 'v1', 1_000_000 + SNAPSHOT_INTERVAL_MS + 1)).toBeNull();
  });

  it('rotates: keeps at most SNAPSHOT_PER_PAGE versions per page', () => {
    let t = 1_000_000;
    for (let i = 0; i < SNAPSHOT_PER_PAGE + 3; i++) {
      maybeSnapshot('a.md', `v${i}`, t);
      t += SNAPSHOT_INTERVAL_MS + 1;
    }
    const list = snapshotsFor('a.md');
    expect(list).toHaveLength(SNAPSHOT_PER_PAGE);
    expect(list[0].md).toBe(`v${SNAPSHOT_PER_PAGE + 2}`);
    expect(list.map((x) => x.md)).not.toContain('v0');
  });

  it('keeps snapshots of other pages untouched', () => {
    let t = 1_000_000;
    maybeSnapshot('a.md', 'a1', t);
    maybeSnapshot('b.md', 'b1', t);
    for (let i = 0; i < 8; i++) {
      t += SNAPSHOT_INTERVAL_MS + 1;
      maybeSnapshot('a.md', `a${i + 2}`, t);
    }
    expect(snapshotsFor('b.md')).toHaveLength(1);
  });
});

describe('conflictFileName', () => {
  it('adds a timestamped conflict suffix', () => {
    const name = conflictFileName('Заметка.md', new Date('2027-01-01T12:30:05Z'));
    expect(name).toBe('Заметка.conflict-2027-01-01T12-30-05.md');
  });
});
