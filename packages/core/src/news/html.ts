import * as cheerio from 'cheerio';

/** Decodes HTML entities (MAL double-escapes feed descriptions, e.g. "&amp;rsquo;"). */
export function decodeEntities(input: string): string {
  return cheerio.load(`<body>${input}</body>`)('body').text();
}

/** Code points above Latin-1 that Windows-1252 can still store (its 0x80-0x9F block). */
const WIN1252_EXTRAS = new Set([
  0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152,
  0x017d, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a,
  0x0153, 0x017e, 0x0178,
]);

const isWin1252 = (code: number) =>
  code === 0x0a ||
  (code >= 0x20 && code <= 0x7e) ||
  (code >= 0xa0 && code <= 0xff) ||
  WIN1252_EXTRAS.has(code);

/**
 * Local Postgres clusters created on a Windows machine can be WIN1252, which rejects characters such as
 * "☆" or Japanese text. Swap those for spaces so one odd character cannot fail a whole ingest or scrape.
 * Plain text is untouched on UTF8 databases too, since only exotic symbols are affected.
 */
export function toDbSafeText(input: string): string {
  let out = '';
  for (const ch of input) out += isWin1252(ch.codePointAt(0) ?? 0) ? ch : ' ';
  return out.replace(/ {2,}/g, ' ');
}

export function collapseWhitespace(input: string): string {
  return input.replace(/\s+/g, ' ').trim();
}
