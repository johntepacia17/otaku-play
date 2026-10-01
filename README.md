# OtakuPlay News Studio

An AI agent that turns [MyAnimeList news](https://myanimelist.net/news) into Facebook posters for
[facebook.com/otakuplay11](https://www.facebook.com/otakuplay11).

```
MAL RSS feed ──▶ news ingest ──▶ Claude agent ──▶ poster render ──▶ review dashboard ──▶ Facebook Page
 (every 30 min)   (dedupe)       research, find    (HTML → PNG,      approve / edit      (Graph API,
                                 art, write copy   1080×1350)        / regenerate        photo + caption)
```

1. **Ingest** – reads `myanimelist.net/rss/news.xml` (20 latest stories), de-duplicates by guid and
   stores them. Article pages are fetched only when you generate a post (polite, 1 request / 2 s).
2. **Agent** – Claude (`claude-sonnet-5-5` by default) reads the story and researches it with web
   search, AniList and Jikan. It _looks at_ each candidate image (vision) to confirm it shows the right
   anime, then submits the headline, gold highlight, subtitle, caption and hashtags. Submissions are
   validated (headline length, highlight must be in the headline, image must have been inspected and be
   ≥ 600 px wide) and sent back to the model to fix when they are not.
3. **Render** – `packages/poster-ui` renders the poster as a React component; the worker screenshots it
   with headless Chromium. The dashboard preview uses the _same_ component, so what you see is what is posted.
4. **Review** – nothing is published without your approval. Edit any text, pick another image, re-render,
   regenerate with AI, or reject.
5. **Publish** – uploads the PNG with the caption to your Page. Optional **Send to Canva** creates a
   1080×1350 design from the poster for manual fine-tuning.

## Repository layout

```
apps/web          Next.js dashboard, server actions, internal /render page
apps/worker       pg-boss worker: ingest cron, generate / render / publish jobs
packages/core     Framework-free domain logic (news, agent, images, render, publish, storage, posts)
packages/db       Prisma schema, migrations, client
packages/poster-ui  <Poster/> component + design tokens (shared by preview and renderer)
scripts/          dev helpers (local Postgres, admin login, sample post)
```

Design rules: services receive their dependencies through constructors (`PostService`, `NewsService`,
`PosterAgent`, …) and the composition root is `apps/worker/src/container.ts`. Blob storage, image sources
and publishers sit behind small interfaces so adding S3 storage or another network is a new class, not a
rewrite. All configuration is validated once in `packages/core/src/config/env.ts`.

## Local development

Requirements: Node ≥ 22.9, Google Chrome (used for rendering in dev).

```bash
npm install
cp .env.example .env            # then fill in the values below
npm run db:dev                  # local Postgres without Docker (leave running)
npm run db:migrate              # in a second terminal: apply migrations
npm run admin:set -- you@example.com   # sets the dashboard login (prints a generated password)
npm run dev                     # web on http://localhost:3000 + worker
```

> npm may print “install-scripts … approve” warnings. If `npm run db:dev` cannot find `initdb.exe`, run
> `node node_modules/@embedded-postgres/windows-x64/scripts/hydrate-symlinks.js` once (platform folder differs on Mac/Linux).
> If you already have Docker, `docker compose up postgres` works too (set `DATABASE_URL` accordingly).

Useful commands: `npm test`, `npm run typecheck`, `npm run lint`, `npm run format`.
**No Anthropic key yet?** Make a poster by hand with the same validation the agent uses: write a spec like
[scripts/examples/witch-on-the-holy-night.json](scripts/examples/witch-on-the-holy-night.json), then run
`npx tsx --env-file=.env scripts/create-post.ts <mal-news-url> <spec.json>` (needs `db:dev` and `dev:web` running).
The poster lands in the dashboard ready for review. `focus` in the spec (x, y, zoom) crops the art so faces stay above the headline.

### Environment variables

| Variable                                                       | Purpose                                                                            |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                 | Postgres connection string                                                         |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`                         | Claude access; model defaults to `claude-sonnet-5-5`                               |
| `FB_PAGE_ID`, `FB_PAGE_ACCESS_TOKEN`                           | Your Page and its token (below)                                                    |
| `FB_DRY_RUN`                                                   | `true` uploads photos **unpublished** (visible in Meta Business Suite) for testing |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH`, `AUTH_SECRET`            | Dashboard login (use `npm run admin:set`)                                          |
| `RENDER_SECRET`                                                | Signs the internal render URLs                                                     |
| `APP_URL`                                                      | URL the worker uses to reach the web app                                           |
| `CANVA_CLIENT_ID`, `CANVA_CLIENT_SECRET`, `CANVA_REDIRECT_URI` | Optional Canva export                                                              |

## Facebook setup

1. Create an app at [developers.facebook.com](https://developers.facebook.com) (type **Business**) and add
   the **Facebook Login for Business** / Pages use case.
2. In **Graph API Explorer**, choose your app, generate a **User token** with `pages_show_list`,
   `pages_read_engagement`, `pages_manage_posts`, and select the OtakuPlay page.
3. Exchange it for a long-lived user token, then call `GET /me/accounts` – the page entry's `access_token`
   is a **long-lived Page token that does not expire** and its `id` is `FB_PAGE_ID`.
   ([Meta docs: long-lived tokens](https://developers.facebook.com/docs/facebook-login/guides/access-tokens/get-long-lived))
4. Put both in `.env`, keep `FB_DRY_RUN=true`, approve one post, and check it in Meta Business Suite.
   Switch to `false` when happy. While the app is in Development mode only app admins/testers can post.

Safety rails: posts need explicit approval, a per-24h cap (Settings), duplicate-post protection, and a
publish job that never auto-retries. Tokens are sent in the request body, never in URLs or logs.

## Canva (optional)

Canva’s Autofill API (fill a template automatically) is **Enterprise-only**, so posters are rendered by this
app instead. With any Canva plan you can still hand a finished poster to Canva:

1. Create an integration at [canva.com/developers](https://www.canva.com/developers) with scopes
   `asset:write` and `design:content:write`; add the redirect URL from `CANVA_REDIRECT_URI`
   (for local dev `http://127.0.0.1:3000/api/canva/callback`).
2. Put the client id/secret in `.env`, open **Settings → Connect Canva**.
3. On a post, **Send to Canva** uploads the rendered PNG and opens a 1080×1350 design. (The result is a flat
   image; Canva’s public API cannot create editable text layers without Autofill.)

## Deployment

```bash
cp .env.example .env     # fill in secrets; set PUBLIC_APP_URL if the dashboard is behind a domain
docker compose up -d --build
```

Runs Postgres, a one-off migration, the dashboard (port 3000) and the worker (Playwright image with Chromium).
Put the dashboard behind HTTPS (Caddy, nginx, Cloudflare Tunnel) before exposing it. The compose file has not
been run in CI yet; treat it as a starting point.

## Troubleshooting

- **Poster shows a blurry background** – the agent only accepts images ≥ 600 px wide; official 1000 px+ key
  visuals look best. Pick a different candidate or paste an image URL in the editor.
- **Agent fails with 401** – `ANTHROPIC_API_KEY` is missing or invalid (the error is shown on the post).
- **Jikan errors** – the free Jikan API has outages; the agent falls back to AniList/web search automatically.
- **Facebook error 190** – the Page token expired or was revoked; generate a new one.
