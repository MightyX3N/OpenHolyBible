import { get } from './api.js';

export const session = $state({ loaded: false, status: null, user: null, settings: {} });

export async function refresh() {
  const s = await get('/api/status');
  session.status = s; session.user = s.user; session.loaded = true;
  if (s.user) { try { session.settings = await get('/api/me/settings'); } catch { session.settings = {}; } } else session.settings = {};
  applyTheme();
  return s;
}

export function applyTheme() {
  const t = session.settings?.theme || 'book';
  document.documentElement.dataset.theme = t;
  document.documentElement.lang = session.user?.language || session.status?.language || 'en';
}
