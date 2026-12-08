// ISBNs: found in a book's own pages (the copyright page) or typed in, and looked up in Open Library (openlibrary.org),
// the Internet Archive's open catalogue: its book data is free to use and needs no key. The title, author, publisher,
// year and cover of the real book are taken from there.
const UA = 'OpenHolyBible (https://github.com/MightyX3N/OpenHolyBible)';

/** "978-1-4336-4415-3", "1433644150" → "9781433644153"; null when it is not a valid ISBN */
export function normalizeIsbn(s) {
  const d = String(s || '').toUpperCase().replace(/[^0-9X]/g, '');
  if (d.length === 13 && /^97[89]\d{10}$/.test(d)) {
    let sum = 0; for (let i = 0; i < 12; i++) sum += +d[i] * (i % 2 ? 3 : 1);
    return (10 - (sum % 10)) % 10 === +d[12] ? d : null;
  }
  if (d.length === 10 && /^\d{9}[\dX]$/.test(d)) {
    let sum = 0; for (let i = 0; i < 10; i++) sum += (d[i] === 'X' ? 10 : +d[i]) * (10 - i);
    if (sum % 11) return null;
    const core = `978${d.slice(0, 9)}`;
    let s13 = 0; for (let i = 0; i < 12; i++) s13 += +core[i] * (i % 2 ? 3 : 1);
    return core + ((10 - (s13 % 10)) % 10);
  }
  return null;
}

/** "9781433644153" → "978-1-4336-4415-3" is not knowable without the ranges; shown grouped as 978-1433644153 */
export const showIsbn = (isbn) => (isbn && isbn.length === 13 ? `${isbn.slice(0, 3)}-${isbn.slice(3)}` : isbn || '');

/** Every valid ISBN in a text, in the order they appear (a copyright page often lists one per binding) */
export function findIsbns(text) {
  const out = [];
  const re = /(?:ISBN(?:-1[03])?:?\s*)?((?:97[89][\s‐-]?)?\d{1,5}[\s‐-]?\d{1,7}[\s‐-]?\d{1,7}[\s‐-]?[\dX])\b/gi;
  let m;
  while ((m = re.exec(String(text || '')))) {
    const n = normalizeIsbn(m[1]);
    // a bare number only counts when it is a full ISBN-13 (978/979…) or stands after the word ISBN
    if (n && (/^ISBN/i.test(m[0]) || /^97[89]/.test(m[1].replace(/\D/g, ''))) && !out.includes(n)) out.push(n);
  }
  return out;
}

// one more try when the connection drops: a lookup is worth a second attempt
async function get(url, ms = 12000) {
  for (let i = 0; ; i++) {
    try { return await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(ms), redirect: 'follow' }); }
    catch (e) { if (i >= 1) throw e; await new Promise((r) => setTimeout(r, 800)); }
  }
}

const LANG = { eng: 'eng', dan: 'dan', ger: 'deu', fre: 'fra', spa: 'spa', por: 'por', ita: 'ita', dut: 'nld', swe: 'swe', nor: 'nor', pol: 'pol', fin: 'fin' };

/**
 * The book with this ISBN in Open Library: {isbn, title, subtitle, authors, publisher, published, language, coverUrl, url}.
 * null when Open Library does not know it. Throws when Open Library cannot be reached.
 */
export async function lookupIsbn(isbn) {
  isbn = normalizeIsbn(isbn);
  if (!isbn) return null;
  const r = await get(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`);
  if (!r.ok) throw new Error(`Open Library answered ${r.status}`);
  const data = (await r.json())?.[`ISBN:${isbn}`];
  let edition = null;
  try { const e = await get(`https://openlibrary.org/isbn/${isbn}.json`); if (e.ok) edition = await e.json(); } catch {}
  if (!data && !edition) return null;
  const coverId = edition?.covers?.find((c) => c > 0);
  const lang = edition?.languages?.[0]?.key?.split('/').pop();
  return {
    isbn,
    title: (data?.title || edition?.title || '').trim() || null,
    subtitle: (data?.subtitle || edition?.subtitle || '').trim() || null,
    authors: (data?.authors || []).map((a) => a.name).filter(Boolean),
    publisher: data?.publishers?.[0]?.name || edition?.publishers?.[0] || null,
    published: String(data?.publish_date || edition?.publish_date || '').match(/\d{4}/)?.[0] || null,
    language: LANG[lang] || null,
    // a cover by its own number has no rate limit; by ISBN it does, so that is only the fallback
    coverUrl: data?.cover?.large || (coverId ? `https://covers.openlibrary.org/b/id/${coverId}-L.jpg` : null),
    url: data?.url || `https://openlibrary.org/isbn/${isbn}`,
  };
}

/** The cover picture of a book in Open Library, or null when it has none */
export async function fetchCover(isbn, coverUrl = null) {
  const urls = [coverUrl, `https://covers.openlibrary.org/b/isbn/${normalizeIsbn(isbn)}-L.jpg?default=false`].filter(Boolean);
  for (const u of urls) {
    try {
      const r = await fetch(u, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15000), redirect: 'follow' });
      if (!r.ok || !/image\//.test(r.headers.get('content-type') || 'image/')) continue;
      const data = Buffer.from(await r.arrayBuffer());
      if (data.length > 1500) return { name: 'cover.jpg', type: 'image/jpeg', data };
    } catch {}
  }
  return null;
}
