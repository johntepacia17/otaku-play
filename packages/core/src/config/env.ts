import { z } from 'zod';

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

  // AI
  ANTHROPIC_API_KEY: z.string().min(1),
  ANTHROPIC_MODEL: z.string().default('claude-sonnet-5-5'),

  // Facebook
  FB_PAGE_ID: z.string().min(1),
  FB_PAGE_ACCESS_TOKEN: z.string().min(1),
  FB_GRAPH_VERSION: z.string().default('v23.0'),
  FB_DRY_RUN: bool,

  // Storage
  STORAGE_DIR: z.string().default('./storage'),

  // Scheduling
  INGEST_CRON: z.string().default('*/30 * * * *'),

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
