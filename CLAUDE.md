# OtakuPlay News Studio

Turns MyAnimeList news into Facebook posters for facebook.com/otakuplay11. See README.md for the full picture.

## Layout

- `apps/web` Next.js dashboard + internal `/render` page · `apps/worker` pg-boss worker (ingest cron, render, publish)
- `packages/core` domain logic (news, agent, images, render, publish, posts, rankings, upcoming, recommendations, anniversaries, curated-lists) · `packages/db` Prisma · `packages/poster-ui` the `<Poster/>`, `<RankingPoster/>`, `<UpcomingPoster/>`, `<RecommendationPoster/>`, `<AnniversaryPoster/>` and `<CuratedListCover/>` / `<CuratedListPage/>` components
- `scripts/` dev helpers: `news.ts` (list/pending/worklist/show/skip), `art.ts`, `create-ranking.ts` (season Top N poster), `anniversary.ts` ("On this day" poster: list/create/pending/show/summary), `recommend.ts` ("If you liked X, you might like Y" poster: search/recs/create/pending/show/summary), `curated-list.ts` (hand-picked anime list, a multi-image set: search/create/pending/show/intro), `meme.ts` (Reddit anime meme repost: candidates/create/skip/line/list), `create-post.ts`, `check-facebook.ts`, `set-canva-url.ts`, `set-admin.ts`

## Commands

`npm run db:dev` (local Postgres) · `npm run dev` (web :3000 + worker) · `npm test` · `npm run typecheck` · `npm run lint`

## Making posters

Posters are made by Claude Code, not the Anthropic API: run `/make-poster` (`.claude/skills/make-poster/SKILL.md`), or `/make-poster auto [N]` for an unattended batch. `ANTHROPIC_API_KEY` is optional; without it the dashboard's **Generate** button queues the story ("waiting for Claude Code") and `/make-poster auto` fills that draft in. Auto mode only creates READY drafts; it never approves or publishes.

- Never approve or publish a post to Facebook. That is the user's action in the dashboard (`FB_DRY_RUN=true` is set locally).
- Never print or edit `.env` secrets.
- Poster specs are validated by `validatePosterSpec` in `packages/core/src/agent/schemas.ts`; copy rules live in `packages/core/src/agent/prompts.ts` and the skill.
- Weekly rankings (dashboard **Rankings**, `create-ranking.ts --weekly [--no-sequels]`) are the RANKING template with `kind: 'weekly'`, built entirely by code from MAL scores (no Claude Code step); the worker's `WEEKLY_RANKING_CRON` job makes READY drafts only. Poster and caption show "MAL score" with no MyAnimeList branding; changes are measured against the previous weekly draft's `pool`.
- Recommendation posters (`/make-poster rec`) are built from MAL data by code; Claude Code only writes the caption summary (own words, 2-4 sentences, `validateSummary` in `packages/core/src/recommendations/copy.ts`). MAL scores only, no IMDb.
- Anniversary posters (`/make-poster anniv`, dashboard **On This Day**) are built from AniList + MAL data by code; Claude Code only writes the caption blurb (own words, 2-4 sentences, same `validateSummary`). The poster never names MyAnimeList and shows no score; MAL is the authority on the premiere date.
- List posters (`/make-poster list`, dashboard **Lists**) are a set of images posted as one multi-photo Facebook post: a cover plus one page per four anime (3-20 anime, the user picks them). Code builds them from MAL data; Claude Code only writes the caption intro (own words, 2-4 sentences, same `validateSummary`). Image 0 is `posters/<id>.png`, later pages `posters/<id>-p<N>.png` (`posterPageKey`), and `Post.posterPages` counts them. Rx-rated anime are refused. The dev database may be WIN1252: keep captions free of symbols such as "★" (use `toDbSafeText`).
- Meme posts (`/make-poster meme`, one a day from the scheduled task) repost an anime meme from Reddit's public RSS feeds as it is: no poster is rendered, the downloaded image is stored at `posters/<id>.png` (JPEG bytes; the app sniffs the type) and the caption credits `u/<author> on r/<subreddit>`. Claude Code must **look at the image** and only pick one with no watermark, logo or handle on it, SFW, no spoilers; rejected ones go to `meme.ts skip`. Never crop or edit out a watermark. Claude Code writes only the one-line hook (own words, `validateMemeLine`). Drafts are READY, never approved or published.
