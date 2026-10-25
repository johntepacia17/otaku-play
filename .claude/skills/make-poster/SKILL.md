---
name: make-poster
description: Turn recent MyAnimeList news into OtakuPlay Facebook posters, with Claude Code acting as the poster agent (no Anthropic API key), then optionally send the poster to Canva. Also makes "If you liked X, you might like Y" anime recommendation posters (`rec`) and writes their caption summaries. Also makes "On this day" anniversary posters (`anniv`, "20 years ago today, X premiered") and writes their blurbs. Also makes hand-picked anime list posters (`list`, a cover plus pages of four anime for one multi-photo post) and writes their intros. Supports an unattended "auto" mode that also fulfils stories queued from the dashboard Generate button and fills pending recommendation summaries, anniversary blurbs and list intros. Also makes one anime meme repost a day (`meme`, a Reddit meme without watermark, credited to its poster). Use when the user asks to make, generate or create posters from MAL news, an anime meme repost, anime recommendation posters, on-this-day anniversary posters or anime list posters, or runs /make-poster (optionally "auto [N]", "rec [title]", "anniv [date]" or "list" or "meme").
---

# Make OtakuPlay posters from MAL news

You are the poster editor for "Otaku Play", a Facebook page that shares anime news. This skill replaces the API-based agent in `packages/core/src/agent` (same rules, same validation) so no `ANTHROPIC_API_KEY` is needed. Work from the repo root `otakuplay-app`.

The poster is a 4:5 portrait image (1080x1350). The art fills the whole poster. A brand bar (name and handle) runs across the top, and the story block (tag, headline, subtitle) sits bottom-left over a fade to black, so the important subject must sit between the brand bar and the headline, in the upper two thirds.

## Hard rules

- **Never approve or publish to Facebook.** Stop at a READY post in the dashboard. Approving and publishing are the user's actions.
- **Never invent facts.** Dates, cast, studios and platforms must come from the article or sources you actually read.
- If you cannot find a trustworthy image that clearly shows this anime, skip the story and say why. Do not make a poor poster.
- Scraping stays polite: only the helper scripts below touch MAL (they already throttle).
- Don't print or edit `.env` values.

## Modes

- **Interactive (default, `/make-poster`)**: follow the steps below, asking the user which stories to make.
- **Recommendation (`/make-poster rec [title]`)**: make an "If you liked X, you might like Y" poster. Follow [Recommendation posters](#recommendation-posters-if-you-liked-x-you-might-like-y) instead of the news steps.
- **Anniversary (`/make-poster anniv [date]`)**: make an "On this day" poster for an anime that premiered on that day in an earlier year. Follow [On this day posters](#on-this-day-posters-20-years-ago-today) instead of the news steps.
- **List (`/make-poster list`)**: make a hand-picked anime list poster set (a cover plus pages of four). Follow [List posters](#list-posters-a-hand-picked-anime-list) instead of the news steps.
- **Meme (`/make-poster meme`)**: pick one fresh anime meme from Reddit, check it has no watermark, and make a READY draft. Follow [Meme reposts](#meme-reposts-one-anime-meme-a-day) instead of the news steps; this is also what the daily scheduled task runs.
- **Auto (`/make-poster auto [N]`, default N = 3)**: unattended, for scheduled runs. Same steps 3–7, but:
  1. Preflight (step 1). If the web app or database is down, stop and report; don't try to start servers.
  2. Build the worklist with `npx tsx --env-file=.env scripts/news.ts worklist <N>`. It ingests the feed, then lists
     stories queued from the dashboard's **Generate** button first (they are empty drafts that `create-post.ts`
     fills in), followed by the newest stories without a poster. Do queued stories first, then fill up to N total.
  3. **Do not ask questions** (no AskUserQuestion). Decide yourself.
  4. **Skip** a story when it is not a good poster subject or has no trustworthy image of at least 600px: roundups,
     lists and forum threads (e.g. simulcast lists, "licenses" roundups), or art that doesn't clearly show the title.
     Mark it with `npx tsx --env-file=.env scripts/news.ts skip <url>` so the next run doesn't retry it, and note why.
  5. For each story you do make, follow steps 3–7 completely, including **looking at the art and at the rendered
     poster**. If the first render has faces under the headline, fix `focus` or the image and re-run once.
  6. **Never approve or publish** and never send anything to Canva in auto mode. Stop at READY drafts.
  7. Then run `npx tsx --env-file=.env scripts/recommend.ts pending` and write the caption summary for every
     recommendation poster it lists (queued from the dashboard's **Make poster** button), following the
     [summary rules](#summary-rules). Auto mode never picks new anime pairs; that choice stays with the user.
     Then run `npx tsx --env-file=.env scripts/anniversary.ts pending` and write the blurb for every anniversary
     poster it lists, following the [blurb rules](#blurb-rules). Auto mode never picks new anniversaries either.
     Then run `npx tsx --env-file=.env scripts/curated-list.ts pending` and write the intro for every list poster
     it lists, following the [intro rules](#intro-rules). Auto mode never builds new lists; the user picks the anime.
  8. Finish with a short report: for each story the headline and review link
     (`http://localhost:3000/posts/<id>`), the stories you skipped and why, the recommendation posters you
     wrote summaries for, and any errors.

## Steps

### 1. Preflight

Postgres (port 5432) and the web app (http://localhost:3000/api/health) must be running because the post is rendered by the dashboard's `/render` page. Check:

```bash
curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/api/health
```

If it is not `200`, tell the user to run `npm run db:dev` and `npm run dev:web` (two terminals) and stop. Don't start long-running servers yourself in the background.

### 2. List stories and ask which to make

```bash
npx tsx --env-file=.env scripts/news.ts list
```

This ingests the MAL feed and prints stories that don't have a poster yet. Show them to the user and ask which to turn into posters (AskUserQuestion, multi-select). Do one story at a time from here.

### 3. Read the story

```bash
npx tsx --env-file=.env scripts/news.ts show <mal-news-url>
```

Prints the article text, related MAL entries (with MAL ids) and the images embedded in the article. Work out which anime or manga it is about.

### 4. Find artwork

Try, in this order, until you have a good candidate:

1. Images embedded in the article (official key visuals, usually `cdn.myanimelist.net/.../uploaded_files/`). Best for news about a new visual.
2. `npx tsx scripts/art.ts lookup <title | malId>` — AniList portrait cover, banner, studio.
3. `npx tsx scripts/art.ts pictures <malId>` — pictures MyAnimeList has for the title.
4. WebSearch for the official key visual or a season-specific visual when the above are too small or off-topic.

Prefer the newest official visual that matches the story. Prefer portrait or square art; very wide banners crop poorly.

### 5. Inspect every candidate (look at it!)

```bash
npx tsx scripts/art.ts inspect <imageUrl>
```

It prints the size and whether it is usable (needs at least 600px wide; 1000px or more is sharp), and saves the file under `storage/_inspect/`. **Open the saved file with the Read tool and look at it.** Only use an image that:

- clearly shows this anime (right characters, right franchise),
- is not a screenshot of a website, not a watermark-heavy repost, not fan art,
- is at least 600px wide.

Note where the main character's face is: x and y as 0–1 fractions of the image (0,0 = top-left).

### 6. Write the spec

Write `storage/specs/<short-slug>.json` (the folder is gitignored; create it if needed). Reference examples: `scripts/examples/*.json`.

```json
{
  "tag": "NEWS",
  "headline": "WITCH ON THE HOLY NIGHT REVEALS FINAL TRAILER AND STAFF",
  "highlight": "FINAL TRAILER",
  "subtitle": "ufotable's film opens in Japan on November 20 with a theme song by supercell",
  "animeTitle": "Witch on the Holy Night",
  "imageUrl": "https://…",
  "focus": { "x": 0.74, "y": 0.57, "zoom": 1.4 },
  "imageCredit": "Official key visual via Anime Corner",
  "caption": "2–4 short sentences using only facts from the story, in your own words.",
  "hashtags": ["#WitchOnTheHolyNight", "#ufotable", "#OtakuPlay", "#anime"]
}
```

Copy rules (these are enforced by `validatePosterSpec` in `packages/core/src/agent/schemas.ts`):

- `tag`: short pill label, max 20 chars (NEWS, TRAILER, RELEASE…).
- `headline`: UPPERCASE, 4–12 words (aim for 6–10), 10–90 chars. State the news plainly: what happened to which title. No clickbait, no questions.
- `highlight`: 2–4 consecutive words copied exactly from the headline (max 5). Rendered in blue.
- `subtitle`: one factual supporting line, 14 words or fewer (max 100 chars).
- `caption`: 2–4 short sentences, facts from the story only, max 700 chars, **no hashtags in it**, and no "Source: MyAnimeList" line (the owner wants captions without a source credit). **Write it in your own voice, not MAL's:** don't reuse the article's sentences, lead or order of facts, and don't just swap synonyms. Reframe it (open with a hook or the fan angle, group the facts differently, vary the sentence shapes). Facts (names, dates, numbers, platforms) must stay exactly right.
- `hashtags`: 4–6, each `#` plus letters/digits/underscores; title tags first, then always end with `#OtakuPlay` and `#anime`. (They go here, not in the caption, because the caption must not contain hashtags; the app posts them as the line right after it.)
- `focus`: the headline covers the bottom 45% of the poster and the brand bar the top 10%. If the subject sits in the lower half of the picture, set `focus` to the face position and `zoom` 1.3–1.8. If the art is already composed with the subject in the upper two thirds, use `0.5 / 0.5 / 1`. Zoom is 1–2.5.
- `imageUrl` must be the exact URL you inspected.

### 7. Create and render the post

```bash
npx tsx --env-file=.env scripts/create-post.ts <mal-news-url> storage/specs/<slug>.json
```

It validates the spec like the agent does (fix anything it lists and rerun), downloads the image, creates the post, renders the PNG and prints `post <id> READY -> storage/posters/<id>.png` plus the review URL.

**Look at the result:** Read `storage/posters/<id>.png`. Check that the face is below the brand bar and above the headline, the text is not cut off, the blue highlight is right and the image is sharp. If not, adjust `focus` (or pick another image), then rerun step 7 — this creates a new post; tell the user the earlier one can be rejected in the dashboard.

### 8. Canva (optional — ask the user first)

Uses the Canva connector attached to Claude Code, not the dashboard's OAuth button. The connector has no "turn this PNG into a design" call, so this route puts the poster into a new 1080x1350 Canva design:

1. Call `create-upload-url` (Canva connector) to get a single-use URL.
2. Upload the PNG as raw bytes, nothing else:
   ```bash
   curl -s -X POST --data-binary @storage/posters/<id>.png -H "Content-Type: application/octet-stream" "<upload_url>"
   ```
   The response contains the asset id. Never reuse an upload URL; ask for a fresh one if it expired.
3. Call `generate-design` with `design_type: "instagram_post"` (1080x1350, the same 4:5 size), `asset_ids: ["<asset id>"]` and a query such as "Use the attached poster image full-bleed, unchanged. Do not add or alter text, crop or filters." Then `create-design-from-candidate` for the candidate that keeps the poster intact.
4. Open the resulting design with `read-design` or check its thumbnail. If Canva changed the artwork, or the connector can't place the asset, say so plainly: the PNG is still in the user's Canva Uploads and `storage/posters/<id>.png` is the source of truth.
5. Save the link on the post so the dashboard shows it:
   ```bash
   npx tsx --env-file=.env scripts/set-canva-url.ts <postId> <canva-design-url>
   ```

The result is a flat image, not editable text layers (Canva's Autofill API is Enterprise-only).

### 9. Report

Give the user, per poster: the headline, the review link `http://localhost:3000/posts/<id>`, and the Canva link if made. Remind them that approving and publishing happen in the dashboard.

## Recommendation posters ("If you liked X, you might like Y")

A second kind of poster. Code builds it from MyAnimeList data: both titles, MAL score, year, cover, and the pick's type, episodes and genres, **You choose the pair and write the caption's summary** of the pick. The caption is intro, summary, facts line and a closing question; hashtags are added by the app. There is no IMDb rating: IMDb has no free API, so only MAL scores are shown. Helper: `scripts/recommend.ts` (needs `db:dev`; `create` also needs `dev:web`).

### Interactive: `/make-poster rec [title]`

1. Preflight, as in step 1 above.
2. Find the "liked" anime: `npx tsx scripts/recommend.ts search <title>` (asks for a title if none was given). If several hits could be meant, ask which (AskUserQuestion). A MAL link or id works directly.
3. `npx tsx --env-file=.env scripts/recommend.ts recs <malId>` lists what MAL users recommend, with vote counts and which pairs already have a poster ("posted before"). Suggest the most-recommended unposted one and ask which to use (AskUserQuestion).
4. `npx tsx --env-file=.env scripts/recommend.ts create <likedId> <pickId>` builds and renders a READY poster. **Look at it:** Read `storage/posters/<id>.png`. Check that both covers loaded (a grey box means MAL's image failed), no title is cut off, and the score and year look right. Don't hand-edit the data; if something is off, say so.
5. `npx tsx --env-file=.env scripts/recommend.ts show <postId>` prints the facts and MAL's synopsis. Write the summary to `storage/specs/<slug>-summary.txt` (gitignored) and store it:
   ```bash
   npx tsx --env-file=.env scripts/recommend.ts summary <postId> storage/specs/<slug>-summary.txt
   ```
   The script rejects a summary that breaks the rules; fix it and rerun. It prints the finished caption.
6. Report the pair, the review link `http://localhost:3000/posts/<id>` and the caption. Remind the user that approving and publishing happen in the dashboard. Canva is optional, exactly as in step 8.

### Summary rules

The summary is what MAL's synopsis is _for_ (reference), not what gets posted:

- 2–4 short sentences, at most 450 characters, about the **pick**. **No hashtags, no links, no "Source:" line.**
- **Your own voice, not MAL's.** Don't reuse its sentences, wording or order of facts, and don't just swap synonyms. Say what kind of story it is and why a fan of the liked anime would want it.
- Premise only, **no spoilers**, and nothing that isn't in the synopsis or the facts. Never invent plot, cast, studios or awards.
- Don't repeat the score, year or episode count; the facts line already carries them.

## On this day posters ("20 years ago today")

A fourth kind of poster, in the style of Facebook memories: an anime that premiered on this calendar day in an earlier year, with the cover as a tilted polaroid, a tear-off calendar page with the premiere date, the age ("20 YEARS AGO TODAY"), the title and a timeline. Code builds it from AniList (which anime premiered that day) and MyAnimeList (the authoritative premiere date, type, episodes, studio). **You choose the anime and write the caption blurb.** The poster never names MyAnimeList and shows no score. Helper: `scripts/anniversary.ts` (needs `db:dev`; `create` also needs `dev:web`).

### Interactive: `/make-poster anniv [date]`

1. Preflight, as in step 1 above.
2. `npx tsx --env-file=.env scripts/anniversary.ts list [MM-DD|YYYY-MM-DD]` (default today) lists what premiered that day, most popular first, with the age, a MILESTONE flag (1 year, then every 5) and "posted this year". Suggest the most popular milestone that is not posted yet and ask which to use (AskUserQuestion).
3. `npx tsx --env-file=.env scripts/anniversary.ts create <malId> [YYYY-MM-DD]` builds and renders a READY poster. If it fails with "MyAnimeList dates the premiere ... as ..., not ...", AniList was a day off: pick another anime, or rerun with the date MyAnimeList reports. **Look at the poster:** Read `storage/posters/<id>.png`. Check the cover loaded, the title fits, and the date and age look right. Do not hand-edit the data; if something is off, say so.
4. `npx tsx --env-file=.env scripts/anniversary.ts show <postId>` prints the facts and the synopsis. Write the blurb to `storage/specs/<slug>-anniv-summary.txt` (gitignored) and store it:
   ```bash
   npx tsx --env-file=.env scripts/anniversary.ts summary <postId> storage/specs/<slug>-anniv-summary.txt
   ```
   The script rejects a blurb that breaks the rules; fix it and rerun. It prints the finished caption.
5. Report the anime, the age, the review link `http://localhost:3000/posts/<id>` and the caption. Approving and publishing happen in the dashboard. Canva is optional, exactly as in step 8.

### Blurb rules

Same limits as the [summary rules](#summary-rules): 2-4 short sentences, at most 450 characters, no hashtags, links or "Source:" line, your own voice, premise only and no spoilers, nothing that is not in the synopsis or the facts. Add a nostalgic angle (why a fan would remember it, or why it still matters) without inventing facts such as ratings, awards or viewership. Do not repeat the premiere date, type or episode count; the facts line carries them.

## List posters (a hand-picked anime list)

A fifth kind of post: a **set of images** posted together as one multi-photo Facebook post. Image 1 is a cover with the list title over a fan of the first covers; each following image is a page of up to four anime showing the cover, title, year, type, episodes, up to three genres and the MAL score. Code builds everything from MyAnimeList data. **The user chooses the anime; you write the caption intro.** Lists take 3-20 anime in the order given. Adult-rated (Rx) anime are refused: Facebook removes posts like that. Helper: `scripts/curated-list.ts` (needs `db:dev`; `create` also needs `dev:web`). The dashboard's **Lists** page builds the same thing.

### Interactive: `/make-poster list`

1. Preflight, as in step 1 above.
2. Ask what the list is about and which anime go in it (AskUserQuestion, or take the titles the user already gave). Resolve each title with `npx tsx scripts/curated-list.ts search <title>`; if several hits could be meant, ask which. MAL links and ids work directly. Never add an anime the user did not choose, and don't pad a list to reach a size.
3. `npx tsx --env-file=.env scripts/curated-list.ts create "<headline>" <malId|url>...` builds and renders a READY set. The headline is the cover title (it is upper-cased); keep it short, plain and true to the list. **Look at every image:** Read each `storage/posters/<id>.png` and `<id>-p1.png`, `-p2.png`... Check that the covers loaded (a grey box means MAL's image failed), no title is cut off, and the scores, years and episode counts look right. Don't hand-edit the data; if something is off, say so. If it fails with "rated Rx", tell the user which title and ask for a replacement.
4. `npx tsx --env-file=.env scripts/curated-list.ts show <postId>` prints every anime with its facts and MAL's synopsis. Write the intro to `storage/specs/<slug>-list-intro.txt` (gitignored) and store it:
   ```bash
   npx tsx --env-file=.env scripts/curated-list.ts intro <postId> storage/specs/<slug>-list-intro.txt
   ```
   The script rejects an intro that breaks the rules; fix it and rerun. It prints the finished caption (intro, then a numbered list with year, episodes and MAL score, then a closing question; hashtags are added by the app).
5. Report the headline, how many images were made, the review link `http://localhost:3000/posts/<id>` and the caption. Approving and publishing happen in the dashboard (all images go out as one post). Canva is optional and only gets the cover, exactly as in step 8.

### Intro rules

Same limits as the [summary rules](#summary-rules): 2-4 short sentences, at most 450 characters, no hashtags, links or "Source:" line, your own voice. Write about the **list's theme** (why these titles belong together and what a viewer gets from them), not a summary of each anime. Nothing that is not in the synopses or the facts: don't invent ratings, awards, plot or viewing advice you cannot back up. Don't repeat the numbered list, the scores, years or episode counts; the caption already carries them.

## Meme reposts (one anime meme a day)

A sixth kind of post: an anime meme from Reddit, **reposted as it is** (no poster is rendered; the downloaded image goes out) with the original poster credited in the caption. `scripts/meme.ts` reads the public RSS feeds of r/Animemes, r/goodanimemes, r/anime_irl and r/AnimeFunny (no login), drops posts already used or skipped and anything older than 48 hours, and saves each image under `storage/memes/preview/`. **You are the watermark and safety check**: the code cannot see inside the image. Needs `db:dev` (no `dev:web`).

### `/make-poster meme` (also the daily scheduled run: no questions, exactly one draft)

1. Preflight, as in step 1 above (the dashboard must be up so the user can review).
2. `npx tsx --env-file=.env scripts/meme.ts candidates 8`. If a subreddit answers 429 it is only rate-limited; work with what loaded. If nothing loads, wait a minute and retry once, then report that and stop.
3. **Read every image file it lists** and pick the first one that passes all of these:
   - it is an anime/manga meme (not a game, real-life or political meme);
   - **no watermark or burned-in credit**: no iFunny/9GAG/TikTok/Instagram/Twitter logo or @handle, no "made with" stamp, no site name in a corner or bar (look at all four corners and the bottom edge; zoom by reading again if unsure). A Reddit username in the caption of the post is fine, one painted on the image is not;
   - safe for a general Facebook page: no nudity, sexual jokes, slurs, gore or heavy profanity;
   - the joke needs no spoiler of a currently airing show and is readable in English;
   - not a duplicate of a meme we already posted.
4. For every candidate you reject run `npx tsx --env-file=.env scripts/meme.ts skip <redditId>` so it is never offered again. **Never crop, blur or edit an image to hide a watermark**; reject it instead.
5. Write one line in your own words that sets up the joke without explaining it (one line, at most 200 characters, no hashtags or links) to `storage/specs/<redditId>-meme-line.txt` (gitignored) and run `npx tsx --env-file=.env scripts/meme.ts create <redditId> storage/specs/<redditId>-meme-line.txt`. Leave the line out to use the Reddit title.
6. If no candidate passes, skip them all, report that nothing qualified and stop; do not lower the bar to make a post.
7. Never approve or publish. Report the title, subreddit, author, the review link `http://localhost:3000/posts/<id>` and the caption. The caption ends with `Credit: u/<author> on r/<subreddit>`; keep that line.
