import { getSetting, db } from '../db.js';
import { parseReference, formatReference, BOOK_BY_ID } from '../bible/books.js';
import { getTranslation, versesRange } from './translations.js';

export function aiConfig() {
  return getSetting('ai', { provider: 'off', url: '', apiKey: '', model: '' });
}

export function aiEnabled() {
  const c = aiConfig();
  return c.provider && c.provider !== 'off' && !!c.model;
}

function extractJson(text) {
  const t = String(text || '').trim();
  try { return JSON.parse(t); } catch {}
  const s = t.indexOf('{'); const e = t.lastIndexOf('}');
  if (s >= 0 && e > s) { try { return JSON.parse(t.slice(s, e + 1)); } catch {} }
  throw new Error('The AI did not answer in the expected format. Try again.');
}

export async function chat(messages, { json = false, cfg = aiConfig(), timeoutMs = 180000, maxTokens = 1500 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    if (cfg.provider === 'ollama') {
      // Streamed, so a slow server only times out when the model stops sending (not on a fixed clock),
      // and a model that runs on with empty space after its JSON (a known small-model habit) is cut off.
      const base = (cfg.url || 'http://ollama:11434').replace(/\/+$/, '');
      clearTimeout(timer);
      let idle = setTimeout(() => ctrl.abort(), timeoutMs);
      const hardStop = setTimeout(() => ctrl.abort(), Math.max(timeoutMs, 600000));
      try {
        const res = await fetch(`${base}/api/chat`, {
          method: 'POST', signal: ctrl.signal, headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model: cfg.model, messages, stream: true, ...(json ? { format: 'json' } : {}), options: { temperature: 0.3, num_predict: maxTokens } }),
        });
        if (!res.ok) throw new Error(`Ollama answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
        const reader = res.body.getReader(); const dec = new TextDecoder();
        let buf = ''; let out = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          clearTimeout(idle); idle = setTimeout(() => ctrl.abort(), 90000);
          buf += dec.decode(value, { stream: true });
          let nl;
          while ((nl = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
            if (!line) continue;
            const d = JSON.parse(line);
            if (d.error) throw new Error(`Ollama: ${d.error}`);
            out += d.message?.content || '';
            if (d.done) return out;
          }
          if (json && /\}\s{24,}$/.test(out)) { ctrl.abort(); return out.trim(); }
        }
        return out;
      } catch (e) {
        if (e.name === 'AbortError') throw new Error('The AI took too long to answer.');
        throw e;
      } finally { clearTimeout(idle); clearTimeout(hardStop); }
    }
    if (cfg.provider === 'openai') {
      const base = (cfg.url || 'https://api.openai.com/v1').replace(/\/+$/, '');
      const res = await fetch(`${base}/chat/completions`, {
        method: 'POST', signal: ctrl.signal,
        headers: { 'content-type': 'application/json', ...(cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {}) },
        body: JSON.stringify({ model: cfg.model, messages, temperature: 0.3, max_tokens: maxTokens, ...(json ? { response_format: { type: 'json_object' } } : {}) }),
      });
      if (!res.ok) throw new Error(`The AI service answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
      return (await res.json()).choices?.[0]?.message?.content || '';
    }
    if (cfg.provider === 'anthropic') {
      const base = (cfg.url || 'https://api.anthropic.com').replace(/\/+$/, '');
      const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
      const rest = messages.filter((m) => m.role !== 'system');
      const res = await fetch(`${base}/v1/messages`, {
        method: 'POST', signal: ctrl.signal,
        headers: { 'content-type': 'application/json', 'x-api-key': cfg.apiKey || '', 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: cfg.model, system, messages: rest, max_tokens: maxTokens, temperature: 0.3 }),
      });
      if (!res.ok) throw new Error(`Anthropic answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
      return (await res.json()).content?.map((c) => c.text || '').join('') || '';
    }
    throw new Error('The AI helper is turned off on this server.');
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('The AI took too long to answer.');
    throw e;
  } finally { clearTimeout(timer); }
}

export async function listModels(cfg) {
  if (cfg.provider === 'ollama') {
    const base = (cfg.url || 'http://ollama:11434').replace(/\/+$/, '');
    const res = await fetch(`${base}/api/tags`);
    if (!res.ok) throw new Error(`Ollama answered ${res.status}`);
    return (await res.json()).models.map((m) => m.name);
  }
  if (cfg.provider === 'openai') {
    const base = (cfg.url || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const res = await fetch(`${base}/models`, { headers: cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {} });
    if (!res.ok) throw new Error(`The AI service answered ${res.status}`);
    return (await res.json()).data.map((m) => m.id).sort();
  }
  if (cfg.provider === 'anthropic') {
    const base = (cfg.url || 'https://api.anthropic.com').replace(/\/+$/, '');
    const res = await fetch(`${base}/v1/models`, { headers: { 'x-api-key': cfg.apiKey || '', 'anthropic-version': '2023-06-01' } });
    if (!res.ok) throw new Error(`Anthropic answered ${res.status}`);
    return (await res.json()).data.map((m) => m.id);
  }
  return [];
}

export async function testConnection(cfg) {
  const out = await chat([{ role: 'user', content: 'Answer with the single word: ready' }], { cfg, timeoutMs: 120000, maxTokens: 10 });
  if (!out.trim()) throw new Error('The model answered with nothing.');
  return out.trim().slice(0, 60);
}

// ---------- prompts ----------
const STYLE = {
  normal: 'Write clearly for an adult reader. Be accurate, balanced and respectful of different Christian traditions. Keep the explanation under 120 words.',
  long: 'Write clearly for an adult reader. Be accurate, balanced and respectful of different Christian traditions. Give a detailed explanation of up to 300 words, including historical and literary background where it helps.',
  kids: 'The reader is a child. Use short sentences and simple words a 7–10 year old understands. Be warm and gentle. Only talk about the Bible passage; if asked about anything unrelated, unsafe or grown-up, kindly say you can only help with the Bible passage. Keep the explanation under 70 words.',
};

function languageName(code) {
  try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) || code; } catch { return code; }
}

/** Picks a text the AI may read for the passage. API texts are never sent; BSB (or another open text) is used instead. */
function contextText(t, bookId, ch, from, to) {
  if (t.source !== 'apibible') return { tid: t.id, label: t.short_name, verses: versesRange(t.id, bookId, ch, from, to) };
  const alt = db.prepare(`SELECT id, short_name FROM translations WHERE source = 'helloao' AND status = 'ready' AND language = 'eng'
    ORDER BY CASE source_id WHEN 'BSB' THEN 0 WHEN 'ENGWEBP' THEN 1 ELSE 2 END LIMIT 1`).get();
  if (!alt) return { tid: null, label: null, verses: [] };
  return { tid: alt.id, label: alt.short_name, verses: versesRange(alt.id, bookId, ch, from, to) };
}

function referenceTextTranslation(preferredId) {
  const pref = preferredId && getTranslation(preferredId);
  if (pref && pref.source !== 'apibible') return pref.id;
  const alt = db.prepare("SELECT id FROM translations WHERE source = 'helloao' AND status = 'ready' ORDER BY CASE source_id WHEN 'BSB' THEN 0 ELSE 1 END LIMIT 1").get();
  return alt?.id || null;
}

/** Keeps only references that exist in the stored Bible text, and attaches the real verse text. */
export function verifyReferences(refs, preferredTid, readerLanguage) {
  const out = [];
  const seen = new Set();
  for (const r of refs || []) {
    const parsed = parseReference(r.ref || r.reference || '');
    if (!parsed || !parsed.verse) continue;
    const tid = referenceTextTranslation(preferredTid);
    if (!tid) continue;
    const vv = versesRange(tid, parsed.book, parsed.chapter, parsed.verse, Math.min(parsed.verseEnd || parsed.verse, parsed.verse + 5));
    if (!vv.length) continue;
    const key = `${parsed.book}${parsed.chapter}:${parsed.verse}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const bookName = db.prepare('SELECT name FROM books WHERE translation_id = ? AND book_id = ?').get(tid, parsed.book)?.name;
    out.push({
      ref: formatReference({ ...parsed, verseEnd: Math.min(parsed.verseEnd || parsed.verse, vv[vv.length - 1].verse) }, bookName || BOOK_BY_ID[parsed.book]?.name),
      book: parsed.book, chapter: parsed.chapter, verse: parsed.verse,
      note: String(r.note || r.why || '').slice(0, 300), text: vv.map((v) => v.text).join(' ').slice(0, 400), translationId: tid,
    });
    if (out.length >= 5) break;
  }
  return out;
}

export async function explain({ t, bookId, chapter, from, to, question, style = 'normal', answerLanguage = 'en' }) {
  const ctx = contextText(t, bookId, chapter, from, to);
  const bookName = db.prepare('SELECT name FROM books WHERE translation_id = ? AND book_id = ?').get(t.id, bookId)?.name || BOOK_BY_ID[bookId]?.name || bookId;
  const where = formatReference({ book: bookId, chapter, verse: from, verseEnd: to }, BOOK_BY_ID[bookId]?.name || bookName);
  const passage = ctx.verses.length ? ctx.verses.map((v) => `${v.verse} ${v.text}`).join('\n') : '(text not available — explain from the reference only)';
  const sys = `You are a careful Bible study helper inside a Bible reading app. ${STYLE[style] || STYLE.normal}
Answer in ${languageName(answerLanguage)}.
Return ONLY JSON with this shape:
{"explanation": string, "references": [{"ref": "Book chapter:verse", "note": string}], "goodToKnow": string}
- "references": up to 4 real cross-references (other Bible passages) that relate to this passage, with full English book names, e.g. "Genesis 1:1". Never invent verses. If unsure, leave a reference out.
- "goodToKnow": one useful background fact, or an empty string.`;
  const user = `Passage: ${where}${ctx.label ? ` (${ctx.label})` : ''}\n${passage}\n\n${question ? `Question from the reader: ${question}` : 'Explain this passage.'}`;
  const raw = await chat([{ role: 'system', content: sys }, { role: 'user', content: user }], { json: true });
  const data = extractJson(raw);
  return {
    explanation: String(data.explanation || '').trim(),
    goodToKnow: String(data.goodToKnow || '').trim(),
    references: verifyReferences(Array.isArray(data.references) ? data.references : [], t.id, answerLanguage),
    contextFrom: t.source === 'apibible' ? ctx.label : null,
    where,
  };
}

export async function rewrite({ verses, mode, language, style = 'normal' }) {
  const lang = languageName(language || 'en');
  const target = mode === 'translate'
    ? `Translate each verse into ${languageName(language)}. Write natural ${languageName(language)}, keeping the meaning as close as possible.`
    : `Rewrite each verse in plain, everyday ${lang} that is easier to read than the original. Use short sentences and common words, and replace old, formal or difficult words with simple ones (for example "extol" becomes "praise", "loving devotion" becomes "faithful love", "thee" becomes "you"). Keep the meaning as close as possible. Do not copy the verse unchanged unless it is already very simple.`;
  const sys = `You help readers understand the Bible. ${target} ${style === 'kids' ? 'Use words a child understands.' : ''}
Do not add, remove or merge verses. Do not add commentary.
Return ONLY JSON: {"verses": [{"verse": number, "text": string}]}`;
  const user = verses.map((v) => `${v.verse} ${v.text}`).join('\n');
  const raw = await chat([{ role: 'system', content: sys }, { role: 'user', content: user }], { json: true, maxTokens: 4000 });
  const data = extractJson(raw);
  const map = new Map((data.verses || []).map((v) => [Number(v.verse), String(v.text || '').trim()]));
  return verses.map((v) => ({ verse: v.verse, text: map.get(v.verse) || '' }));
}

export async function classifyUpload(samples, structure = '') {
  // the answer words are plain on purpose: small models read "not_bible" as "not the Bible itself"
  const sys = `You check files uploaded to a Bible reading app. Decide what the text is.
Return ONLY JSON: {"kind": "scripture" | "christian" | "unrelated" | "unclear", "note": string}
- "scripture": the text itself is the Bible — a Bible translation or part of one (books with chapters and numbered verses), in any language. Old or unusual wording is still scripture.
- "christian": any writing about God, Christ, faith, the church or the Bible that is not the Bible text itself: theology, philosophy of religion, apologetics (for example books by C. S. Lewis or G. K. Chesterton), devotionals, commentaries, study notes, sermons, hymns, prayer books, catechisms, church history, Christian biographies and allegories (for example The Pilgrim's Progress), children's Bible stories.
- "unrelated": nothing to do with God or the Christian faith (a recipe or cookbook, a novel with no faith theme, a manual, an invoice).
- "unclear": only when you truly cannot tell what the text is (garbled, empty, or too little text).
"note": one short sentence explaining why, in English.`;
  const user = `${structure ? `What the app detected: ${structure}\n\n` : ''}Text samples from the file:\n\n${samples.join('\n\n---\n\n').slice(0, 6000)}`;
  const raw = await chat([{ role: 'system', content: sys }, { role: 'user', content: user }], { json: true, maxTokens: 200 });
  const data = extractJson(raw);
  const map = { scripture: 'bible', christian: 'bible_related', unrelated: 'not_bible', unclear: 'unclear', bible: 'bible', bible_related: 'bible_related', not_bible: 'not_bible' };
  const result = map[String(data.kind || data.result || '').toLowerCase()] || 'unclear';
  return { result, note: String(data.note || '').slice(0, 300) };
}
