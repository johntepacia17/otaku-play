import type { ImageFocus } from './image-layout';
/**
 * Poster canvas and design tokens for the OtakuPlay house style (4:5 portrait, Facebook feed):
 * brand masthead across the top, story block (tag, headline, subtitle) bottom-left beside a blue bar.
 */
export const POSTER = {
  width: 1080,
  height: 1350,
  padding: 72,
  masthead: {
    top: 52,
    /** Same size as the original brand footer. */
    fontSize: 30,
    /** Space between the brand row and the rule under it. */
    ruleGap: 22,
  },
  /** Vertical blue bar to the left of the story block. */
  accentBar: { width: 8, gap: 36 },
  /** Bottom inset of the story block. */
  storyBottom: 72,
  headline: {
    minSize: 64,
    maxSize: 132,
    maxLines: 4,
    lineHeight: 1.04,
    fontFamily: "var(--font-poster), 'Barlow Semi Condensed', 'Arial Narrow', sans-serif",
    weight: 800,
  },
  colors: {
    text: '#ffffff',
    highlight: '#4db8ff',
    muted: 'rgba(255,255,255,0.82)',
    pillBg: 'rgba(255,255,255,0.28)',
    divider: 'rgba(255,255,255,0.7)',
  },
  /** Fraction of the poster height covered by the bottom gradient. */
  gradientCoverage: 0.56,
  /** Fraction of the poster height covered by the top fade behind the masthead. */
  topGradientCoverage: 0.2,
} as const;

export interface PosterProps {
  imageUrl: string;
  /** Natural pixel size of the image; enables focus/zoom cropping. Falls back to centred cover. */
  imageSize?: { width: number; height: number } | null;
  focus?: ImageFocus | null;
  tag: string;
  headline: string;
  highlight?: string | null;
  subtitle?: string | null;
  brandName: string;
  brandHandle: string;
}

/**
 * Season-ranking poster (same 1080x1350 canvas): a hero block for #1 on top of its own art,
 * then #2..#N as compact rows. Heights add up to the canvas: 664 + 630 rows + footer.
 */
export const RANKING = {
  padding: 64,
  background: '#07090f',
  /** Hero art covers y 0..height; its text column and cover live between contentTop and contentBottom. */
  hero: {
    height: 650,
    contentTop: 150,
    contentBottom: 640,
    coverWidth: 320,
    coverHeight: 452,
    gap: 48,
  },
  rows: { top: 664, height: 630, maxRowHeight: 150 },
  footer: { bottom: 18, fontSize: 20 },
  headline: { minSize: 52, maxSize: 84, maxLines: 2, lineHeight: 1.04 },
} as const;

/** Anything the ranking poster needs about one anime; the caller maps its own rows to this. */
export interface RankingPosterItem {
  rank: number;
  /** Main line (English title unless edited). */
  displayTitle: string;
  /** Romaji title; shown muted underneath when it differs from `displayTitle`. */
  title: string;
  score: number;
  coverUrl: string | null;
  type?: string | null;
  studio?: string | null;
  /** Weekly charts: places moved since last week, positive = up (null = new or no earlier week). Leave undefined to hide it. */
  rankChange?: number | null;
  /** Small outlined pill beside the title, e.g. "FIRST EP". */
  badge?: string | null;
}

export interface RankingPosterProps {
  /** Art behind the hero block. Blurred when it is too small to look sharp at poster size. */
  heroImageUrl: string | null;
  heroImageSize?: { width: number; height: number } | null;
  focus?: ImageFocus | null;
  tag: string;
  headline: string;
  highlight?: string | null;
  /** Rank 1 first; the rest follow in order. */
  items: RankingPosterItem[];
  /** e.g. "Scores: MyAnimeList · as of Oct 3, 2026". */
  sourceNote: string;
  /** Bottom-left footer text; defaults to the season ranking line. Empty text (with an empty `sourceNote`) hides the footer. */
  footerNote?: string;
  /** Replaces "NO. 1" above the champion's title, e.g. "2ND WEEK AT #1". */
  championBadge?: string | null;
  brandName: string;
  brandHandle: string;
}

/**
 * Anime recommendation poster (same 1080x1350 canvas): the pick fills the poster over its own art, the
 * anime it is recommended to sits in a compact "If you liked" strip on top. The block under the strip
 * flows (divider, tag, headline, pick) and the pick block is pushed to the bottom, so a one- or two-line
 * headline never changes where the cover ends.
 */
export const RECOMMENDATION = {
  padding: 64,
  background: '#07090f',
  liked: { top: 138, height: 190, thumbWidth: 110, thumbHeight: 156, padding: 17 },
  /** Vertical extent of the flowing block under the strip: top inset, and inset from the bottom edge. */
  flow: { top: 344, bottom: 62 },
  /** The cover is 5:7 at full height; it may shrink to `minCoverHeight` when a two-line headline needs room. */
  pick: { coverWidth: 420, coverHeight: 588, minCoverHeight: 480, gap: 40 },
  headline: { minSize: 44, maxSize: 104, maxLines: 2, lineHeight: 1.04 },
  /** Title sizes are fitted into these line counts. */
  likedTitle: { minSize: 28, maxSize: 40, maxLines: 2, lineHeight: 1.08 },
  pickTitle: { minSize: 36, maxSize: 64, maxLines: 3, lineHeight: 1.06 },
} as const;

/** One anime on the recommendation poster; the caller maps its stored card to this. */
export interface RecommendationPosterAnime {
  /** Main line (English title unless edited). */
  displayTitle: string;
  /** Romaji title; shown muted underneath when it differs from `displayTitle`. */
  title: string;
  year: number | null;
  /** Uppercase MAL media type, e.g. "TV". */
  type: string | null;
  episodes: number | null;
  score: number | null;
  coverUrl: string | null;
  genres?: string[];
}

export interface RecommendationPosterProps {
  /** Art behind the whole poster. Blurred when it is too small to look sharp at poster size. */
  heroImageUrl: string | null;
  heroImageSize?: { width: number; height: number } | null;
  focus?: ImageFocus | null;
  tag: string;
  headline: string;
  highlight?: string | null;
  /** The anime the viewer already likes ("If you liked…"). */
  liked: RecommendationPosterAnime;
  /** The recommendation ("…then you might like"). */
  pick: RecommendationPosterAnime;
  brandName: string;
  brandHandle: string;
}

/**
 * "On this day" anniversary poster (same 1080x1350 canvas): a tilted polaroid of the cover next to a
 * tear-off calendar page with the premiere date, then "20 YEARS AGO TODAY", the title and a timeline.
 * Memory zone and story block are positioned independently so a long title never moves the polaroid.
 */
export const ANNIVERSARY = {
  padding: 64,
  background: '#07090f',
  polaroid: {
    left: 96,
    top: 178,
    photoWidth: 340,
    photoHeight: 476,
    border: 22,
    bottomBorder: 84,
    tilt: -4,
  },
  calendar: { left: 588, top: 206, width: 400, height: 500, tilt: 3 },
  /** Vertical extent of the story block: top inset, and inset from the bottom edge (room for the timeline). */
  story: { top: 800, bottom: 158 },
  timeline: { bottom: 62, height: 70 },
  headline: { minSize: 56, maxSize: 108, maxLines: 2, lineHeight: 1.04 },
  title: { minSize: 34, maxSize: 60, maxLines: 2, lineHeight: 1.06 },
} as const;

/** The anime on the anniversary poster; the caller maps its stored card to this. */
export interface AnniversaryPosterAnime {
  /** Main line (English title unless edited). */
  displayTitle: string;
  /** Romaji title; shown muted underneath when it differs from `displayTitle`. */
  title: string;
  /** Uppercase media type, e.g. "TV" or "MOVIE". */
  type: string | null;
  episodes: number | null;
  studio: string | null;
  coverUrl: string | null;
}

export interface AnniversaryPosterProps {
  /** Art behind the whole poster. Blurred when it is too small to look sharp at poster size. */
  heroImageUrl: string | null;
  heroImageSize?: { width: number; height: number } | null;
  focus?: ImageFocus | null;
  tag: string;
  headline: string;
  highlight?: string | null;
  anime: AnniversaryPosterAnime;
  /** Premiere date, "YYYY-MM-DD". */
  premiered: string;
  /** The day being remembered, "YYYY-MM-DD"; its year ends the timeline. */
  forDate: string;
  brandName: string;
  brandHandle: string;
}

/**
 * Curated list poster set (same 1080x1350 canvas, several images): a cover with the list title and a fan of
 * covers, then pages of up to `rowsPerPage` banner cards. Page heights add up: header, rows with gaps, footer.
 */
export const CURATED_LIST = {
  padding: 56,
  background: '#07090f',
  /** Compact layout (upcoming season): must match UPCOMING_PAGE_SIZE in core. */
  rowsPerPage: 4,
  /** Centered header: tag kicker, headline (fitted to two lines), range line. */
  header: {
    top: 128,
    height: 220,
    headline: { minSize: 36, maxSize: 64, maxLines: 2, lineHeight: 1.04 },
  },
  rows: { top: 360, height: 214, gap: 18 },
  /** Banner card: a blue number strip on the left, text over a dark fade, score panel on the right. */
  row: {
    radius: 16,
    numberWidth: 78,
    textGap: 26,
    scorePanelWidth: 214,
    scoreInset: 22,
  },
  footer: { bottom: 22, fontSize: 24 },
  /** Cover image: the text block sits between these offsets from the top and bottom. */
  cover: { top: 150, bottom: 112 },
  /** The follow card under a short last page never grows past this. */
  followMaxHeight: 380,
  headline: { minSize: 64, maxSize: 124, maxLines: 3, lineHeight: 1.04 },
  title: { minSize: 34, maxSize: 48, maxLines: 2, lineHeight: 1.06 },
} as const;

/** One anime row on a list page; the caller maps its stored card to this. */
export interface CuratedListPosterItem {
  /** Main line (English title unless edited). */
  displayTitle: string;
  /** Romaji title; shown muted underneath when it differs from `displayTitle`. */
  title: string;
  year: number | null;
  /** Uppercase MAL media type, e.g. "TV". */
  type: string | null;
  episodes: number | null;
  score: number | null;
  /** Premiere date shown in the panel instead of the score ("Jan 10", "January", "TBA"); set it to show dates. */
  dateLabel?: string | null;
  /** Small caps line under the date ("Sun · 17:00 JST", "Date TBA"). */
  dateSub?: string | null;
  coverUrl: string | null;
  /** Wide AniList art behind the card; the cover (blurred) is used when absent. */
  bannerUrl?: string | null;
  /** Full-page art for the one-anime-per-page layout; falls back to the cover. */
  artUrl?: string | null;
  genres?: string[];
}

interface CuratedListArtProps {
  /** Art behind the whole poster. Blurred when it is too small to look sharp at poster size. */
  heroImageUrl: string | null;
  heroImageSize?: { width: number; height: number } | null;
  focus?: ImageFocus | null;
  brandName: string;
  brandHandle: string;
}

export interface CuratedListCoverProps extends CuratedListArtProps {
  tag: string;
  headline: string;
  highlight?: string | null;
  /** How many anime the whole list has ("12 TITLES"). */
  total: number;
}

export interface CuratedListPageProps extends CuratedListArtProps {
  /** Small kicker above the headline, e.g. "RECOMMENDATIONS". */
  tag: string;
  /** The list's headline, centered above the cards. */
  listTitle: string;
  /** The anime on this page, at most `CURATED_LIST.rowsPerPage`. */
  items: CuratedListPosterItem[];
  /** Position of the first row in the whole list, 1-based. */
  firstNumber: number;
  /** How many anime the whole list has. */
  total: number;
  /** This image's place in the set (the cover is 1) and the set's size, for the footer ("2/3"). */
  position: number;
  pageCount: number;
  /** `full` (default for lists): one anime fills the page. `rows`: up to four compact cards (upcoming). */
  layout?: 'rows' | 'full';
}
