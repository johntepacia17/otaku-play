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
   anime, then submits the headline, blue highlight, subtitle, caption and hashtags. Submissions are
   validated (headline length, highlight must be in the headline, image must have been inspected and be
   ≥ 600 px wide) and sent back to the model to fix when they are not.
3. **Render** – `packages/poster-ui` renders the poster as a React component; the worker screenshots it
   with headless Chromium. The dashboard preview uses the _same_ component, so what you see is what is posted.
4. **Review** – nothing is published without your approval. Edit any text, pick another image, re-render,
   regenerate with AI, or reject.
5. **Publish** – uploads the PNG with the caption to your Page. Optional **Send to Canva** creates a
   1080×1350 design from the poster for manual fine-tuning. To post later, fill in **Schedule post** (your
   local time, 15 minutes to 30 days ahead) before approving: Facebook holds the post and publishes it even
   when this app is off. The post shows as `SCHEDULED` until then; **Cancel schedule** deletes it on
   Facebook and returns it to review. With `FB_DRY_RUN=true` nothing is scheduled.

## Repository layout

```
apps/web          Next.js dashboard, server actions, internal /render page
apps/worker       pg-boss worker: ingest cron, generate / render / publish jobs
packages/core     Framework-free domain logic (news, agent, images, render, publish, storage, posts, rankings, recommendations, anniversaries, curated-lists)
packages/db       Prisma schema, migrations, client
packages/poster-ui  <Poster/>, <RankingPoster/>, <RecommendationPoster/>, <AnniversaryPoster/>, <CuratedListCover/>, <CuratedListPage/> + design tokens (shared by preview and renderer)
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

### Generate with Claude Code (no API key)

Leave `ANTHROPIC_API_KEY` empty and let Claude Code be the poster agent. With `db:dev` and `dev:web`
running, open this repo in Claude Code and run `/make-poster`
([.claude/skills/make-poster/SKILL.md](.claude/skills/make-poster/SKILL.md)). It lists new MAL stories, lets you
pick, researches and visually checks the art, writes the spec, renders the poster into the dashboard and can send it
to Canva through Claude Code's Canva connector. Helpers: `scripts/news.ts` (`list`, `show <url>`),
`scripts/art.ts` (`lookup`, `pictures`, `inspect`), `scripts/create-post.ts`, `scripts/recommend.ts`, `scripts/anniversary.ts`, `scripts/curated-list.ts`
(recommendation posters), `scripts/set-canva-url.ts`.
Publishing to Facebook still happens only from the dashboard.

**Automating it:** `/make-poster auto [N]` runs unattended. It ingests the feed, fills any story you queued with the
dashboard's **Generate** button (with no API key that button just queues the draft as "waiting for Claude Code"),
adds the newest stories up to N, skips roundups and stories without usable art, and leaves READY drafts for your
review. It never approves or publishes. Run it on a schedule (Claude Code scheduled tasks or Cowork) with Postgres and
the app running. A step-by-step runbook for another agent is in [docs/cowork-runbook.md](docs/cowork-runbook.md).

### Season rankings ("Top 10 anime of Summer 2026")

Besides news posters, the studio makes **season ranking** posters: the anime that premiered in a season, ranked by
MyAnimeList score, with #1 as a hero block and #2–#10 as compact rows (English title, romaji underneath, cover, score).
Open **Rankings** in the dashboard, pick a year and season (it defaults to the season that just ended during the first
four weeks of a new one), choose Top 10 or Top 5, and the worker loads the scores, ranks them and renders the poster
into the usual review screen. Only shows with at least 1,000 ratings are ranked, so a brand-new season fails with a
clear message instead of posting noisy scores. Titles are editable on the review screen; **Refresh scores** reloads the
season, keeps your title edits and rebuilds the caption. Nothing is posted until you approve it.

Scores come from [Jikan](https://jikan.moe) by default. Jikan is a free community API that is often down (HTTP 504);
set `MAL_CLIENT_ID` (free, from [myanimelist.net/apiconfig](https://myanimelist.net/apiconfig)) to use the official
MAL API instead, with Jikan as the backup (Recs uses the same setting). Without the dashboard:
`npx tsx --env-file=.env scripts/create-ranking.ts 2026 summer 10` (needs `db:dev` and `dev:web`).

### Weekly ranking ("Fall 2026 top anime: Week 2")

The **Weekly ranking** section of the Rankings page makes the recurring chart: the anime that premiered this season and
are airing now, ranked by MAL score, in the same hero-plus-rows layout as a season ranking. MyAnimeList has no
per-episode ratings, so it is each show's overall score, refreshed every week. Each row shows the change since last
week (green up, red down, a dash when unchanged or new), shows whose first episode aired in the last 7 days get a
**FIRST EP** pill, and the #1 carries "2ND WEEK AT #1" style counts. The poster shows MAL scores only (no site
branding, no footer line). Tick **Exclude sequels and spin-offs** for the second chart (anime with a prequel, parent story or
alternative version are dropped; this looks up each candidate's relations, so it is slower).

Changes compare against the previous weekly draft of the same variant, so the worker makes one on its own: every
`WEEKLY_RANKING_CRON` (default Sundays 03:00 UTC; empty turns it off) it creates this week's draft, plus the no-sequels
one when `WEEKLY_RANKING_NO_SEQUELS` is `true` (the default), and leaves them READY for review. It never approves or
publishes, skips a week that already has a draft, and rebuilds one that failed. Only anime with 300+ ratings are ranked.
Without the dashboard: `npx tsx --env-file=.env scripts/create-ranking.ts --weekly [--no-sequels]`.

### Upcoming season ("Winter 2027 anime to watch")

The **Upcoming season** section of the Rankings page lists the new TV and ONA anime of a coming season with their Japan
premiere dates and broadcast slots, most anticipated first (by how many MyAnimeList users listed them). It defaults to
the next season; pick any year and season. Tick 3–20 anime (ten are ticked to start with) and **Create poster from
picked** makes a multi-image set in the same layout as the list posts (a cover with a fan of covers, then one image per
four anime, ordered by premiere date, each card with its banner, genres and premiere date where a list card shows the
MAL score), posted together as one Facebook post with a caption of the same dates, through the usual review screen. Dates that MyAnimeList has not announced show as the month only or "TBA". **Refresh dates** reloads the
season and keeps your title edits. The list is cached for six hours; **Reload from source** fetches it again. It uses the
same data source as rankings (Jikan, or the official MAL API when `MAL_CLIENT_ID` is set). Nothing is posted until you
approve it.

### Anime recommendations ("If you liked… you might like…")

The third poster type pairs two anime: the one a viewer already likes, in a compact strip at the top, and a
recommendation as the large spotlight below it, each with its title, MyAnimeList score and release year (the
recommendation also shows type, episode count and up to three genres). Open **Recs** in the dashboard, search for
the "liked" anime by title (or paste a MyAnimeList link or id), then choose one of the titles MyAnimeList users
recommend to its fans, or press **Pick for me** for the most-recommended one that has no poster yet. The worker loads
both anime from [Jikan](https://jikan.moe) and renders the poster into the usual review screen. Titles are editable
there; **Refresh anime data** reloads scores and keeps your edits. Nothing is posted until you approve it.

The caption is the intro line, a short synopsis of the recommendation, the facts (MAL score, year, type, episodes)
and how many MAL users recommend it. The synopsis is **written by Claude Code in OtakuPlay's own words**, not copied
from MyAnimeList: until then the post shows a "Synopsis pending" notice and the caption has the facts only. Run
`/make-poster auto` (it fills every pending summary) or `/make-poster rec <title>` for the whole flow. Only MAL
scores are shown: IMDb has no free API, and matching anime titles to IMDb entries is unreliable.

Without the dashboard: `npx tsx --env-file=.env scripts/recommend.ts create <liked MAL id|link> [pick id|link]`, then
`show <postId>` and `summary <postId> <file.txt>` (also `search`, `recs`, `pending`). Needs `db:dev` and `dev:web`.

### Anime lists (a hand-picked set of posters)

A multi-image post: a **cover** with the list title over a fan of the first covers, then **pages of up to four
anime**, each a wide card with the anime's AniList banner behind it showing the title, year, episodes, up to three genres and the MAL score. Open
**Lists** in the dashboard, search for anime (or paste MyAnimeList links or ids), add 3-20 of them, put them in
order with the arrows, give the list a headline and press **Create poster set**. The worker loads every anime
from MyAnimeList and renders all the images; the review screen previews each one (Cover, Page 1, ...) and lets
you edit titles. All images are published together as one Facebook post (each is uploaded unpublished, then one
feed post attaches them). Canva export only gets the cover. Adult-rated (Rx) anime are refused, in search and again
when the list is built.

The caption is a short intro, the numbered list with year, episodes and MAL score, and a closing question. The
intro is **written by Claude Code in OtakuPlay's own words**: until then the post shows an "Intro pending" notice.
Run `/make-poster auto` (it fills every pending intro) or `/make-poster list` for the whole flow.

Without the dashboard: `npx tsx --env-file=.env scripts/curated-list.ts create "<headline>" <MAL id|link>...`, then
`show <postId>` and `intro <postId> <file.txt>` (also `search`, `pending`). Needs `db:dev` and `dev:web`.

### On this day ("20 years ago today")

A memory-style poster for an anime that premiered on this calendar day in an earlier year: the cover as a tilted
polaroid, a tear-off calendar page with the premiere date, "20 YEARS AGO TODAY", the title, and a timeline from the
premiere year to this year. It never names MyAnimeList and shows no score. Open **On This Day** in the dashboard
(it defaults to today; pick any date to prepare ahead), then press **Make poster** on an anime, or **Pick for me**
for the most popular milestone (1 year, then every 5) that has no poster this year. AniList finds what premiered on
the day, TV anime only and only first seasons (movies, OVAs, ONAs and anything with an anime prequel are left out); MyAnimeList is the authority on the date, so the build fails with a clear message if the two disagree by a
day (for example Evangelion, which AniList lists on Oct 3 and MAL on Oct 4).

The caption is the intro line, a short blurb, the facts (date, type, episodes, studio) and a closing question. The
blurb is **written by Claude Code in OtakuPlay's own words**: until then the post shows a "Blurb pending" notice.
Run `/make-poster auto` (it fills every pending blurb) or `/make-poster anniv [date]` for the whole flow. Titles are
editable in the review screen; **Refresh anime data** reloads everything and keeps your edits.

Without the dashboard: `npx tsx --env-file=.env scripts/anniversary.ts create <MAL id|link> [YYYY-MM-DD]`, then
`show <postId>` and `summary <postId> <file.txt>` (also `list`, `pending`). Needs `db:dev` and `dev:web`.

### Anime memes (one a day)

A **MEME** post reposts a Reddit anime meme as it is; the caption is only a one-line hook, with no credit line.
`scripts/meme.ts candidates` reads the public RSS feeds of r/Animemes,
r/goodanimemes, r/anime_irl and r/AnimeFunny (Reddit's JSON API refuses anonymous clients), skips memes already used or
rejected and anything older than 48 hours, and saves the images for Claude Code to look at. Code cannot see a
watermark, so `/make-poster meme` has Claude Code read each image and pick the first anime meme that is safe for a
general page and has no logo, handle or site name on it; it never crops a watermark out. It then writes a one-line hook
and creates a READY draft. A scheduled task runs it every day at 9:00 and stops at the draft: you approve and publish
in the dashboard (the review screen shows the image and lets you edit the caption and hashtags). Needs `db:dev` and the
web app running.

### Scene memes (screenshots of an airing anime)

A scene meme is a MEME post made from 3-6 subtitled screenshots of one scene of an airing anime. Run
`/make-poster scene`: Claude Code searches the web for stills (or uses a folder you dropped into
`storage/scenes/inbox/<folder>/`) and checks each screenshot
(no watermarks, safe, no spoilers), identifies the anime, orders them so the subtitles land as a joke and writes a
short hook. `scripts/scene-meme.ts` stacks them into a 1080x1350 collage (rows of one or two shots, thin blue borders,
background colour taken from the screenshots) and makes a READY draft whose caption is `<hook>` then
`Source: <anime title>`. The used folder moves to `storage/scenes/used/<postId>/`.

### Environment variables

| Variable                                                       | Purpose                                                                                                             |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                 | Postgres connection string                                                                                          |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`                         | Optional. In-app AI agent; model defaults to `claude-sonnet-5-5`                                                    |
| `FB_PAGE_ID`, `FB_PAGE_ACCESS_TOKEN`                           | Your Page and its token (below)                                                                                     |
| `FB_DRY_RUN`                                                   | `true` uploads photos **unpublished** (visible in Meta Business Suite) for testing                                  |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH`, `AUTH_SECRET`            | Dashboard login (use `npm run admin:set`)                                                                           |
| `RENDER_SECRET`                                                | Signs the internal render URLs                                                                                      |
| `APP_URL`                                                      | URL the worker uses to reach the web app                                                                            |
| `CANVA_CLIENT_ID`, `CANVA_CLIENT_SECRET`, `CANVA_REDIRECT_URI` | Optional Canva export                                                                                               |
| `MAL_CLIENT_ID`                                                | Optional. Official MAL API for season rankings (otherwise Jikan)                                                    |
| `WEEKLY_RANKING_CRON`, `WEEKLY_RANKING_NO_SEQUELS`             | Optional. When the weekly ranking drafts are built (empty cron = off), and whether the no-sequels chart is made too |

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
  Season rankings retry automatically; if the post still shows `Jikan responded 504`, click **Refresh scores** later or
  set `MAL_CLIENT_ID`.
- **Ranking shows the news layout after upgrading** – restart `npm run dev` after `db:migrate`; a running dev server
  keeps the old Prisma client.
- **Facebook error 190** – the Page token expired or was revoked; generate a new one.
