import { t } from './i18n.js';

export class ApiError extends Error {
  constructor(message, status, data) { super(message); this.status = status; this.data = data; }
}

export async function api(path, { method = 'GET', body, raw = false, signal } = {}) {
  const opts = { method, headers: {}, credentials: 'same-origin', signal };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.headers['content-type'] = 'application/json'; opts.body = JSON.stringify(body); }
  let res;
  try { res = await fetch(path, opts); } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new ApiError(t('Could not reach the server. Check your connection.'), 0);
  }
  if (raw) { if (!res.ok) throw new ApiError(`Error ${res.status}`, res.status); return res; }
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new ApiError(data?.error ? t(data.error) : `${t('Error')} ${res.status}`, res.status, data);
  return data;
}

export const get = (p) => api(p);
export const post = (p, body) => api(p, { method: 'POST', body: body ?? {} });
export const put = (p, body) => api(p, { method: 'PUT', body: body ?? {} });
export const del = (p) => api(p, { method: 'DELETE' });
