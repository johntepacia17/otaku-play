import { betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import {
  MIN_POSTER_WIDTH,
  describeImage,
  fetchImage,
  type AniListClient,
  type JikanClient,
} from '../images';
import {
  normalisePosterSpec,
  posterSpecSchema,
  validatePosterSpec,
  type PosterSpec,
} from './schemas';

export type CandidateSource = 'ANILIST' | 'JIKAN' | 'MAL_ARTICLE' | 'WEB';

export interface InspectedImage {
  url: string;
  source: CandidateSource;
  width: number;
  height: number;
  usable: boolean;
}

/** Mutable state of one agent run, shared by the tools. */
export class AgentSession {
  readonly inspected = new Map<string, InspectedImage>();
  submitted?: PosterSpec;
}

export function classifySource(url: string): CandidateSource {
  const { hostname, pathname } = new URL(url);
  if (hostname.endsWith('anilist.co')) return 'ANILIST';
  if (hostname.endsWith('myanimelist.net')) {
    return pathname.includes('/uploaded_files/') ? 'MAL_ARTICLE' : 'JIKAN';
  }
  return 'WEB';
}

export interface ToolDeps {
  anilist: AniListClient;
  jikan: JikanClient;
  fetchImpl?: typeof fetch;
}

/** The API rejects images above 5 MB, so larger files are described but not shown. */
const MAX_VISION_BYTES = 5 * 1024 * 1024;

export function createAgentTools(session: AgentSession, deps: ToolDeps) {
  const lookupArtwork = betaZodTool({
    name: 'lookup_artwork',
    description:
      'Look up an anime or manga on AniList by title or MAL id. Returns its canonical title, MAL id, studio, ' +
      'portrait cover URL and wide banner URL. Cover art is portrait and works best for the poster.',
    inputSchema: z.object({
      title: z.string().optional().describe('Title to search for (English or romaji).'),
      malId: z
        .number()
        .int()
        .optional()
        .describe('MyAnimeList id, when known. Preferred over title.'),
      type: z.enum(['ANIME', 'MANGA']).default('ANIME'),
    }),
    run: async ({ title, malId, type }) => {
      if (!title && !malId) return 'Provide a title or a malId.';
      const result = await deps.anilist.lookup({ search: title, malId, type });
      return result ? JSON.stringify(result) : 'No AniList match found.';
    },
  });

  const getMalPictures = betaZodTool({
    name: 'get_mal_pictures',
    description:
      'List up to 8 picture URLs MyAnimeList has for a title (covers and promotional art). ' +
      'These are often small; verify size with inspect_image.',
    inputSchema: z.object({
      malId: z.number().int(),
      type: z.enum(['anime', 'manga']).default('anime'),
    }),
    run: async ({ malId, type }) => {
      const urls = (await deps.jikan.pictures(malId, type)).slice(0, 8);
      return urls.length ? JSON.stringify(urls) : 'No pictures found for that id.';
    },
  });

  const inspectImage = betaZodTool({
    name: 'inspect_image',
    description:
      'Download an image URL, report its pixel size and orientation, and show it to you so you can verify it ' +
      'depicts the right anime. Always call this before using an image in submit_poster.',
    inputSchema: z.object({
      url: z.url().describe('Direct URL to an image file (jpg, png, webp).'),
    }),
    run: async ({ url }) => {
      let image;
      try {
        image = await fetchImage(url, deps.fetchImpl);
      } catch (error) {
        return `Could not use this image: ${error instanceof Error ? error.message : String(error)}`;
      }

      const usable = image.width >= MIN_POSTER_WIDTH;
      session.inspected.set(url, {
        url,
        source: classifySource(url),
        width: image.width,
        height: image.height,
        usable,
      });

      const summary = `${describeImage(image)}.${usable ? '' : ` TOO SMALL: needs at least ${MIN_POSTER_WIDTH}px wide, do not use it.`}`;
      const supportedType = /^image\/(jpeg|png|gif|webp)$/.test(image.contentType);
      if (!supportedType || image.data.length > MAX_VISION_BYTES) {
        return `${summary} (preview unavailable: ${supportedType ? 'file too large' : image.contentType})`;
      }
      return [
        { type: 'text', text: summary },
        {
          type: 'image',
          source: {
            type: 'base64',
            media_type: image.contentType as
              'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp',
            data: image.data.toString('base64'),
          },
        },
      ];
    },
  });

  const submitPoster = betaZodTool({
    name: 'submit_poster',
    description:
      'Submit the final poster spec. The image must already have been inspected with inspect_image. ' +
      'Returns "accepted" or a list of problems to fix before resubmitting.',
    inputSchema: posterSpecSchema,
    run: async (input) => {
      const spec = normalisePosterSpec(input);
      const problems = validatePosterSpec(spec);

      const inspected = session.inspected.get(spec.imageUrl);
      if (!inspected) {
        problems.push('imageUrl has not been checked with inspect_image. Inspect it first.');
      } else if (!inspected.usable) {
        problems.push(`imageUrl is too small (${inspected.width}px wide). Pick a larger image.`);
      }

      if (problems.length)
        return `Rejected. Fix these and call submit_poster again:\n- ${problems.join('\n- ')}`;
      session.submitted = spec;
      return 'accepted';
    },
  });

  return {
    lookupArtwork,
    getMalPictures,
    inspectImage,
    submitPoster,
    /** All runnable tools, in the order they are offered to the model. */
    all: [lookupArtwork, getMalPictures, inspectImage, submitPoster],
  };
}
