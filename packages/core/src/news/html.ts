import * as cheerio from 'cheerio';

/** Decodes HTML entities (MAL double-escapes feed descriptions, e.g. "&amp;rsquo;"). */
export function decodeEntities(input: string): string {
  return cheerio.load(`<body>${input}</body>`)('body').text();
}

export function collapseWhitespace(input: string): string {
  return input.replace(/\s+/g, ' ').trim();
}
