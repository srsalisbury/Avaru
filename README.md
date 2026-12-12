# Avaru Racing website

Static site for Avaru Racing. No build step: every page is plain HTML with its styles inline.

## Pages
| File | Page |
|---|---|
| `index.html` | Home |
| `fleet.html` | Fleet: every ship is an expandable entry here (copy the Aeres entry for a new ship) |
| `hangar.html` | The 3D hangar: `hangar.html?ship=eka`, `?ship=zelon` or `?ship=aeres` (any other address goes back to the fleet) |
| `story.html` | Our story |
| `races.html` | Races & results |
| `results/<event>.html` | One page per race (and the Greeble contest), linked from the races page and the fleet's honours |
| `news.html` | News: every post, and the subscribe box (see News below) |
| `news/<slug>.html` | One page per news post |
| `partners.html` | Partners |
| `join.html` | Join the team |
| `coming-soon.html` | Where the Discord and YouTube links go until they exist |

Pages in `results/` and `news/` link to everything else with `../` in front (`../fleet.html`, `../assets/...`).
The race pages used to sit in the top folder: `_redirects` sends their old addresses to the new ones.

## Folders
| Folder | What |
|---|---|
| `assets/css/`, `assets/js/` | Shared styles and scripts: news, race results, the 3D viewer |
| `assets/data/` | `news.json`, the list of news posts |
| `assets/brand/` | Logos, the emblem (also the browser tab icon) and the email logo |
| `assets/bg/` | Darkened track photos behind page openings, the background grid, the classified blueprint |
| `assets/ships/` | Ship photos, blueprints and 3D models |
| `assets/tracks/`, `assets/flags/`, `assets/team/` | Track photos, country flags for results, the founders' portraits |
| `assets/news/` | Pictures made for news posts |
| `assets/vendor/three/` | three.js, used by the 3D viewer |
| `functions/api/` | Cloudflare Pages Functions for the news subscriptions |
| `.github/` | The news email and the Action that sends it |

Fonts (Michroma, Tektur, Inter) load from Google Fonts.

## Classified pages
Ship pages that have not been revealed yet are named `<ship>.classified.html` and their photos go in `assets/classified/`. Git ignores both (see `.gitignore`), so they never reach GitHub or the live site. To reveal a ship, rename its page to `<ship>.html`, move its photos into `assets/`, and link to it from the other pages.

## Blueprints and the 3D hangar
Each revealed ship's fleet entry shows its blueprint, full width, with an **Enter the 3D Hangar** button above it
(next to the honours). The button opens `hangar.html`, a full-page 3D viewer of the ship.

### Files
| Path | What |
|---|---|
| `assets/ships/blueprints/<ship>.jpg` | Blueprint for the page, 1920 px wide |
| `assets/ships/blueprints/<ship>.png` | Full-size blueprint (3840 px), opened by clicking the blueprint |
| `assets/ships/models/<ship>/` | Full-detail model: `scene.gltf`, `scene.bin` and `textures/` |
| `assets/ships/models/<ship>.glb` | Lighter single-file model, loaded on phones |
| `assets/js/ship-viewer.js`, `assets/css/ship-viewer.css` | The viewer |
| `assets/vendor/three/` | three.js r160 (vendored, loaded through the import map in `hangar.html`) |
| `_headers` | Cloudflare response headers (see Caching below) |

### Adding a ship to the hangar
1. Export the ship with SE2ShipExport. The blueprint is `shots/blueprint.png` in its export folder.
2. Make the full-detail model folder with the exporter's `repack-web` tool (same detail, split into files no
   larger than Cloudflare's 25 MiB limit), and keep a smaller `.glb` for phones.
3. Put the files in the places above. Make the 1920 px JPG from the blueprint PNG.
4. In `hangar.html`, add the ship to `SHIPS`: name, class, both model paths, and `lightBytes`, the `.glb`'s size
   in bytes (the loading bar uses it if the server compresses the file).
5. In `fleet.html`, copy the Eka's blueprint block and hangar button into the new ship's entry and change the
   names and paths.

### What the viewer does
- **Loading:** a "Loading Hangar" bar, filled by bytes downloaded.
- **Opening animation (about 7.5 s):**
  - The functional blocks fade in and snap into place, one kind at a time: cockpits, batteries, gyroscopes,
    then thrusters. Every other block counts as decorative and arrives with the armor.
  - The hull's lines draw in like a pen from the tail. Each line grows along its length, starting when a line
    connected to it has reached it.
  - The hull's colour sweeps in from tail to nose.
- **Line drawing:** made the way the blueprints are, from the outline, block edges, depth steps and creases.
  The **Wireframe** switch shows the whole ship as lines.
- **Orbit:**
  - The ship turns slowly by itself. Zooming doesn't stop the turning; dragging does.
  - Left alone for a few seconds, it eases back to the starting view and speeds back up.
  - The view can tilt under the see-through grid floor to show the underside.

For checking, add these to the address:
- `&svfreeze=0.4` holds the opening animation at that point (0 is the start, 1 skips it).
- `&svlines` opens in the wireframe view.

### Caching
Cloudflare would otherwise let browsers keep the viewer files for 4 hours. To get changes out straight away:
- `_headers` makes browsers check for a newer `ship-viewer.js` and `ship-viewer.css` (and the news files) on every visit.
- `hangar.html` asks for them with a version number (`?v=4`). **Raise that number whenever you change the viewer.**

## News
The home page shows the three newest posts, and `news.html` lists them all. Each post has its own page.

### Files
| Path | What |
|---|---|
| `assets/data/news.json` | The list of posts. The feeds on the home page, `news.html` and each post's "More news" are built from it |
| `news/<slug>.html` | One page per post (copy `news/zelon-is-here.html`) |
| `assets/js/news.js`, `assets/css/news.css` | Feed cards and the subscribe box |
| `functions/api/subscribe.js` | Sends the "confirm your subscription" email |
| `functions/api/confirm.js` | Adds a confirmed address to the Resend segment "News subscribers" |
| `.github/workflows/news-notify.yml`, `.github/scripts/news-notify.mjs` | Emails a new post to subscribers |
| `.github/news-email.html` | The email layout: a soft light body with navy header and footer bands, so the mint and violet stand out |
| `assets/brand/email-logo.png` | The logo in the emails, a PNG of the gradient logo (email apps can't show SVG) |

### Adding a post
1. Copy `news/zelon-is-here.html` to `news/<slug>.html` and change the title, date, text and pictures. In its
   "More news" block, set `data-exclude` to the new slug.
2. Add the post to the top of `assets/data/news.json`:
   ```json
   {"slug": "<slug>", "url": "news/<slug>.html", "date": "2027-01-15", "type": "Teaser",
    "title": "...", "summary": "One or two sentences for the card and the email.", "image": "assets/..."}
   ```
   - `type` is the category, shown as a coloured badge on the card's picture (with a colour band under it) and in the email: Ship Reveal
     (mint), Teaser (violet), Race Results (gold), Race Preview (lime), Video (coral), Announcement (blue) or Community
     (pink). The colours are listed in `assets/js/news.js`, `.github/scripts/news-notify.mjs` and
     `.github/scripts/email-images.ps1`; change all three together, then run
     `powershell -File .github/scripts/email-images.ps1` from the repo root to redraw the email badges and buttons
     (pictures, so Gmail's dark mode can't fade their text) and commit `assets/brand/email/`.
     On a post's own page, set the same colour on its label (`style="--cat:#51FFC9"`).
   - `"draft": true` keeps a post off the feeds.
   - `"notify": false` posts it without emailing anyone.
3. For several photos (a ship reveal, say), use a slideshow instead of a single `<figure>`: it moves on every
   5 seconds and has arrows, dots and swiping. Copy the one at the top of `news/zelon-is-here.html`:
   `<div class="av-carousel" data-carousel aria-label="Photos of ..."><div class="av-car-track">` then the `<img>`s.

### Subscriptions
- Someone enters an address in a subscribe box. `/api/subscribe` emails them a confirmation link, which works for 7 days.
- The link goes to `/api/confirm`, which adds them to the "News subscribers" segment in Resend, then back to
  `news.html` with a message.
- Every email has an unsubscribe link, handled by Resend.
- Both functions need the `RESEND_API_KEY` variable in Cloudflare Pages (Settings, Variables and Secrets), set for
  Production and Preview.

### Emailing a post
- When a push to `main` adds a post to `assets/data/news.json`, the "News notify" GitHub Action waits for the post to be
  live on avaru.racing (up to 20 minutes), then sends it to every subscriber as a Resend broadcast. Each post is
  sent once, when it first appears. Pushes to `preview` never send anything.
- To try an email first, run "News notify" by hand on GitHub (Actions, News notify, Run workflow) with the post's
  slug and your own address. Entering `everyone` instead sends it to all subscribers, for a post that wasn't sent.
- The Action needs the repository secret `RESEND_API_KEY` (Settings, Secrets and variables, Actions).
- **Test emails from preview:** change `.github/news-test.json` (which post, and `"allCategories": true` for one
  email per category colour; bump `"sent"` to send the same again) and push to `preview`. The "News test email"
  Action sends a "[Test]" copy to the `TEST_EMAIL_TO` repository secret only, with pictures from the preview site.

## Publishing (Cloudflare Pages)
Cloudflare Pages publishes the GitHub repository on every push:
- `main` is the live site, https://avaru.racing.
- `preview` is a preview deployment for checking changes first.

Work on `preview`. When it's ready, fast-forward `main` to it and push.

## Still to fill in
- Discord invite and YouTube channel links (search for `discord.gg/` and `youtube.com/`).
- The Workshop link (search for `#workshop`).
- Anything in square brackets, such as race dates, tracks and the debut race.
