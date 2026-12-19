# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# OtakuPlay News Studio

Turns MyAnimeList news into Facebook posters for facebook.com/otakuplay11. See README.md for the full picture.

## Layout

- `apps/web` Next.js dashboard + internal `/render` page · `apps/worker` pg-boss worker (ingest cron, render, publish)
- `packages/core` domain logic (news, agent, images, render, publish, posts, rankings, upcoming, recommendations, anniversaries, curated-lists) · `packages/db` Prisma · `packages/poster-ui` the `<Poster/>`, `<RankingPoster/>`, `<UpcomingPoster/>`, `<RecommendationPoster/>`, `<AnniversaryPoster/>` and `<CuratedListCover/>` / `<CuratedListPage/>` components
- `scripts/` dev helpers: `news.ts` (list/pending/worklist/show/skip), `art.ts`, `create-ranking.ts` (season Top N poster), `anniversary.ts` ("On this day" poster: list/create/pending/show/summary), `recommend.ts` ("If you liked X, you might like Y" poster: search/recs/create/pending/show/summary), `curated-list.ts` (hand-picked anime list, a multi-image set: search/create/pending/show/intro), `meme.ts` (Reddit anime meme repost: candidates/create/skip/line/list), `scene-meme.ts` (scene collage meme from the user's screenshots: pending/search/preview/create/line/list), `create-post.ts`, `check-facebook.ts`, `set-canva-url.ts`, `set-admin.ts`

## Commands

`npm run db:dev` (local Postgres, leave running) · `npm run db:migrate` (apply migrations; `db:generate` after schema changes) · `npm run dev` (web :3000 + worker) · `npm test` · `npm run typecheck` · `npm run lint` · `npm run format`

- First-time setup: `npm install`, `cp .env.example .env`, `db:dev`, `db:migrate`, `npm run admin:set -- you@example.com` (sets the dashboard login). Node >= 22.9; local rendering uses an installed Google Chrome (production uses Playwright's Chromium).
- One test file: `npx vitest run packages/core/test/rankings.test.ts`; one test: add `-t "name"`. Tests live in `packages/*/test`.
- Scripts run with `npx tsx --env-file=.env scripts/<name>.ts ...` and need `db:dev` and `dev:web` running.
- After `db:migrate` restart `npm run dev`: a running server keeps the old Prisma client.

## Architecture

- `packages/core` is framework-free domain logic. Services take their dependencies through constructors (`PostService`, `NewsService`, `RankingService`, ...); the only composition root is `apps/worker/src/container.ts`. Blob storage (`LocalDiskStorage`), image sources and publishers sit behind small interfaces. All env config is validated once in `packages/core/src/config/env.ts`; add new variables there and in `.env.example`.
- Every post type (news, ranking, upcoming, recommendation, anniversary, list, meme) is a `Post` row that goes through the same pipeline: draft -> render -> READY -> dashboard review -> approve -> publish. `PostService` is the shared entry point; type-specific services build the poster spec and call it.
- Rendering: the worker screenshots the internal `apps/web` `/render` page (signed with `RENDER_SECRET`) with headless Chromium. That page uses the same `packages/poster-ui` components as the dashboard preview, so a poster change needs no separate preview change. Posters are 1080x1350.
- The worker (`apps/worker`) is a pg-boss queue: ingest cron, generate/render/publish jobs, the weekly-ranking cron. Publish jobs never auto-retry.
- Data sources: MAL RSS (news), Jikan (or the official MAL API when `MAL_CLIENT_ID` is set), AniList (banners, anniversaries). Jikan is flaky (504s), so clients retry and fall back.
- Facebook safety rails (explicit approval, per-24h cap, duplicate protection, `FB_DRY_RUN`) are enforced in `packages/core/src/publish` and `PostService`; do not bypass them.
- Another agent's runbook for unattended runs: `docs/cowork-runbook.md`.

## Making posters

Posters are made by Claude Code, not the Anthropic API: run `/make-poster` (`.claude/skills/make-poster/SKILL.md`), or `/make-poster auto [N]` for an unattended batch. `ANTHROPIC_API_KEY` is optional; without it the dashboard's **Generate** button queues the story ("waiting for Claude Code") and `/make-poster auto` fills that draft in. Auto mode only creates READY drafts; it never approves or publishes.

- Never approve or publish a post to Facebook. That is the user's action in the dashboard (`FB_DRY_RUN=true` is set locally).
- Never print or edit `.env` secrets.
- News posters: whenever the story confirms a premiere/release date, the headline carries it (full date with year) and the blue `highlight` is that date phrase. Fix an existing draft with `scripts/revise-post.ts <postId> <spec.json>`.
- Poster specs are validated by `validatePosterSpec` in `packages/core/src/agent/schemas.ts`; copy rules live in `packages/core/src/agent/prompts.ts` and the skill.
- News posters can carry "more preview images": `scripts/previews.ts add <postId> <still urls>` (aim for 12, the maximum; 5 minimum) stacks stills (3 per page) into extra pages `posters/<id>-pN.png` and sets `Post.posterPages`, so the post goes out as one multi-photo post. Stills must be watermark-free (no other outlet's logo). Dashboard edits re-render only page 0. See skill step 7b.
- Weekly rankings (dashboard **Rankings**, `create-ranking.ts --weekly [--no-sequels]`) are the RANKING template with `kind: 'weekly'`, built entirely by code from MAL scores (no Claude Code step); the worker's `WEEKLY_RANKING_CRON` job makes READY drafts only. Poster and caption show "MAL score" with no MyAnimeList branding; changes are measured against the previous weekly draft's `pool`.
- Recommendation posters (`/make-poster rec`) are built from MAL data by code; Claude Code only writes the caption summary (own words, 2-4 sentences, `validateSummary` in `packages/core/src/recommendations/copy.ts`). MAL scores only, no IMDb.
- Anniversary posters (`/make-poster anniv`, dashboard **On This Day**) are built from AniList + MAL data by code; Claude Code only writes the caption blurb (own words, 2-4 sentences, same `validateSummary`). The poster never names MyAnimeList and shows no score; MAL is the authority on the premiere date. Candidates are TV anime only and first seasons only (no movies/OVAs/ONAs, nothing with an anime prequel), filtered in `AniListClient.premieredOn`.
- List posters (`/make-poster list`, dashboard **Lists**) are a set of images posted as one multi-photo Facebook post: a cover plus one page per four anime (3-20 anime, the user picks them). Code builds them from MAL data; Claude Code only writes the caption intro (own words, 2-4 sentences, same `validateSummary`). Image 0 is `posters/<id>.png`, later pages `posters/<id>-p<N>.png` (`posterPageKey`), and `Post.posterPages` counts them. Rx-rated anime are refused. The dev database may be WIN1252: keep captions free of symbols such as "★" (use `toDbSafeText`).
- Meme posts (`/make-poster meme`, one a day from the scheduled task) repost an anime meme from Reddit's public RSS feeds as it is: no poster is rendered, the downloaded image is stored at `posters/<id>.png` (JPEG bytes; the app sniffs the type) and the caption is only the hook line (no credit line). Claude Code must **look at the image** and only pick one with no watermark, logo or handle on it, SFW, no spoilers; rejected ones go to `meme.ts skip`. Never crop or edit out a watermark. Claude Code writes only the one-line hook (own words, `validateMemeLine`). Drafts are READY, never approved or published.
- Scene memes (`/make-poster scene`) are MEME posts with `meme.kind = 'scene'`: Claude Code finds 3-6 subtitled screenshots of one scene of an airing anime on the web (`scene-meme.ts airing` / `fetch`; or the user drops them into `storage/scenes/inbox/<folder>/`), code stacks them into a 1080x1350 collage (2-4 rows of 1 or 2 shots, blue borders, background colour from the stills, `packages/core/src/memes/scene.ts`) stored at `posters/<id>.png`. Claude Code looks at every screenshot (no watermarks, SFW, no spoilers), identifies the anime, picks order and layout, and writes only the hook; the caption is `<hook>
Source: <anime title>`. Never reuse another page's finished collage or meme, only raw stills; never download episodes. Drafts are READY, never approved or published.
