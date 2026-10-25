/**
 * Verifies FB_PAGE_ID / FB_PAGE_ACCESS_TOKEN against the Graph API without posting anything.
 * Prints only the Page name and id (never the token).
 *
 *   npx tsx --env-file=.env scripts/check-facebook.ts
 */
import { getEnv } from '@otakuplay/core/config';

const { FB_PAGE_ID, FB_PAGE_ACCESS_TOKEN, FB_GRAPH_VERSION, FB_DRY_RUN } = getEnv();
const base = `https://graph.facebook.com/${FB_GRAPH_VERSION}`;

async function get(path: string): Promise<{ ok: boolean; body: Record<string, unknown> }> {
  // Bearer header keeps the token out of URLs and logs.
  const res = await fetch(`${base}${path}`, {
    headers: { Authorization: `Bearer ${FB_PAGE_ACCESS_TOKEN}` },
    signal: AbortSignal.timeout(20_000),
  });
  return { ok: res.ok, body: (await res.json()) as Record<string, unknown> };
}

const describeError = (body: Record<string, unknown>) => {
  const e = body.error as { message?: string; code?: number; error_subcode?: number } | undefined;
  return e
    ? `${e.message ?? 'unknown error'} (code ${e.code}${e.error_subcode ? `/${e.error_subcode}` : ''})`
    : 'unknown error';
};

if (FB_PAGE_ID === 'unset' || FB_PAGE_ACCESS_TOKEN === 'unset') {
  console.error('FB_PAGE_ID / FB_PAGE_ACCESS_TOKEN are still the placeholder "unset".');
  process.exit(1);
}

// 1. The token must belong to a Page (for a Page token, /me is the Page itself).
const me = await get('/me?fields=id,name');
if (!me.ok) {
  console.error(`Token rejected: ${describeError(me.body)}`);
  process.exit(1);
}
console.log(`token belongs to: ${String(me.body.name)} (${String(me.body.id)})`);
if (me.body.id !== FB_PAGE_ID) {
  console.error(
    `MISMATCH: FB_PAGE_ID is ${FB_PAGE_ID} but the token is for ${String(me.body.id)}.`,
  );
  process.exit(1);
}

// 2. The Page itself must be readable with that token.
const page = await get(`/${FB_PAGE_ID}?fields=id,name,link`);
if (!page.ok) {
  console.error(`Cannot read the Page: ${describeError(page.body)}`);
  process.exit(1);
}
console.log(`page ok: ${String(page.body.name)} ${String(page.body.link ?? '')}`);
console.log(
  FB_DRY_RUN
    ? 'FB_DRY_RUN=true: photos will upload UNPUBLISHED (visible in Meta Business Suite only).'
    : 'FB_DRY_RUN=false: approved posts will be PUBLISHED publicly.',
);
console.log(
  'Note: posting permission (pages_manage_posts) is only proven by a real dry-run upload.',
);
