import { describe, expect, it } from 'vitest';
import { isContentUri, MAX_PATH_LENGTH } from './contentUri';
import { isContentUri as platformIsContentUri } from './platform';
import { isContentUri as safIsContentUri } from './safAdapter';

const TREE = 'content://com.android.externalstorage.documents/tree/primary%3ANotes';

describe('isContentUri (канонический util)', () => {
  it('принимает корректные content URI', () => {
    expect(isContentUri(TREE)).toBe(true);
    expect(isContentUri('content://auth')).toBe(true);
    expect(isContentUri('content://auth/document/primary%3ANotes%2Fa.md')).toBe(true);
    expect(isContentUri('CONTENT://Authority.Docs/path')).toBe(true);
  });

  it('отклоняет не-строки, мусор, пробелы и управляющие символы', () => {
    expect(isContentUri('')).toBe(false);
    expect(isContentUri('content://')).toBe(false);
    expect(isContentUri('content:// auth/a')).toBe(false);
    expect(isContentUri('content://auth/a b')).toBe(false);
    expect(isContentUri('content://auth/a\u0000b')).toBe(false);
    expect(isContentUri('https://example.com/a')).toBe(false);
    expect(isContentUri('file:///storage/a.md')).toBe(false);
    expect(isContentUri('notes/a.md')).toBe(false);
    expect(isContentUri(null)).toBe(false);
    expect(isContentUri(undefined)).toBe(false);
    expect(isContentUri(42)).toBe(false);
  });

  it('ограничивает длину пути MAX_PATH_LENGTH', () => {
    const long = 'content://auth/' + 'a'.repeat(MAX_PATH_LENGTH);
    expect(isContentUri(long)).toBe(false);
    expect(isContentUri('content://auth/' + 'a'.repeat(10))).toBe(true);
  });

  it('обёртки platform и safAdapter используют одну реализацию', () => {
    for (const sample of [TREE, 'content://auth/a b', 'content://', '/storage/a.md']) {
      expect(safIsContentUri(sample)).toBe(isContentUri(sample));
    }
    // platform дополнительно обрезает пробелы по краям (прежнее поведение).
    expect(platformIsContentUri('  CONTENT://x')).toBe(true);
    expect(platformIsContentUri('content://com.android.externalstorage/…')).toBe(true);
    expect(platformIsContentUri('/storage/emulated/0/notes.md')).toBe(false);
    expect(platformIsContentUri('content://')).toBe(false);
  });
});
