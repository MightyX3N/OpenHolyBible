import { session } from './session.svelte.js';
import da from './da.js';

const DICTS = { da };

/** t('English text', {name: 'x'}) — English is the key; other languages come from their dictionary. */
// singular forms, used when vars.n is 1 (other languages put "<text>|one" in their dictionary)
const EN_ONE = {
  '{n} books': '{n} book', '{n} chapters saved ({size})': '{n} chapter saved ({size})', '{n} chapters saved.': '{n} chapter saved.',
  '{n} days': '{n} day', '{n} days ago': '{n} day ago', '{n} members': '{n} member', '{n} people': '{n} person', '{n} voices': '{n} voice',
  'expires in {n} days': 'expires in {n} day', 'and expires in {n} days.': 'and expires in {n} day.', 'Key saved. {n} Bibles are available.': 'Key saved. {n} Bible is available.',
};

// the apps start in the device's language until a profile has its own
const deviceLang = () => { const l = (typeof navigator !== 'undefined' && navigator.language || 'en').slice(0, 2).toLowerCase(); return l in DICTS || l === 'en' ? l : null; };
export const uiLang = () => session.user?.language || (session.status?.app && !session.status?.setupDone && deviceLang()) || session.status?.language || 'en';

export function t(text, vars) {
  const lang = uiLang();
  const dict = DICTS[lang];
  let out;
  if (vars && Number(vars.n) === 1 && (EN_ONE[text] || dict?.[`${text}|one`])) out = (dict && (dict[`${text}|one`] || dict[text])) || EN_ONE[text];
  else out = (dict && dict[text]) || text;
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, v);
  return out;
}

export const LANGUAGES = [{ code: 'en', name: 'English' }, { code: 'da', name: 'Dansk' }];

/** Language name in the app's language ('eng' → 'English' / 'engelsk'); falls back to the given name. */
export function langName(code, fallback) {
  try { const n = new Intl.DisplayNames([uiLang()], { type: 'language' }).of(code); if (n && n !== code) return n.charAt(0).toUpperCase() + n.slice(1); } catch {}
  return fallback || code;
}
