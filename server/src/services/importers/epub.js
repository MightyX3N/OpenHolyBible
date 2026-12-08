// EPUB 2 and 3 → book. Structure (chapters, parts, titles), notes, pictures, cover and details come from the file itself.
import JSZip from 'jszip';
import { imageSize } from 'image-size';
import { DomUtils } from 'htmlparser2';
import { parseHtml, toBlocks, noteRuns, attr, types } from './html.js';

const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');
function resolvePath(base, href) {
  const parts = (dirOf(base) + decodeURIComponent(href.split('#')[0])).split('/');
  const out = [];
  for (const p of parts) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); }
  return out.join('/');
}
const byTag = (root, name) => DomUtils.findAll((e) => e.name === name || e.name?.endsWith(`:${name}`), root.children || []);
const first = (root, name) => byTag(root, name)[0] || null;
const text = (el) => (el ? DomUtils.textContent(el).replace(/\s+/g, ' ').trim() : '');
const assetName = (p) => p.replace(/[^A-Za-z0-9._-]+/g, '_').slice(-120);

export async function readEpub(buf) {
  const zip = await JSZip.loadAsync(buf);
  const read = async (p) => { const f = zip.file(p); if (!f) throw new Error(`The EPUB is missing ${p}.`); return f.async('string'); };
  const container = parseHtml(await read('META-INF/container.xml'));
  const opfPath = attr(first(container, 'rootfile'), 'full-path');
  if (!opfPath) throw new Error('This EPUB has no package file.');
  const opf = parseHtml(await read(opfPath));

  // ---- details ----
  const meta = first(opf, 'metadata');
  // "Main title / subtitle" or "Main title: subtitle" (Project Gutenberg writes both in the title)
  const fullTitle = text(first(meta, 'title')) || 'Book';
  const title = fullTitle.length > 60 ? fullTitle.split(/\s+\/\s+|;\s+|:\s+/)[0] : fullTitle;
  const author = byTag(meta, 'creator').map(text).filter(Boolean).join(', ');
  const language = text(first(meta, 'language')) || null;
  const manifest = new Map();
  for (const it of byTag(opf, 'item')) manifest.set(attr(it, 'id'), { href: resolvePath(opfPath, attr(it, 'href') || ''), type: attr(it, 'media-type') || '', props: attr(it, 'properties') || '' });
  const spine = byTag(first(opf, 'spine'), 'itemref').filter((r) => attr(r, 'linear') !== 'no').map((r) => manifest.get(attr(r, 'idref'))).filter((m) => m && /html|xml/.test(m.type));

  // ---- pictures ----
  const assets = new Map(); // zip path → {name, data, type, w, h}
  async function image(path) {
    if (assets.has(path)) return assets.get(path);
    const f = zip.file(path); if (!f) return null;
    const data = await f.async('nodebuffer');
    let w = 0; let h = 0; try { ({ width: w, height: h } = imageSize(data)); } catch { return null; }
    const a = { name: assetName(path), data, type: [...manifest.values()].find((m) => m.href === path)?.type || 'image/jpeg', w, h };
    assets.set(path, a);
    return a;
  }
  let coverPath = [...manifest.values()].find((m) => /cover-image/.test(m.props))?.href;
  if (!coverPath) { const id = attr(byTag(meta, 'meta').find((m) => attr(m, 'name') === 'cover'), 'content'); if (id && manifest.get(id)) coverPath = manifest.get(id).href; }
  const cover = coverPath ? await image(coverPath) : null;

  // ---- table of contents (EPUB 3 nav, else EPUB 2 NCX) ----
  const toc = []; // {file, frag, title, level}
  const navItem = [...manifest.values()].find((m) => /\bnav\b/.test(m.props));
  if (navItem && zip.file(navItem.href)) {
    const nav = parseHtml(await read(navItem.href));
    const tocNav = DomUtils.findAll((e) => e.name === 'nav' && /\btoc\b/.test(types(e)), nav.children) [0] || first(nav, 'nav');
    const walk = (ol, level) => {
      for (const li of (ol?.children || []).filter((c) => c.name === 'li')) {
        const a = (li.children || []).find((c) => c.name === 'a' || c.name === 'span');
        const href = attr(a, 'href');
        if (href) toc.push({ file: resolvePath(navItem.href, href), frag: href.split('#')[1] || null, title: text(a), level });
        const sub = (li.children || []).find((c) => c.name === 'ol' || c.name === 'ul');
        if (sub) walk(sub, href ? level + 1 : level);
      }
    };
    if (tocNav) walk((tocNav.children || []).find((c) => c.name === 'ol' || c.name === 'ul'), 1);
  }
  if (!toc.length) {
    const ncxItem = [...manifest.values()].find((m) => /ncx/.test(m.type));
    if (ncxItem && zip.file(ncxItem.href)) {
      const ncx = parseHtml(await read(ncxItem.href));
      const walk = (parent, level) => {
        for (const np of (parent?.children || []).filter((c) => c.name === 'navpoint')) {
          const src = attr(first(np, 'content'), 'src');
          if (src) toc.push({ file: resolvePath(ncxItem.href, src), frag: src.split('#')[1] || null, title: text(first(np, 'text')), level });
          walk(np, level + 1);
        }
      };
      walk(first(ncx, 'navmap'), 1);
    }
  }

  // ---- read every chapter file; index ids so notes in other files can be found ----
  const docs = [];
  const ids = new Map(); // "file#id" → element
  for (const it of spine) {
    if (it === navItem) continue;
    const f = zip.file(it.href); if (!f) continue;
    const dom = parseHtml(await f.async('string'));
    docs.push({ path: it.href, dom });
    for (const el of DomUtils.findAll((e) => !!attr(e, 'id'), dom.children)) ids.set(`${it.href}#${attr(el, 'id')}`, el);
  }
  // notes are kept with the text that points at them
  let noteSeq = 0;
  const noteIds = new Map();
  const usedNoteBodies = new Set();
  const noteFor = (path) => (a) => {
    const href = attr(a, 'href'); if (!href || !href.includes('#')) return null;
    const target = href.startsWith('#') ? `${path}${href}` : `${resolvePath(path, href.split('#')[0])}#${href.split('#')[1]}`;
    const isRef = /\b(noteref|doc-noteref)\b/.test(types(a));
    let body = ids.get(target);
    if (!body) return null;
    // the note is the list item / aside around the target (the target can be a small anchor inside it)
    let el = body; let depth = 0;
    while (el && depth < 4 && !/\b(footnote|endnote|rearnote|doc-footnote|doc-endnote)\b/.test(types(el)) && !['li', 'aside', 'p', 'div', 'dd'].includes(el.name)) { el = el.parent; depth++; }
    const looksLikeNote = isRef || /\b(footnote|endnote|rearnote|doc-footnote|doc-endnote)\b/.test(types(el || body)) || (/^\s*[\[(]?(\d{1,3}|[*†‡§a-z])[\])]?\s*$/.test(text(a)) && a.parent?.name === 'sup');
    if (!looksLikeNote || !el) return null;
    const runs = noteRuns(el);
    if (!runs.length) return null;
    usedNoteBodies.add(el);
    if (!noteIds.has(target)) noteIds.set(target, String(++noteSeq));
    return { id: noteIds.get(target), mark: text(a).replace(/[\[\]()]/g, '') || '*', runs };
  };

  // ---- chapters: one per file, and more where the contents point into the middle of a file ----
  const tocByFile = new Map();
  for (const e of toc) { if (!tocByFile.has(e.file)) tocByFile.set(e.file, []); tocByFile.get(e.file).push(e); }
  const chapters = [];
  const para = { n: 0 };
  for (const d of docs) {
    const entries = tocByFile.get(d.path) || [];
    const body = first(d.dom, 'body') || d.dom;
    // a whole file of notes (endnotes) is not a chapter of its own when its notes were used
    const splits = entries.filter((e) => e.frag && ids.get(`${d.path}#${e.frag}`) && ids.get(`${d.path}#${e.frag}`) !== body);
    const head = entries.find((e) => !e.frag) || (entries[0] && !splits.includes(entries[0]) ? entries[0] : null);
    const pieces = [];
    if (!splits.length) pieces.push({ entry: head || entries[0] || null, root: body });
    else {
      // cut the file at each anchor the contents point to
      const marks = new Set(splits.map((e) => ids.get(`${d.path}#${e.frag}`)));
      const top = []; let cur = { entry: head, nodes: top };
      const groups = [cur];
      const flatten = (n) => {
        for (const c of [...(n.children || [])]) {
          const inside = [...marks].some((m) => m !== c && DomUtils.existsOne((x) => x === m, c.children || []));
          if (marks.has(c)) { cur = { entry: splits.find((e) => ids.get(`${d.path}#${e.frag}`) === c), nodes: [c] }; groups.push(cur); }
          else if (inside) flatten(c);
          else cur.nodes.push(c);
        }
      };
      flatten(body);
      for (const g of groups) pieces.push({ entry: g.entry, root: { children: g.nodes } });
    }
    for (const pc of pieces) {
      const level = pc.entry?.level || 1;
      const { blocks, notes } = toBlocks(pc.root, {
        para,
        noteFor: noteFor(d.path),
        resolveImage: (src) => (!src || /^data:|^https?:/.test(src) ? null : { src: '', w: 0, h: 0, path: resolvePath(d.path, src) }),
      });
      if (!blocks.length) continue;
      // heading ranks → levels: the chapter's biggest heading is its title (a part's title is level 1), smaller ones go one step down
      const ranks = blocks.filter((b) => b.t === 'h' && b.l < 9).map((b) => b.l);
      const minRank = ranks.length ? Math.min(...ranks) : 1;
      const isPart = toc.some((e, i) => e === pc.entry && toc[i + 1]?.level > e.level);
      for (const b of blocks) if (b.t === 'h') b.l = b.l === 9 ? 3 : Math.min(3, (isPart ? 1 : 2) + (b.l - minRank));
      chapters.push({ path: d.path, title: pc.entry?.title || blocks.find((b) => b.t === 'h')?.c.join('') || null, level, blocks, notes });
    }
  }
  // load the pictures used in the text (sizes are needed for layout)
  for (const ch of chapters) for (const b of ch.blocks) if (b.t === 'img') {
    const a = await image(b.path);
    if (a) { b.src = a.name; b.w = a.w; b.h = a.h; } else b.drop = true;
    delete b.path;
  }
  for (const ch of chapters) ch.blocks = ch.blocks.filter((b) => !b.drop);
  // files holding only notes that were all used are left out
  const isNotesOnly = (ch) => ch.blocks.every((b) => b.t === 'h') ;
  const out = chapters.filter((ch) => !(isNotesOnly(ch) && /note/i.test(ch.title || '')));
  // the cover page (just the cover picture) is shown on the shelf, not as a page
  if (out[0] && cover && out[0].blocks.length === 1 && out[0].blocks[0].t === 'img' && out[0].blocks[0].src === cover.name) out.shift();
  out.forEach((c, i) => { c.number = i + 1; delete c.path; });
  // the book's ISBN, when the file names one among its identifiers
  const isbns = byTag(meta, 'identifier').map(text).filter((x) => /isbn|^(97[89])?[\d-]{9,}[\dX]$/i.test(x || ''));
  return {
    format: 'epub', kind: 'document', title, author, language, isbnText: isbns.join(' '),
    cover: cover ? { name: cover.name } : null,
    assets: [...assets.values()].map((a) => ({ name: a.name, type: a.type, data: a.data })),
    books: [{ id: 'DOC', name: title, ord: 1, chapters: out }],
  };
}
