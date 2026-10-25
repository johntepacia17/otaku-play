import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { z } from 'zod';

/**
 * Resolves a relative path against the monorepo root (the nearest package.json with `workspaces`),
 * so the web app, the worker and scripts, which run from different folders, share one storage dir.
 */
function fromRepoRoot(path: string): string {
  if (isAbsolute(path)) return path;
  for (let dir = process.cwd(); ; dir = dirname(dir)) {
    const pkg = join(dir, 'package.json');
    if (existsSync(pkg)) {
      try {
        if ('workspaces' in (JSON.parse(readFileSync(pkg, 'utf8')) as object)) {
          return resolve(dir, path);
        }
      } catch {
        // unreadable package.json: keep walking up
      }
    }
    if (dirname(dir) === dir) return resolve(path);
  }
}

const bool = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error']).default('info'),
  DATABASE_URL: z.string().url(),

  // Public URL of the web app; the worker loads /render/* from here to screenshot posters.
  APP_URL: z.string().url().default('http://localhost:3000'),
  RENDER_SECRET: z.string().min(16),

  // AI. Optional: without a key, posters are made from Claude Code with the /make-poster skill.
  ANTHROPIC_API_KEY: z.string().optional(), // empty string (`KEY=` in .env) counts as unset
  ANTHROPIC_MODEL: z.string().default('claude-sonnet-5-5'),

  // Optional official MyAnimeList API client id (myanimelist.net/apiconfig) for season rankings; Jikan is used without it.
  MAL_CLIENT_ID: z.string().optional(), // empty string (`MAL_CLIENT_ID=` in .env) counts as unset

  // Facebook
  FB_PAGE_ID: z.string().min(1),
  FB_PAGE_ACCESS_TOKEN: z.string().min(1),
  FB_GRAPH_VERSION: z.string().default('v23.0'),
  FB_DRY_RUN: bool,

  // Storage
  STORAGE_DIR: z.string().default('./storage').transform(fromRepoRoot),

  // Scheduling
  INGEST_CRON: z.string().default('*/30 * * * *'),
  // Weekly "top new anime" ranking drafts (Sunday 03:00 UTC); an empty value turns the schedule off.
  WEEKLY_RANKING_CRON: z.string().default('0 3 * * 0'),
  // Also make the no-sequels variant of the weekly ranking.
  WEEKLY_RANKING_NO_SEQUELS: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),

  // Optional Canva export
  CANVA_CLIENT_ID: z.string().optional(),
  CANVA_CLIENT_SECRET: z.string().optional(),
  // Must match a redirect URL registered in the Canva Developer Portal. Defaults to APP_URL + /api/canva/callback.
  CANVA_REDIRECT_URI: z.string().url().optional(),

  // Dashboard admin login
  ADMIN_EMAIL: z.string().email(),
  ADMIN_PASSWORD_HASH: z.string().min(1),
  AUTH_SECRET: z.string().min(16),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/** Parses and caches process.env; throws a readable error listing every invalid variable. */
export function getEnv(source: NodeJS.ProcessEnv = process.env): Env {
  if (source === process.env && cached) return cached;
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  if (source === process.env) cached = parsed.data;
  return parsed.data;
}
