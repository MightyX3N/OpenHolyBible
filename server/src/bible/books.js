// Canonical 66 books: USFM id, English name, OpenBible.com audio abbreviation, chapter count.
export const BOOKS = [
  ['GEN', 'Genesis', 'Gen', 50], ['EXO', 'Exodus', 'Exo', 40], ['LEV', 'Leviticus', 'Lev', 27],
  ['NUM', 'Numbers', 'Num', 36], ['DEU', 'Deuteronomy', 'Deu', 34], ['JOS', 'Joshua', 'Jos', 24],
  ['JDG', 'Judges', 'Jdg', 21], ['RUT', 'Ruth', 'Rut', 4], ['1SA', '1 Samuel', '1Sa', 31],
  ['2SA', '2 Samuel', '2Sa', 24], ['1KI', '1 Kings', '1Ki', 22], ['2KI', '2 Kings', '2Ki', 25],
  ['1CH', '1 Chronicles', '1Ch', 29], ['2CH', '2 Chronicles', '2Ch', 36], ['EZR', 'Ezra', 'Ezr', 10],
  ['NEH', 'Nehemiah', 'Neh', 13], ['EST', 'Esther', 'Est', 10], ['JOB', 'Job', 'Job', 42],
  ['PSA', 'Psalms', 'Psa', 150], ['PRO', 'Proverbs', 'Pro', 31], ['ECC', 'Ecclesiastes', 'Ecc', 12],
  ['SNG', 'Song of Songs', 'Sng', 8], ['ISA', 'Isaiah', 'Isa', 66], ['JER', 'Jeremiah', 'Jer', 52],
  ['LAM', 'Lamentations', 'Lam', 5], ['EZK', 'Ezekiel', 'Ezk', 48], ['DAN', 'Daniel', 'Dan', 12],
  ['HOS', 'Hosea', 'Hos', 14], ['JOL', 'Joel', 'Jol', 3], ['AMO', 'Amos', 'Amo', 9],
  ['OBA', 'Obadiah', 'Oba', 1], ['JON', 'Jonah', 'Jon', 4], ['MIC', 'Micah', 'Mic', 7],
  ['NAM', 'Nahum', 'Nam', 3], ['HAB', 'Habakkuk', 'Hab', 3], ['ZEP', 'Zephaniah', 'Zep', 3],
  ['HAG', 'Haggai', 'Hag', 2], ['ZEC', 'Zechariah', 'Zec', 14], ['MAL', 'Malachi', 'Mal', 4],
  ['MAT', 'Matthew', 'Mat', 28], ['MRK', 'Mark', 'Mrk', 16], ['LUK', 'Luke', 'Luk', 24],
  ['JHN', 'John', 'Jhn', 21], ['ACT', 'Acts', 'Act', 28], ['ROM', 'Romans', 'Rom', 16],
  ['1CO', '1 Corinthians', '1Co', 16], ['2CO', '2 Corinthians', '2Co', 13], ['GAL', 'Galatians', 'Gal', 6],
  ['EPH', 'Ephesians', 'Eph', 6], ['PHP', 'Philippians', 'Php', 4], ['COL', 'Colossians', 'Col', 4],
  ['1TH', '1 Thessalonians', '1Th', 5], ['2TH', '2 Thessalonians', '2Th', 3], ['1TI', '1 Timothy', '1Ti', 6],
  ['2TI', '2 Timothy', '2Ti', 4], ['TIT', 'Titus', 'Tts', 3], ['PHM', 'Philemon', 'Phm', 1],
  ['HEB', 'Hebrews', 'Heb', 13], ['JAS', 'James', 'Jas', 5], ['1PE', '1 Peter', '1Pe', 5],
  ['2PE', '2 Peter', '2Pe', 3], ['1JN', '1 John', '1Jn', 5], ['2JN', '2 John', '2Jn', 1],
  ['3JN', '3 John', '3Jn', 1], ['JUD', 'Jude', 'Jud', 1], ['REV', 'Revelation', 'Rev', 22],
].map(([id, name, abbr, chapters], i) => ({ id, name, abbr, chapters, ord: i + 1 }));

export const BOOK_BY_ID = Object.fromEntries(BOOKS.map((b) => [b.id, b]));

// Extra spellings for reference parsing (English + Danish).
const ALIASES = {
  GEN: ['gen', 'ge', 'gn', '1 mos', '1. mosebog', 'første mosebog'], EXO: ['exod', 'ex', '2 mos', '2. mosebog'],
  LEV: ['lev', '3 mos', '3. mosebog'], NUM: ['num', '4 mos', '4. mosebog'], DEU: ['deut', 'dt', '5 mos', '5. mosebog'],
  JOS: ['josh', 'jos', 'josva', 'josvabogen'], JDG: ['judg', 'jdg', 'dommer', 'dommerbogen'], RUT: ['ruth', 'rut', 'ruths bog'],
  '1SA': ['1 sam', '1sam', '1 samuelsbog'], '2SA': ['2 sam', '2sam', '2 samuelsbog'], '1KI': ['1 kgs', '1 kings', '1 kongebog', '1 kong'],
  '2KI': ['2 kgs', '2 kings', '2 kongebog', '2 kong'], '1CH': ['1 chron', '1 chr', '1 krønikebog', '1 krøn'], '2CH': ['2 chron', '2 chr', '2 krønikebog', '2 krøn'],
  EZR: ['ezra', 'ezr'], NEH: ['neh', 'nehemias'], EST: ['esth', 'est', 'ester', 'esters bog'], JOB: ['job', 'jobs bog'],
  PSA: ['ps', 'psa', 'psalm', 'salme', 'salmerne', 'salmernes bog', 'sl'], PRO: ['prov', 'pr', 'ordsprogene', 'ordsp'],
  ECC: ['eccl', 'eccles', 'qoh', 'prædikeren', 'præd'], SNG: ['song', 'song of solomon', 'songs', 'sos', 'højsangen', 'højs'],
  ISA: ['isa', 'is', 'esajas', 'es'], JER: ['jer', 'jeremias'], LAM: ['lam', 'klagesangene', 'klages'], EZK: ['ezek', 'ezk', 'ezekiel', 'ez'],
  DAN: ['dan', 'daniels bog'], HOS: ['hos', 'hoseas'], JOL: ['joel', 'jl'], AMO: ['amos', 'am'], OBA: ['obad', 'ob', 'obadias'],
  JON: ['jonah', 'jon', 'jonas'], MIC: ['mic', 'mika'], NAM: ['nah', 'nahum'], HAB: ['hab', 'habakkuk'], ZEP: ['zeph', 'zef', 'sefanias'],
  HAG: ['hag', 'haggaj'], ZEC: ['zech', 'zac', 'zakarias'], MAL: ['mal', 'malakias'],
  MAT: ['matt', 'mt', 'matthew', 'matthæus', 'matt'], MRK: ['mark', 'mk', 'mrk', 'markus'], LUK: ['luke', 'lk', 'luk', 'lukas'],
  JHN: ['john', 'jn', 'jhn', 'johannes', 'joh'], ACT: ['acts', 'ac', 'apostlenes gerninger', 'apg'], ROM: ['rom', 'ro', 'romerbrevet'],
  '1CO': ['1 cor', '1cor', '1 korintherbrev', '1 kor'], '2CO': ['2 cor', '2cor', '2 korintherbrev', '2 kor'], GAL: ['gal', 'galaterbrevet'],
  EPH: ['eph', 'ef', 'efeserbrevet'], PHP: ['phil', 'php', 'filipperbrevet', 'fil'], COL: ['col', 'kol', 'kolossenserbrevet'],
  '1TH': ['1 thess', '1 thes', '1 thessalonikerbrev', '1 thess'], '2TH': ['2 thess', '2 thes', '2 thessalonikerbrev'],
  '1TI': ['1 tim', '1 timotheusbrev'], '2TI': ['2 tim', '2 timotheusbrev'], TIT: ['tit', 'titusbrevet'], PHM: ['philem', 'phm', 'filemonbrevet', 'filem'],
  HEB: ['heb', 'hebræerbrevet', 'hebr'], JAS: ['jas', 'jacob', 'jakobsbrev', 'jak'], '1PE': ['1 pet', '1 pt', '1 petersbrev', '1 pet'],
  '2PE': ['2 pet', '2 pt', '2 petersbrev'], '1JN': ['1 john', '1 jn', '1 johannesbrev', '1 joh'], '2JN': ['2 john', '2 jn', '2 johannesbrev', '2 joh'],
  '3JN': ['3 john', '3 jn', '3 johannesbrev', '3 joh'], JUD: ['jude', 'jud', 'judasbrev', 'judas'], REV: ['rev', 'revelations', 'rv', 'åbenbaringen', 'åb', 'johannes’ åbenbaring'],
};

const norm = (s) => s.toLowerCase().replace(/\./g, '').replace(/^([1-3])\s*(st|nd|rd|th|e|en|ste|ma|ère|er|º)\s+/, '$1 ').replace(/^(i{1,3})\s+/, (m, r) => `${r.length} `).replace(/^(first|second|third)\s+/, (m, w) => `${{ first: 1, second: 2, third: 3 }[w]} `).replace(/\s+/g, ' ').trim();

const NAME_INDEX = new Map();
for (const b of BOOKS) {
  NAME_INDEX.set(norm(b.name), b.id);
  NAME_INDEX.set(norm(b.id), b.id);
  for (const a of ALIASES[b.id] || []) NAME_INDEX.set(norm(a), b.id);
}

export function addBookNames(names) { // names: [{book_id, name}]
  for (const n of names) if (n.name) NAME_INDEX.set(norm(n.name), n.book_id);
}

export function bookIdFromName(name) {
  return NAME_INDEX.get(norm(name)) || null;
}

/** Parse references like "John 3:16", "Genesis 1:1-3", "1 John 1:1–2", "Ps 23". */
export function parseReference(text) {
  const m = String(text).trim().match(/^((?:[1-3]|I{1,3})?\.?\s*[\p{L}’'][\p{L}’'\s.]*?)\s*(\d+)(?:\s*[:.,]\s*(\d+)(?:\s*[-–—]\s*(\d+))?)?\s*$/u);
  if (!m) return null;
  const book = bookIdFromName(m[1]);
  if (!book) return null;
  const chapter = +m[2];
  const verse = m[3] ? +m[3] : null;
  const verseEnd = m[4] ? +m[4] : verse;
  return { book, chapter, verse, verseEnd };
}

export function formatReference(r, bookName) {
  const name = bookName || BOOK_BY_ID[r.book]?.name || r.book;
  if (!r.verse) return `${name} ${r.chapter}`;
  return `${name} ${r.chapter}:${r.verse}${r.verseEnd && r.verseEnd !== r.verse ? `–${r.verseEnd}` : ''}`;
}
