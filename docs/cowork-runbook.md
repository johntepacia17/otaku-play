# OtakuPlay poster pipeline: runbook for Cowork

Goal: turn recent MyAnimeList (MAL) news into Facebook posters for facebook.com/otakuplay11.
This is the same procedure as the Claude Code skill in `.claude/skills/make-poster/SKILL.md`, written so another
agent (Cowork) can follow it. Work from the repo folder `otakuplay-app`.

> Assumption: Cowork can open this folder, run shell commands (Node 22+) and view image files. If it cannot run
> commands, the fetch/poster steps below cannot be done; only the dashboard review step works from a browser.

## 0. Before every run (preflight)

1. Postgres is running on port 5432 (`npm run db:dev`, keep that terminal open).
2. The app is running (`npm run dev`: web on http://localhost:3000 and the worker). Check
   `http://localhost:3000/api/health` returns `{"ok":true}`.
3. Facebook token is valid: `npx tsx --env-file=.env scripts/check-facebook.ts` must say "page ok".
   If it says the token expired, stop and ask the owner. Do not try to fix tokens yourself.
4. Never print, edit or send anything from `.env`.

## 1. Fetch news

```bash
npx tsx --env-file=.env scripts/news.ts list
```

Lists stories that do not have a poster yet. Pick the ones the owner wants (or ask). One story at a time from here.

**Unattended batch ("auto mode"):** use `npx tsx --env-file=.env scripts/news.ts worklist 3` instead. It ingests the
feed and prints, first, stories the owner queued with the dashboard's **Generate** button (empty drafts that
`create-post.ts` fills in) and then the newest stories without a poster. Work through them without asking
questions. Skip roundups, lists and forum-style threads, and stories without usable art
(`npx tsx --env-file=.env scripts/news.ts skip <url>` so they are not retried). Never approve, publish or touch
Canva in an unattended run: stop at READY drafts and report the review links and the skipped stories.
Read a story:

```bash
npx tsx --env-file=.env scripts/news.ts show <mal-news-url>
```

It prints the article text, related MAL entries and the images in the article.

## 2. Find and check the art

Order: article images, then `npx tsx scripts/art.ts lookup <title|malId>`, then
`npx tsx scripts/art.ts pictures <malId>` (Jikan is often down: HTTP 504; just skip it), then a web search for the
official key visual or cover.

For every candidate: `npx tsx scripts/art.ts inspect <imageUrl>`. It prints the size (at least 600px wide, 1000px+
is sharp) and saves the file under `storage/_inspect/`. **Open the saved image and look at it.** Use it only if:

- it clearly shows this anime (right characters/franchise); not fan art; not a watermark-heavy repost,
- the main characters' faces are in the upper ~55% of the picture, below the brand bar (top ~10%). The headline
  covers the bottom ~45% of the poster. If the faces are low, set `focus` (below) or choose different art.

If there is no trustworthy image of at least 600px, **skip the story** and say why. Do not make a poor poster.

## 3. Write the spec

Save as `storage/specs/<slug>.json`. Examples in `scripts/examples/`.

```json
{
  "tag": "NEWS",
  "headline": "TOKYO RAVENS LIGHT NOVEL SERIES ENDS WITH 18TH VOLUME",
  "highlight": "18TH VOLUME",
  "subtitle": "The final volume of Kouhei Azano's school supernatural series arrives this winter",
  "animeTitle": "Tokyo Ravens",
  "imageUrl": "https://…exact URL you inspected…",
  "focus": { "x": 0.5, "y": 0.42, "zoom": 1 },
  "imageCredit": "Official volume 16 cover via Tokyo Ravens Wiki",
  "caption": "Goodbye, Ravens. …",
  "hashtags": ["#TokyoRavens", "#LightNovel", "#OtakuPlay", "#anime"]
}
```

Rules (the app rejects specs that break them):

- `headline`: UPPERCASE, 4–12 words (aim for 6–10), at most 90 characters. State the news plainly. No clickbait.
- `highlight`: 2–4 consecutive words copied exactly from the headline. It is drawn in blue.
- `subtitle`: one factual line, at most 14 words and 100 characters.
- `caption`: 2–4 short sentences, at most 700 characters, **no hashtags inside it**, **no "Source" line**.
  Write it **in your own words**: do not reuse MAL's sentences, opening or order of facts, and do not just swap
  synonyms. Open with a hook or the fan angle, group the facts differently. Facts (names, dates, numbers,
  platforms) must be exactly right. Never invent facts.
- `hashtags`: 4–6, each `#` plus letters/digits/underscores. Title tags first, then always end with `#OtakuPlay`
  and `#anime`. (They live here because captions may not contain hashtags; the app posts them right after the
  caption.)
- `focus`: `x`, `y` = where the main subject's face is (0–1, top-left is 0,0). `zoom` 1–2.5. The image is placed so
  that point lands near the upper third of the poster. Zooming in moves lower faces _further down_, so prefer
  zoom 1 and, if needed, different art.
- `imageUrl` must be the exact URL you inspected. The credit line is for the owner's records; it is not posted.

## 4. Create the draft and check it

```bash
npx tsx --env-file=.env scripts/create-post.ts <mal-news-url> storage/specs/<slug>.json
```

It validates the spec, downloads the image, creates the post and renders the poster. It prints
`post <id> READY -> storage/posters/<id>.png` and a review link `http://localhost:3000/posts/<id>`.

**Open `storage/posters/<id>.png` and look at it.** Check: faces are not under the headline, the NEWS pill or the
brand bar at the top, no text is cut off, the image is sharp, the blue highlight is right. If not, change `focus` or the image and create a
new post (tell the owner the earlier draft can be rejected in the dashboard).

If it fails with `ECONNREFUSED`, Postgres is down: ask the owner to start it. If it fails with an encoding error
mentioning WIN1252, see "Known problems".

## 5. Review and publish: the owner's decision

Default: **stop at a READY draft and send the owner the review link.** The owner opens the post, checks the live
preview and caption, edits if needed, and clicks **Approve & publish to Facebook**. Publishing is public and cannot
be undone from here, so Cowork must **not** click it unless the owner has said so for that specific post.

If the owner does ask Cowork to publish a post:

1. Confirm the post id and show the exact text that will go out (caption, blank line, hashtags) and the poster.
2. Run the preflight again (token valid, worker running and restarted after any `.env` change).
3. Open `http://localhost:3000/posts/<id>` and click **Approve & publish to Facebook** once. Do not retry on
   failure; read the error on the post page and report it.
4. Check the worker log for `facebook publish done`, then confirm on facebook.com/otakuplay11 in a logged-out/
   private window. Do not publish a second time if you cannot see the first one: ask the owner.

Safety rails already in the app: one post per approval, a daily cap (Settings page), duplicate protection (a post
that already has a Facebook id is never posted twice) and no automatic retries on publish.

## 6. Optional: Canva

Optional and only if the owner asks. Upload `storage/posters/<id>.png` to Canva and create a 1080×1350 design from
it; the result is a flat image. Save the link with
`npx tsx --env-file=.env scripts/set-canva-url.ts <postId> <canva-url>`.

## 7. Recommendation posters ("If you liked X, you might like Y")

The poster itself is built by code from MyAnimeList data; the agent chooses nothing on the poster and only writes
the caption's summary of the recommended anime. Posters are queued by the owner from **Recs** in the dashboard.

1. List the posters that still need a summary: `npx tsx --env-file=.env scripts/recommend.ts pending`.
2. For each, `npx tsx --env-file=.env scripts/recommend.ts show <postId>` prints the facts and MAL's synopsis.
3. Write the summary to a text file and store it:
   `npx tsx --env-file=.env scripts/recommend.ts summary <postId> <file.txt>`. The script rejects a bad one.

Summary rules: 2-4 short sentences, at most 450 characters, about the recommended anime. **In your own words, never
MAL's sentences or order.** Premise only, no spoilers, nothing not in the synopsis or facts. No hashtags, links or
"Source:" line, and don't repeat the score, year or episode count (the caption already has them). Never approve or
publish: that stays with the owner. Making a new pair (`recommend.ts search`, `recs`, `create`) needs the owner's choice.

## Known problems

- **Facebook token expired** ("Session has expired", code 190): the token was made from a short-lived user token.
  Needs a Page token made from a _long-lived_ user token (debugger shows "Expires: Never"). Owner action.
- **Posts may not be publicly visible** if the Meta app is in Development mode. Not yet confirmed on this Page; if a
  published post is not visible in a private window, the app must be switched to Live. Owner action.
- **Jikan 504s**: the free Jikan API is often down; use article images, AniList, or a web search instead.
- **Database encoding**: the local dev database may be WIN1252, which cannot store "☆" or Japanese text. The news
  scripts replace unsupported characters with spaces. Fresh databases created with `npm run db:dev` are UTF8.
- **Browser preview shows a broken image** for hosts that block hotlinking: already handled in the dashboard.
- Never publish to Facebook, edit `.env`, or delete anything on Facebook without the owner's explicit say-so.
