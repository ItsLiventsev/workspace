import { describe, expect, it } from 'vitest';
import { basicAuth, davUrl, webdavCheck, webdavPut } from './webdav';

describe('basicAuth', () => {
  it('returns null for empty credentials', () => {
    expect(basicAuth('', '')).toBeNull();
  });

  it('encodes user:pass in base64', () => {
    expect(basicAuth('user', 'pass')).toBe('Basic dXNlcjpwYXNz');
  });
});

describe('davUrl', () => {
  it('joins base and path without double slashes', () => {
    expect(davUrl('https://dav.example.com/')).toBe('https://dav.example.com');
    expect(davUrl('https://dav.example.com/', 'itsnotes/pages/a.md')).toBe(
      'https://dav.example.com/itsnotes/pages/a.md',
    );
    expect(davUrl('https://dav.example.com/root', '/x')).toBe('https://dav.example.com/root/x');
  });
});

const mockFetch = (status: number) => async () =>
  ({ ok: status >= 200 && status < 300, status }) as Response;

describe('webdavCheck', () => {
  it('accepts 207 Multi-Status', async () => {
    const r = await webdavCheck('https://dav.example.com/', 'u', 'p', mockFetch(207));
    expect(r.ok).toBe(true);
    expect(r.status).toBe(207);
  });

  it('reports failure for 401', async () => {
    const r = await webdavCheck('https://dav.example.com/', 'u', 'p', mockFetch(401));
    expect(r.ok).toBe(false);
    expect(r.status).toBe(401);
  });

  it('handles network errors', async () => {
    const r = await webdavCheck('https://bad.example.com/', '', '', async () => {
      throw new Error('offline');
    });
    expect(r.ok).toBe(false);
    expect(r.status).toBe(0);
  });
});

describe('webdavPut', () => {
  it('marks 412 as a conflict', async () => {
    const r = await webdavPut('https://dav.example.com/x.md', 'u', 'p', 'text', 'etag-1', mockFetch(412));
    expect(r.conflict).toBe(true);
    expect(r.ok).toBe(false);
  });

  it('treats 201 as success', async () => {
    const r = await webdavPut('https://dav.example.com/x.md', 'u', 'p', 'text', undefined, mockFetch(201));
    expect(r.ok).toBe(true);
    expect(r.conflict).toBe(false);
  });
});
