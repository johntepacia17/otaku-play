import { z } from 'zod';

/** What the model submits through the `submit_poster` tool. */
export const posterSpecSchema = z.object({
  tag: z
    .string()
    .max(20)
    .default('NEWS')
    .describe('Short label shown in the pill above the headline, e.g. NEWS, TRAILER, RELEASE.'),
  headline: z
    .string()
    .min(10)
    .max(90)
    .describe('Uppercase poster headline, 6-10 words, punchy and factual.'),
  highlight: z
    .string()
    .min(2)
    .describe(
      'Exact contiguous phrase copied from the headline that is rendered in blue (2-4 words).',
    ),
  subtitle: z.string().max(100).describe('One supporting line, 14 words or fewer.'),
  animeTitle: z.string().describe('Main anime/manga title the story is about.'),
  imageUrl: z
    .url()
    .describe(
      'URL of a background image you inspected with inspect_image and judged to match the anime.',
    ),
  focus: z
    .object({
      x: z
        .number()
        .min(0)
        .max(1)
        .describe('Horizontal position of the main subject (0 = left edge, 1 = right edge).'),
      y: z
        .number()
        .min(0)
        .max(1)
        .describe("Vertical position of the main subject's face or centre (0 = top, 1 = bottom)."),
      zoom: z
        .number()
        .min(1)
        .max(2.5)
        .describe('1 = show the whole image; 1.3-1.8 crops in on the subject.'),
    })
    .default({ x: 0.5, y: 0.5, zoom: 1 })
    .describe(
      'Where the main subject is, so the poster can crop the art to keep it between the brand bar and the headline. ' +
        'The top 10% holds the brand bar and the bottom 45% is covered by the headline, so if the subject sits in ' +
        'the lower half of the image, set its face position here and zoom in.',
    ),
  imageCredit: z
    .string()
    .describe('Where the image came from, e.g. "AniList", "Official website".'),
  caption: z
    .string()
    .max(700)
    .describe(
      'Facebook caption: 3-4 one-sentence blocks separated by a blank line (hook with one emoji, core fact, context, ' +
        'engagement question), facts from the article only. No hashtags in it.',
    ),
  hashtags: z.array(z.string()).min(3).max(8).describe('Hashtags including the leading #.'),
});

export type PosterSpec = z.infer<typeof posterSpecSchema>;

const WORD_LIMITS = { headline: [4, 12], subtitle: [0, 16] } as const;

const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

/**
 * Semantic checks that JSON Schema cannot express. Returns a list of problems the
 * model can act on, or an empty list when the spec is acceptable.
 */
export function validatePosterSpec(spec: PosterSpec): string[] {
  const problems: string[] = [];

  const headlineWords = wordCount(spec.headline);
  if (headlineWords < WORD_LIMITS.headline[0] || headlineWords > WORD_LIMITS.headline[1]) {
    problems.push(
      `headline must be ${WORD_LIMITS.headline[0]}-${WORD_LIMITS.headline[1]} words (got ${headlineWords}).`,
    );
  }
  if (spec.headline !== spec.headline.toUpperCase()) {
    problems.push('headline must be fully uppercase.');
  }
  if (!spec.headline.toLowerCase().includes(spec.highlight.trim().toLowerCase())) {
    problems.push('highlight must be an exact contiguous phrase from the headline.');
  } else if (wordCount(spec.highlight) > 5) {
    problems.push('highlight should be at most 5 words.');
  }
  if (wordCount(spec.subtitle) > WORD_LIMITS.subtitle[1]) {
    problems.push(`subtitle must be at most ${WORD_LIMITS.subtitle[1]} words.`);
  }
  if (spec.hashtags.some((h) => !/^#\w+$/.test(h))) {
    problems.push(
      'every hashtag must start with # and contain only letters, digits or underscores.',
    );
  }
  if (/#\w+/.test(spec.caption)) {
    problems.push('caption must not contain hashtags; put them in hashtags.');
  }
  return problems;
}

/** Normalises harmless formatting differences before validation. */
export function normalisePosterSpec(spec: PosterSpec): PosterSpec {
  return {
    ...spec,
    tag: spec.tag.trim().toUpperCase() || 'NEWS',
    headline: spec.headline.trim().replace(/\s+/g, ' ').toUpperCase(),
    highlight: spec.highlight.trim().toUpperCase(),
    hashtags: spec.hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)),
  };
}
