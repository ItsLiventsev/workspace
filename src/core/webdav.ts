export function basicAuth(user: string, pass: string): string | null {
  if (!user && !pass) return null;
  const raw = `${user}:${pass}`;
  const b64 =
    typeof btoa === 'function'
      ? btoa(unescape(encodeURIComponent(raw)))
      : '';
  return `Basic ${b64}`;
}

export function davUrl(base: string, path = ''): string {
  const b = base.replace(/\/+$/, '');
  const p = path.replace(/^\/+/, '');
  return p ? `${b}/${p}` : b;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export async function webdavCheck(
  url: string,
  user: string,
  pass: string,
  f: FetchLike = fetch,
): Promise<{ ok: boolean; status: number }> {
  const headers: Record<string, string> = { Depth: '0' };
  const a = basicAuth(user, pass);
  if (a) headers.Authorization = a;
  try {
    const res = await f(davUrl(url), { method: 'PROPFIND', headers });
    return { ok: res.status === 207 || res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function webdavPut(
  url: string,
  user: string,
  pass: string,
  content: string,
  etag?: string,
  f: FetchLike = fetch,
): Promise<{ ok: boolean; status: number; conflict: boolean }> {
  const headers: Record<string, string> = { 'Content-Type': 'text/markdown; charset=utf-8' };
  const a = basicAuth(user, pass);
  if (a) headers.Authorization = a;
  if (etag) headers['If-Match'] = etag;
  try {
    const res = await f(davUrl(url), { method: 'PUT', headers, body: content });
    return {
      ok: res.ok || res.status === 201 || res.status === 204,
      status: res.status,
      conflict: res.status === 412,
    };
  } catch {
    return { ok: false, status: 0, conflict: false };
  }
}
