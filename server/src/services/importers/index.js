// Which reader handles an uploaded file. PDFs keep their own path (pdf.js: text layer, OCR, splitting).
import fs from 'node:fs';
import JSZip from 'jszip';
import { readEpub } from './epub.js';
import { readBibleFiles, sniffBibleText } from './bible.js';

export const ACCEPT = ['.pdf', '.epub', '.usfm', '.sfm', '.usx', '.xml', '.osis', '.zip', '.txt'];

/** 'pdf' | 'epub' | 'bible-zip' | 'bible-text' | null */
export async function sniffFile(file) {
  const fd = fs.openSync(file, 'r'); const head = Buffer.alloc(4096);
  const n = fs.readSync(fd, head, 0, 4096, 0); fs.closeSync(fd);
  const h = head.subarray(0, n);
  if (h.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (h[0] === 0x50 && h[1] === 0x4b) {
    // EPUBs start with an uncompressed "mimetype" entry; check the archive itself to be sure
    try {
      const zip = await JSZip.loadAsync(fs.readFileSync(file));
      if (zip.file('META-INF/container.xml')) return 'epub';
      for (const name of Object.keys(zip.files)) if (/\.(usfm|sfm|usx|xml|osis|ptx|txt)$/i.test(name)) return 'bible-zip';
    } catch {}
    return null;
  }
  const text = h.toString('utf8').replace(/^﻿/, '');
  return sniffBibleText(text) ? 'bible-text' : null;
}

/** Reads a non-PDF upload into {format, kind, title, author, language, cover, assets, books, problems} */
export async function importFile(file, kind) {
  if (kind === 'epub') return { problems: [], ...(await readEpub(fs.readFileSync(file))) };
  let files = [];
  if (kind === 'bible-zip') {
    const zip = await JSZip.loadAsync(fs.readFileSync(file));
    for (const [name, entry] of Object.entries(zip.files)) {
      if (entry.dir || !/\.(usfm|sfm|usx|xml|osis|ptx|txt)$/i.test(name) || /(^|\/)(__MACOSX|\.)/.test(name)) continue;
      files.push({ name, text: (await entry.async('string')).replace(/^﻿/, '') });
    }
    files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  } else files = [{ name: file, text: fs.readFileSync(file, 'utf8').replace(/^﻿/, '') }];
  const r = await readBibleFiles(files);
  if (!r || !r.books.length) throw new Error('No Bible books were found in this file.');
  return { problems: r.problems || [], author: null, cover: null, assets: [], ...r };
}
