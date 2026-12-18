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
- **No cast news.** Never make a poster from a casting or cast-announcement story: "joins the cast", "new cast members", "cast revealed", voice-actor casting for a character, "stars X as Y", cast comments. Skip it (`news.ts skip <url>`) and say why. This overrides any older habit of treating casting as a poster subject. A story that merely mentions the cast alongside bigger news (new season date, trailer, key visual, staff) is fine: write it around the headline news and leave the cast out. Obituaries and creator/artist news are still allowed.
- Scraping stays polite: only the helper scripts below touch MAL (they already throttle).
- Don't print or edit `.env` values.

## Modes

- **Interactive (default, `/make-poster`)**: follow the steps below, asking the user which stories to make.
- **Recommendation (`/make-poster rec [title]`)**: make an "If you liked X, you might like Y" poster. Follow [Recommendation posters](#recommendation-posters-if-you-liked-x-you-might-like-y) instead of the news steps.
- **Anniversary (`/make-poster anniv [date]`)**: make an "On this day" poster for an anime that premiered on that day in an earlier year. Follow [On this day posters](#on-this-day-posters-20-years-ago-today) instead of the news steps.
- **List (`/make-poster list`)**: make a hand-picked anime list poster set (a cover plus pages of four). Follow [List posters](#list-posters-a-hand-picked-anime-list) instead of the news steps.
- **Meme (`/make-poster meme`)**: pick one fresh anime meme from Reddit, check it has no watermark, and make a READY draft. Follow [Meme reposts](#meme-reposts-one-anime-meme-a-day) instead of the news steps; this is also what the daily scheduled task runs.
- **Scene meme (`/make-poster scene`)**: find subtitled screenshots of an airing anime on the web (or use the user's own inbox folder) and turn them into a stacked collage with a funny hook and a `Source: <anime>` line. Follow [Scene memes](#scene-memes-screenshots-of-an-airing-anime) instead of the news steps.
- **Auto (`/make-poster auto [N]`, default N = 3)**: unattended, for scheduled runs. Same steps 3–7, but:
  1. Preflight (step 1). If the web app or database is down, stop and report; don't try to start servers.
  2. Build the worklist with `npx tsx --env-file=.env scripts/news.ts worklist <N>`. It ingests the feed, then lists
     stories queued from the dashboard's **Generate** button first (they are empty drafts that `create-post.ts`
     fills in), followed by the newest stories without a poster. Do queued stories first, then fill up to N total.
  3. **Do not ask questions** (no AskUserQuestion). Decide yourself.
  4. **Skip** a story when it is not a good poster subject or has no trustworthy image of at least 600px: roundups,
     lists and forum threads (e.g. simulcast lists, "licenses" roundups), casting / new-cast announcements (see
     the hard rule), or art that doesn't clearly show the title.
     Mark it with `npx tsx --env-file=.env scripts/news.ts skip <url>` so the next run doesn't retry it, and note why.
  5. For each story you do make, follow steps 3–7 completely, including **looking at the art and at the rendered
     poster**. If the first render has faces under the headline, fix `focus` or the image and re-run once.
  5b. After each news poster, add 12 preview images (5 minimum) with [step 7b](#7b-preview-images-more-scenes-of-the-anime-goes-out-in-the-same-facebook-post) when you can find clean stills; otherwise leave it single and say so.
  6. **Never approve or publish** and never send anything to Canva in auto mode. Stop at READY drafts.
  7. Then run `npx tsx --env-file=.env scripts/recommend.ts pending` and write the caption summary for every
     recommendation poster it lists (queued from the dashboard's **Make poster** button), following the
     [summary rules](#summary-rules). Auto mode never picks new anime pairs; that choice stays with the user.
     Then run `npx tsx --env-file=.env scripts/anniversary.ts pending` and write the blurb for every anniversary
     poster it lists, following the [blurb rules](#blurb-rules). Auto mode never picks new anniversaries either.
     Then run `npx tsx --env-file=.env scripts/curated-list.ts pending` and write the intro for every list poster
     it lists, following the [intro rules](#intro-rules). Auto mode never builds new lists; the user picks the anime.
     Then run `npx tsx --env-file=.env scripts/scene-meme.ts pending` and make a scene meme from every inbox folder
     it lists (and, when none are waiting, find one scene yourself), following [Scene memes](#scene-memes-screenshots-of-an-airing-anime) (no questions).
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

Prints the article text, related MAL entries (with MAL ids) and the images embedded in the article. Work out which anime or manga it is about. If the story is a casting / new-cast announcement, stop: skip it (`news.ts skip <url>`) per the hard rule.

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
  "caption": "Ufotable's final trailer just dropped! 🌙\n\nWitch on the Holy Night opens in Japan on November 20, with a theme song by supercell.\n\nThe film adapts the Type-Moon visual novel and comes with new staff details too.\n\nWill you be catching it in theaters?",
  "hashtags": ["#WitchOnTheHolyNight", "#ufotable", "#OtakuPlay", "#anime"]
}
```

Copy rules (these are enforced by `validatePosterSpec` in `packages/core/src/agent/schemas.ts`):

- `tag`: short pill label, max 20 chars (NEWS, TRAILER, RELEASE…).
- `headline`: UPPERCASE, 4–12 words (aim for 5–9), 10–90 chars. State the news plainly: what happened to which title. No clickbait, no questions. Headline recipe, modelled on our best posts ("BERSERK OF GLUTTONY SEASON 2 STARTS IN APRIL 2027", "FRIEZA RETURNS IN DRAGON BALL SUPER: BEERUS ON NOVEMBER 22", "CYBERPUNK: EDGERUNNERS CREATOR HAS IDEAS FOR A THIRD SEASON"):
  - **Title first, then one strong verb, then the key fact** (date, season, studio, result): `<TITLE> <VERB> <FACT>`. Use plain verbs: STARTS, RETURNS, REVEALS, GETS, WINS, ANNOUNCES, ENDS, HITS, LANDS. Present tense.
  - **Owner rule: whenever the story states a confirmed premiere / release date, the headline always carries it (full date with year, e.g. `PREMIERES ON JANUARY 14, 2027`) and `highlight` is that date phrase.** A PV, visual or staff reveal then goes in the subtitle. If only a month is confirmed, use the month and year. Use the date the official site/visual states; if sources differ by broadcast-day convention, note the late-night slot in the caption. To fix an existing draft: `npx tsx --env-file=.env scripts/revise-post.ts <postId> <spec.json>` (keeps image and preview pages).
  - Put the **single most newsworthy fact** in the headline (premiere month/date, season number, the award or nomination, the staff change). Don't cram two news items in; the second goes in the subtitle or caption.
  - Keep the title as fans know it (drop "The Animation", "TV Anime", "Anime Adaptation of"). Don't repeat "ANIME" or "NEWS" (the tag already says NEWS).
  - Aim for a headline that breaks into 3-4 balanced lines at poster size: avoid one very long word or a 12-word run-on. No trailing punctuation, no quotes, no ALL-CAPS slang.
- `highlight`: 2–4 consecutive words copied exactly from the headline (max 5). Rendered in blue. Pick the **payoff**, **always the confirmed premiere/release date phrase when the headline has one** (see the owner rule above), otherwise the tail that carries the fact (`STARTS IN APRIL 2027`, `ON NOVEMBER 22`, `IDEAS FOR A THIRD SEASON`, `BEST ADAPTATION`), not the title.
- `subtitle`: one factual supporting line, 14 words or fewer (max 100 chars). It adds the *second* detail the headline left out (studio, "A new teaser visual was revealed", "It faces Fallout and Mario at The Game Awards"), never repeats the headline.
- `caption`: facts from the story only, max 700 chars, **no hashtags in it**, and no "Source: MyAnimeList" line (the owner wants captions without a source credit). **Write it in your own voice, not MAL's:** don't reuse the article's sentences, lead or order of facts, and don't just swap synonyms. Facts (names, dates, numbers, platforms) must stay exactly right. **Use the OtakuPlay caption layout** (matches the reference posts that perform well): 4 short blocks separated by a blank line (`\n\n` inside the JSON string):
  1. **Hook line**: one punchy sentence with the news in fan-voice, ending in `!` and ONE fitting emoji at the end (e.g. "Fate's hunger returns in April 2027! 🌑", "Camping season returns in April 2027! ⛺", "Frieza is Back! 👑"). Not a copy of the poster headline.
  2. **The core fact**: one sentence, the date / season / platform / studio, stated plainly.
  3. **Context**: one sentence of what makes it matter (where the story picks up, who is back, what it follows). Skip this block if the article has nothing solid to say; never pad with invented detail.
  4. **Engagement question**: one short question that invites a comment ("Will you be watching Season 2?", "Are you excited for the return of the anime? 👇", "Does Edgerunners 2 deserve the win, and do you want a Season 3?"). Prefer a question people answer with a take, not yes/no only.
  Total 3-4 blocks, each 1 sentence (2 at most), 280-500 chars overall. No bullet points, no all-caps shouting, one emoji only (hook line, or the question). If `create-post.ts` fails with a database character-set error, remove the emoji and rerun.
- `hashtags`: 4–6, each `#` plus letters/digits/underscores; title tags first, then always end with `#OtakuPlay` and `#anime`. (They go here, not in the caption, because the caption must not contain hashtags; the app posts them as the line right after it.)
- `focus`: the headline covers the bottom 45% of the poster and the brand bar the top 10%. If the subject sits in the lower half of the picture, set `focus` to the face position and `zoom` 1.3–1.8. If the art is already composed with the subject in the upper two thirds, use `0.5 / 0.5 / 1`. Zoom is 1–2.5.
- `imageUrl` must be the exact URL you inspected.

### 7. Create and render the post

```bash
npx tsx --env-file=.env scripts/create-post.ts <mal-news-url> storage/specs/<slug>.json
```

It validates the spec like the agent does (fix anything it lists and rerun), downloads the image, creates the post, renders the PNG and prints `post <id> READY -> storage/posters/<id>.png` plus the review URL.

**Look at the result:** Read `storage/posters/<id>.png`. Check that the face is below the brand bar and above the headline, the text is not cut off, the blue highlight is right and the image is sharp. If not, adjust `focus` (or pick another image), then rerun step 7 — this creates a new post; tell the user the earlier one can be rejected in the dashboard.

### 7b. Preview images (more scenes of the anime, goes out in the same Facebook post)

After a news poster is READY, add pages of sample scenes / trailer stills so the post goes out as a multi-photo set: the poster first, then pages of stacked stills (3 per page; 12 stills make 4 pages). **Collect 12 images** (the maximum): always aim for 12 clean stills, spread across different characters and moments. Fall back to fewer only when 12 clean ones truly cannot be found (never fewer than 5), and say how many you got. In interactive mode ask the user once whether they want it; in auto mode always try.

1. Find stills of this anime: WebSearch for the title plus "PV screenshots" / "preview images" / "trailer stills", the official site, and news pages that embed full-size stills (Anime Corner, Anime News Network, Crunchyroll news, Natalie). Pull image URLs from a page with PowerShell (`Invoke-WebRequest` then a regex for `.jpg|.png`), preferring full-size files over `-300x169` thumbnails. Earlier-season or episode-preview stills of the same anime are fine when the new PV has none; the caption must not pretend they come from the new announcement.
   **Best source: frames from the official trailer/PV.** If the official upload (publisher's YouTube channel) exists, download it into the scratchpad/temp folder (outside the repo) with `python -m yt_dlp -f "bv*[height<=1080]+ba/b[height<=1080]" --merge-output-format mp4 -o <dir>\clip.%(ext)s <youtube url>` (install once with `python -m pip install --user yt-dlp`), cut frames with `ffmpeg -i clip.mp4 -vf "fps=1/3,scale=1280:-2" f_%02d.png`, tile them into a contact sheet (`-framerate 1 -i f_%02d.png -vf "scale=480:-2,tile=4x6"`) and Read it to choose 12 clean frames (use a denser `fps=1/2` and several sheets for a long trailer; if a PV puts character-name captions on most frames, keep them, they are the official promo's own text, but skip frames with another outlet's logo; skip text cards, credit rolls, black/transition frames, spoilers). `previews.ts add` accepts those local PNG paths as well as URLs. Interactive/auto note: only download official promo videos, never reuploads.
2. `npx tsx scripts/art.ts inspect <url>` each one and **look at it** (Read). Keep only stills that: show the right anime, are 600px+ wide, have **no other outlet's watermark, logo or @handle** (e.g. "Otaku Insider" corner badges: reject), are not a screenshot of a website, and give away no big spoiler. Prefer variety (different characters and moments), landscape frames.
3. `npx tsx --env-file=.env scripts/previews.ts add <postId> <url> <url> <url> <url> <url> [...]` crops each still to fill a 1080-wide row, stacks them on gold-divided pages with a small @otakuplay11 tag, saves them as `posters/<id>-p1.png`, `-p2.png` and sets `Post.posterPages`. **Look at each page.** Never edit stills to hide anything.
4. If you cannot find even 5 clean stills, leave the poster as a single image and say so. `previews.ts remove <postId>` undoes it. Editing the post in the dashboard re-renders only the poster and keeps the preview pages.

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
2a. **Research what is viral first (owner request).** Before picking, use WebSearch (and the browser tools if available) to see which anime memes are trending right now on other social media too: Facebook anime meme pages and groups, X/Twitter, Instagram, Tumblr, 9GAG, iFunny and Pinterest, not only Reddit. Use this as a popularity signal: prefer a Reddit candidate whose meme or template is also going around elsewhere. Only repost a meme that is **not original paid/branded content and has no watermark, logo or @handle**; never copy one from a page that stamps its own watermark. Never crop or edit out a watermark. `meme.ts create` currently only accepts Reddit ids from `candidates`, so a viral meme found elsewhere can only be used if the same image appears in the candidate list; otherwise note it in the report as a lead (do not edit code or fabricate an id).
2. `npx tsx --env-file=.env scripts/meme.ts candidates 8`. If a subreddit answers 429 it is only rate-limited; work with what loaded. If nothing loads, wait a minute and retry once, then report that and stop.
3. **Read every image file it lists** and pick the first one that passes all of these:
   - it is an anime/manga meme (not a game, real-life or political meme);
   - **no watermark or burned-in credit**: no iFunny/9GAG/TikTok/Instagram/Twitter logo or @handle, no "made with" stamp, no site name in a corner or bar (look at all four corners and the bottom edge; zoom by reading again if unsure). A Reddit username in the caption of the post is fine, one painted on the image is not;
   - safe for a general Facebook page: no nudity, sexual jokes, slurs, gore or heavy profanity. **Audience: women and men both.** Mild, teasing fan service (a flirty or fanservice-y character, a bit of cleavage or a towel, playful innuendo-free teasing) is fine and often welcome; nothing revealing, explicit, sexual or fetishy (no exposed nipples or underwear-focused shots, bedroom/sex scenes, sex toys, "magazines/tissues" jokes). Vary the picks: don't favour only romance/blushing-girl comics, include action, shonen, isekai and gag memes that men and women both enjoy;
   - the joke needs no spoiler of a currently airing show and is readable in English;
   - not a duplicate of a meme we already posted.
4. For every candidate you reject run `npx tsx --env-file=.env scripts/meme.ts skip <redditId>` so it is never offered again. **Never crop, blur or edit an image to hide a watermark**; reject it instead.
5. Write one line in your own words (one line, at most 200 characters, no hashtags or links). **It must be genuinely funny and catchy**, the owner's explicit request: a punchy hook with a twist, a relatable "me when" angle or a playful quote of the characters, built to make people laugh and tag a friend. Never a flat description of the panels ("Starting a staring contest was the easy part" is too bland). One emoji is fine. Do not explain the joke. Draft two or three options and keep the funniest to `storage/specs/<redditId>-meme-line.txt` (gitignored) and run `npx tsx --env-file=.env scripts/meme.ts create <redditId> storage/specs/<redditId>-meme-line.txt`. Leave the line out to use the Reddit title.
6. If no candidate passes, skip them all, report that nothing qualified and stop; do not lower the bar to make a post.
7. Never approve or publish. Report the title, subreddit, author, the review link `http://localhost:3000/posts/<id>` and the caption. The caption is only the hook line; it carries no credit line.

## Scene memes (screenshots of an airing anime)

A MEME post that is a **collage of 3-6 subtitled screenshots** from an anime airing now, stacked in 2-4 rows (a row holds one screenshot or two side by side), with thin blue borders on a background colour the code takes from the screenshots. The caption is two lines: a short funny hook, then `Source: <anime title>`. **Claude Code finds the screenshots on the web itself**; a folder the user dropped into `storage/scenes/inbox/<folder>/` is used first. Needs `db:dev`.

### `/make-poster scene` (also in auto mode and the daily run: no questions, one draft per run unless told otherwise)

1. `npx tsx --env-file=.env scripts/scene-meme.ts pending`. Folders the user dropped come first: skip to step 4 for them.
2. Pick the show: `npx tsx --env-file=.env scripts/scene-meme.ts airing 25` lists shows airing now, with ones not memed lately first. Choose one that has a recent episode and a fan following; vary the genre between runs (romance, action, isekai, comedy). If Jikan is unreachable, use WebSearch for "anime airing this season" instead.
3. **Search the web for subtitled screenshots of one scene** of a recent episode (use WebSearch and the browser tools): Reddit episode discussion threads, screenshot/screencap posts, fan wikis and screencap sites. Look for 3-6 stills from **one scene** (same location and characters) with English subtitles that form a mini story. Never take another page's finished collage or meme (listani and similar pages stamp their own look and source line): collect the raw stills only. Download the direct image URLs with `npx tsx --env-file=.env scripts/scene-meme.ts fetch <show-episode-folder> <url> <url> ...` (at least 640px wide; smaller ones are refused). Only well-lit, subtitle-readable frames.
4. **Read every screenshot.** Reject a scene (report why) when any screenshot carries a watermark, site logo, @handle or another outlet's bug in a corner or edge, is NSFW (audience is women and men: mild fan service is fine, nothing revealing or sexual), or spoils a major twist. Never crop or edit out a watermark. Drop a weak frame as long as 3 remain; if fewer than 3 clean frames remain, move on to another show or scene. After 3 shows with nothing usable, stop and report what you tried.
5. Confirm the anime with `npx tsx --env-file=.env scripts/scene-meme.ts search <title>` (MAL id, and whether it is airing this season or started last season). Use the title fans use (the English title when that is the common one, else the romaji short name). If you cannot tell which anime a user-dropped folder is, report it and stop rather than guessing.
6. Order the screenshots so the subtitles read as a joke: setup first, punchline last. Choose the `layout`: wide shots and **long subtitles in full rows** (a half tile crops the sides), a reaction pair or two close-ups side by side in one row. 3-4 rows of 3-5 screenshots is the sweet spot.
7. Write the hook (the first caption line): **short, funny and catchy**, 2-8 words is typical, in the style of "Yes ma'am", "Giga chad", "Straight to the confession", "Why are they looking at him like that?" or "The duo's journey continues": a reaction, teasing label or playful question about the scene, never a plot summary. One line, at most 200 characters, no hashtags or links. Draft two or three and keep the funniest. (The dev database strips emoji; the user can add one in the dashboard.)
8. Save the spec to `storage/specs/<folder>-scene.json` (gitignored):
   `{ "animeTitle": "...", "malId": 12345, "line": "...", "files": ["01.png", "02.jpg", "03.png"], "layout": [[0], [1, 2]] }`
   Run `npx tsx --env-file=.env scripts/scene-meme.ts preview <folder> storage/specs/<folder>-scene.json` and **read the preview PNG**: subtitles readable and not cut off, faces not cropped away, background pleasant. Adjust and preview again if needed.
9. `npx tsx --env-file=.env scripts/scene-meme.ts create <folder> storage/specs/<folder>-scene.json` makes the READY draft and moves the folder to `storage/scenes/used/<postId>/`. To change the hook later: `scene-meme.ts line <postId> <line.txt>`. A folder you rejected stays in the inbox: delete it so it is not retried.
10. Never approve or publish. Report the anime, the source pages you took the stills from, the caption and the review link `http://localhost:3000/posts/<id>`.
