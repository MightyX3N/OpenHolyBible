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

// Verses in each chapter (the usual English numbering, 31,102 verses). Used to check Bibles read from PDFs and text files.
const VERSE_COUNTS = {
  'GEN': '31 25 24 26 32 22 24 22 29 32 32 20 18 24 21 16 27 33 38 18 34 24 20 67 34 35 46 22 35 43 55 32 20 31 29 43 36 30 23 23 57 38 34 34 28 34 31 22 33 26',
  'EXO': '22 25 22 31 23 30 25 32 35 29 10 51 22 31 27 36 16 27 25 26 36 31 33 18 40 37 21 43 46 38 18 35 23 35 35 38 29 31 43 38',
  'LEV': '17 16 17 35 19 30 38 36 24 20 47 8 59 57 33 34 16 30 37 27 24 33 44 23 55 46 34',
  'NUM': '54 34 51 49 31 27 89 26 23 36 35 16 33 45 41 50 13 32 22 29 35 41 30 25 18 65 23 31 40 16 54 42 56 29 34 13',
  'DEU': '46 37 29 49 33 25 26 20 29 22 32 32 18 29 23 22 20 22 21 20 23 30 25 22 19 19 26 68 29 20 30 52 29 12',
  'JOS': '18 24 17 24 15 27 26 35 27 43 23 24 33 15 63 10 18 28 51 9 45 34 16 33',
  'JDG': '36 23 31 24 31 40 25 35 57 18 40 15 25 20 20 31 13 31 30 48 25',
  'RUT': '22 23 18 22',
  '1SA': '28 36 21 22 12 21 17 22 27 27 15 25 23 52 35 23 58 30 24 42 15 23 29 22 44 25 12 25 11 31 13',
  '2SA': '27 32 39 12 25 23 29 18 13 19 27 31 39 33 37 23 29 33 43 26 22 51 39 25',
  '1KI': '53 46 28 34 18 38 51 66 28 29 43 33 34 31 34 34 24 46 21 43 29 53',
  '2KI': '18 25 27 44 27 33 20 29 37 36 21 21 25 29 38 20 41 37 37 21 26 20 37 20 30',
  '1CH': '54 55 24 43 26 81 40 40 44 14 47 40 14 17 29 43 27 17 19 8 30 19 32 31 31 32 34 21 30',
  '2CH': '17 18 17 22 14 42 22 18 31 19 23 16 22 15 19 14 19 34 11 37 20 12 21 27 28 23 9 27 36 27 21 33 25 33 27 23',
  'EZR': '11 70 13 24 17 22 28 36 15 44',
  'NEH': '11 20 32 23 19 19 73 18 38 39 36 47 31',
  'EST': '22 23 15 17 14 14 10 17 32 3',
  'JOB': '22 13 26 21 27 30 21 22 35 22 20 25 28 22 35 22 16 21 29 29 34 30 17 25 6 14 23 28 25 31 40 22 33 37 16 33 24 41 30 24 34 17',
  'PSA': '6 12 8 8 12 10 17 9 20 18 7 8 6 7 5 11 15 50 14 9 13 31 6 10 22 12 14 9 11 12 24 11 22 22 28 12 40 22 13 17 13 11 5 26 17 11 9 14 20 23 19 9 6 7 23 13 11 11 17 12 8 12 11 10 13 20 7 35 36 5 24 20 28 23 10 12 20 72 13 19 16 8 18 12 13 17 7 18 52 17 16 15 5 23 11 13 12 9 9 5 8 28 22 35 45 48 43 13 31 7 10 10 9 8 18 19 2 29 176 7 8 9 4 8 5 6 5 6 8 8 3 18 3 3 21 26 9 8 24 13 10 7 12 15 21 10 20 14 9 6',
  'PRO': '33 22 35 27 23 35 27 36 18 32 31 28 25 35 33 33 28 24 29 30 31 29 35 34 28 28 27 28 27 33 31',
  'ECC': '18 26 22 16 20 12 29 17 18 20 10 14',
  'SNG': '17 17 11 16 16 13 13 14',
  'ISA': '31 22 26 6 30 13 25 22 21 34 16 6 22 32 9 14 14 7 25 6 17 25 18 23 12 21 13 29 24 33 9 20 24 17 10 22 38 22 8 31 29 25 28 28 25 13 15 22 26 11 23 15 12 17 13 12 21 14 21 22 11 12 19 12 25 24',
  'JER': '19 37 25 31 31 30 34 22 26 25 23 17 27 22 21 21 27 23 15 18 14 30 40 10 38 24 22 17 32 24 40 44 26 22 19 32 21 28 18 16 18 22 13 30 5 28 7 47 39 46 64 34',
  'LAM': '22 22 66 22 22',
  'EZK': '28 10 27 17 17 14 27 18 11 22 25 28 23 23 8 63 24 32 14 49 32 31 49 27 17 21 36 26 21 26 18 32 33 31 15 38 28 23 29 49 26 20 27 31 25 24 23 35',
  'DAN': '21 49 30 37 31 28 28 27 27 21 45 13',
  'HOS': '11 23 5 19 15 11 16 14 17 15 12 14 16 9',
  'JOL': '20 32 21',
  'AMO': '15 16 15 13 27 14 17 14 15',
  'OBA': '21',
  'JON': '17 10 10 11',
  'MIC': '16 13 12 13 15 16 20',
  'NAM': '15 13 19',
  'HAB': '17 20 19',
  'ZEP': '18 15 20',
  'HAG': '15 23',
  'ZEC': '21 13 10 14 11 15 14 23 17 12 17 14 9 21',
  'MAL': '14 17 18 6',
  'MAT': '25 23 17 25 48 34 29 34 38 42 30 50 58 36 39 28 27 35 30 34 46 46 39 51 46 75 66 20',
  'MRK': '45 28 35 41 43 56 37 38 50 52 33 44 37 72 47 20',
  'LUK': '80 52 38 44 39 49 50 56 62 42 54 59 35 35 32 31 37 43 48 47 38 71 56 53',
  'JHN': '51 25 36 54 47 71 53 59 41 42 57 50 38 31 27 33 26 40 42 31 25',
  'ACT': '26 47 26 37 42 15 60 40 43 48 30 25 52 28 41 40 34 28 41 38 40 30 35 27 27 32 44 31',
  'ROM': '32 29 31 25 21 23 25 39 33 21 36 21 14 23 33 27',
  '1CO': '31 16 23 21 13 20 40 13 27 33 34 31 13 40 58 24',
  '2CO': '24 17 18 18 21 18 16 24 15 18 33 21 14',
  'GAL': '24 21 29 31 26 18',
  'EPH': '23 22 21 32 33 24',
  'PHP': '30 30 21 23',
  'COL': '29 23 25 18',
  '1TH': '10 20 13 18 28',
  '2TH': '12 17 18',
  '1TI': '20 15 16 16 25 21',
  '2TI': '18 26 17 22',
  'TIT': '16 15 15',
  'PHM': '25',
  'HEB': '14 18 19 16 14 20 28 13 28 39 40 29 25',
  'JAS': '27 26 18 17 20',
  '1PE': '25 25 22 19 14',
  '2PE': '21 22 18',
  '1JN': '10 29 24 21 21',
  '2JN': '13',
  '3JN': '14',
  'JUD': '25',
  'REV': '20 29 22 11 14 17 17 13 21 11 19 17 18 20 8 21 18 24 21 15 27 21',
};
export const VERSES = Object.fromEntries(Object.entries(VERSE_COUNTS).map(([b, s]) => [b, s.split(' ').map(Number)]));

// verses that many modern translations leave out of the text (they are in footnotes), so a gap there is expected
export const OFTEN_LEFT_OUT = new Set(['MAT.17.21', 'MAT.18.11', 'MAT.23.14', 'MRK.7.16', 'MRK.9.44', 'MRK.9.46', 'MRK.11.26', 'MRK.15.28', 'LUK.17.36',
  'LUK.23.17', 'JHN.5.4', 'ACT.8.37', 'ACT.15.34', 'ACT.24.7', 'ACT.24.8', 'ACT.28.29', 'ROM.16.24']);
