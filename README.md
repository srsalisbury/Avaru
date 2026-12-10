# Avaru Racing website

Static site for Avaru Racing. No build step: every page is plain HTML with its styles inline.

## Pages
| File | Page |
|---|---|
| `index.html` | Home |
| `fleet.html` | Fleet: every ship is an expandable entry here (copy the Aeres entry for a new ship) |
| `hangar.html` | The 3D hangar: `hangar.html?ship=eka`, `?ship=zelon` or `?ship=aeres` (any other address goes back to the fleet) |
| `story.html` | Our story |
| `races.html` | Races |
| `partners.html` | Partners |
| `join.html` | Join the team |

`assets/` holds the logos and the background grid. Fonts (Michroma, Tektur, Inter) load from Google Fonts.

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
| `assets/ship-viewer.js`, `assets/ship-viewer.css` | The viewer |
| `assets/three/` | three.js r160 (vendored, loaded through the import map in `hangar.html`) |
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
- `_headers` makes browsers check for a newer `ship-viewer.js` and `ship-viewer.css` on every visit.
- `hangar.html` asks for them with a version number (`?v=4`). **Raise that number whenever you change the viewer.**

## Publishing (Cloudflare Pages)
Cloudflare Pages publishes the GitHub repository on every push:
- `main` is the live site, https://avaru.racing.
- `preview` is a preview deployment for checking changes first.

Work on `preview`. When it's ready, fast-forward `main` to it and push.

## Still to fill in
- Discord invite and YouTube channel links (search for `discord.gg/` and `youtube.com/`).
- The Workshop link (search for `#workshop`).
- Anything in square brackets, such as race dates, tracks and the debut race.
- The test pilot application form (`join.html`) needs somewhere to send applications: set `data-endpoint` on `#pilot-form` to a form service URL (for example a Formspree form). Until then, sending it tells the applicant applications aren't connected yet.
