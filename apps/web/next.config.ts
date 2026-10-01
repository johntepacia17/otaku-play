import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { NextConfig } from 'next';

// Local dev: share the monorepo-root .env. In production the container environment is used.
const rootEnv = resolve(process.cwd(), '../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const config: NextConfig = {
  transpilePackages: ['@otakuplay/core', '@otakuplay/db', '@otakuplay/poster-ui'],
  serverExternalPackages: ['pino', 'pg', '@prisma/adapter-pg', 'playwright-core'],
  images: { unoptimized: true },
  devIndicators: false,
};

export default config;
