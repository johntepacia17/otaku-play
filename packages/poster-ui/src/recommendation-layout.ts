/** "2005 · TV · 26 EPS"; parts MyAnimeList does not know are left out. */
export function animeMetaLine(anime: {
  year: number | null;
  type: string | null;
  episodes: number | null;
}): string {
  return [
    anime.year,
    anime.type,
    anime.episodes ? `${anime.episodes} ${anime.episodes === 1 ? 'EP' : 'EPS'}` : null,
  ]
    .filter((part) => part !== null && part !== '')
    .join(' · ');
}

/** Two decimals like MyAnimeList, or "N/A" for titles with too few ratings to have a score. */
export function formatScore(score: number | null | undefined): string {
  return typeof score === 'number' && Number.isFinite(score) ? score.toFixed(2) : 'N/A';
}

/**
 * Title size that fits `maxLines` lines in `width` px for typical condensed mixed-case text, used before the
 * measured fit has run (server render, slow hydration). It errs small; the measured fit then takes over.
 */
export function estimateTitleSize(
  title: string,
  {
    width,
    maxLines,
    minSize,
    maxSize,
  }: { width: number; maxLines: number; minSize: number; maxSize: number },
): number {
  const charWidth = 0.46; // em, Barlow Semi Condensed bold, mixed case incl. spaces
  const size = Math.floor((width * maxLines * 0.82) / (Math.max(1, title.length) * charWidth));
  return Math.min(maxSize, Math.max(minSize, size));
}
