# Make the rest of milesallen.site match the new homepage

You are working in my `miles-web` repo, the source of https://milesallen.site. It's hand-written static HTML with no build step, plus a small Node backend in `server/`.

`index.html` and `404.html` in the repo root are my new design. Restyle the pages the homepage links to so the whole site looks like one site. Keep my words, my links, and everything that already works.

## Before you change anything

1. Make a new git branch. Don't push to the main branch or deploy. I'll look first.
2. Read `index.html` all the way through (skip the long base64 images) and open it in a browser at 1280px and 390px wide. Do the same with `404.html`. They are the reference. If this prompt and those files disagree, the files win.
3. Run `npm test` and write down the result, so you can tell later if you broke something.
4. Open each page before you edit it. Some have scripts that depend on specific ids and classes.

## The look

**Colors.** Flat blocks of color only. No gradients, glows, shadows, or glass effects.

| Use | Value |
|---|---|
| Blue | `#0038ff` |
| Orange | `#ff6a1f` |
| Black | `#000` |
| White | `#fff` |
| Small grey text on white | `#565656` |

White text goes on blue and black. Black text goes on orange and white. Never put orange text on white or blue.

**Type.** From Google Fonts: "Special Gothic Expanded One" for headings, "Special Gothic" for everything else. Copy the font link and the `:root` variables from `index.html`. Headings are big, tight, and in sentence case.

**Shape.** Square corners and lots of space. Lists are rows with 2px black lines between them that fill with color on hover, like the project list on the homepage. Don't turn everything into a grid of cards.

**Leave out:** ALL CAPS labels, `// DEVLOG 005` style labels above headings, icons next to every heading, emoji, pill-shaped tags, and text smaller than 13px.

**Motion.** Nothing should fade or slide in as you scroll. Only animate something if it shows what that project does. Respect `prefers-reduced-motion`.

## Shared files

Create these two files and use them on every page you restyle:

- **`/site.css`**: the variables, base styles, nav, buttons, row lists, and footer, copied from `index.html`.
- **`/site.js`**: the small things every page needs:
  - load `/analytics.js`, only when the hostname is milesallen.site
  - the Konami code pancake rain, copied from `index.html`
  - my two other secret codes, copied from the end of `index.html`

Leave `index.html` and `404.html` self-contained. They don't need to load these files. The only edit to make in them is changing `https://milesallen.site/...` page links to links that start with `/`, so they work when I run the site locally. Keep the full address in the canonical, `og:` and JSON-LD tags. In their scripts, the full address also appears as the base for the secret codes and the 404 search, so change it there too and check that both still work.

Pages you restyle should stop loading `projects/style.css`, `projects/script.js`, and GSAP. That removes the old theme picker, custom cursor, progress bar, toasts, shortcut popup, and scroll animations. That's on purpose: the site has one look now. Don't delete those old files, because other pages still use them.

## Every page gets

- **Nav:** "Miles Wolf Allen" on the left, linking to `/`. On the right: About, Projects, Devlog, Contact, linking to `/#about`, `/#projects`, `/#devlog`, `/#contact`.
- **Footer:** the same links as the homepage footer, on blue.
- **Head tags:** keep each page's own title, description, canonical, and share tags. If a page has no share image, use `https://milesallen.site/og.png`.
- **Links between pages** that start with `/`. Old links to `index.html#blog` become `/#devlog`.

## Pages to restyle

**Project pages (13)**, in `projects/`: `omniemu`, `gelectron`, `fedl`, `geode-mod`, `command-move`, `notching-it-up`, `noto`, `nova`, `music-app`, `rhythm-game`, `moon-gaming`, `decompilations`, `issue-tracker`

- The top is one full-width block of color with the nav, the project name very large, the tagline, and the links as buttons. Use black for OmniEmu and orange for Gelectron, like their homepage tiles. Use blue for the rest.
- Turn the row of chips (status, language, license) into one plain sentence, like the small line on the homepage tiles.
- Keep the live GitHub numbers (`gh-stars`, `gh-forks`, `gh-issues`, `gh-lang`) and the script that fills them in. Show them like the big blue numbers in my About section. `fedl.html` has its own live numbers instead (`fedl-levels`, `fedl-runs`, `fedl-commits`, `fedl-stars`), so keep those. If a number doesn't load, hide it instead of showing `--`.
- Features become a simple two-column list: bold name, then the sentence.
- Keep all tables, code samples, and install steps. On phones, wide ones scroll inside their own box.
- End with a big link to the next project.
- For OmniEmu and Gelectron, reuse the animation from that project's homepage tile near the top.

**Devlog posts (6)**, in `blog/`: `omniemu-devlog`, `gelectron-devlog`, `fedl-devlog`, `command-move-devlog`, `nova-devlog`, `diskette-devlog`

- Black top block with the title large in white, then the date and tagline.
- The post is one column about 68 characters wide, at 19px or so, easy to read.
- End with a link to the project it's about and a link to the next post.

**Info pages:** `now.html`, `uses.html`, `colophon.html`

- White page, big heading. Each section has its heading on the left and its text on the right, like "Who's Miles?" on the homepage.
- `colophon.html` describes how the site is built. Update only the facts this redesign makes wrong, such as the fonts and GSAP, and show me those edits.

**Pages with their own scripts.** Change the styling only. Keep every id, class, and data attribute the scripts use, and test that everything still works.

- `games.html`: keep the `#lunch` link target working, because the homepage uses it.
- `experiments.html` (Internet History): long and interactive, so do it on its own.
- `avengers chaklist.html`: keep the file name and the saved progress. Progress is saved in a cookie by checkbox order, so don't add, remove, or reorder the checkboxes.
- `tone.html`: this is a working tool. Change its colors, fonts, and nav, and leave the layout and sound code alone.
- `dashboard.html` and `dashboard.css`: keep the offline screen and the `#offline` preview working.
- `redesign/hub.html`: restyle the hub page only, not the old redesigns it links to.

## Don't touch

- `server/`, `tests/`, `docs/`, `analytics.js`, `site-config.js`, and any `.env` file
- The games themselves: everything in `games/`, and `projects/cinder/`, `dino/`, `flipside/`, `fullsend/`, `scarper/`
- `moon-vault.html` and how its password check works
- The old designs in `redesign/` (except `hub.html`) and `remake/`
- Any page not listed above, such as `quotes.html`, `music.html`, and `projects/cube-methods.html`. Tell me which ones are left and I'll decide.

`blog/trip.html` is an exact copy of `blog/command-move-devlog.html`. Don't delete it. Just remind me about it.

## My words

Keep my writing and my jokes. Don't rewrite my sentences to sound more professional. Don't make up features, numbers, dates, or quotes. If something looks out of date or wrong, tell me instead of changing it.

## Order

1. Build `site.css` and `site.js`, then do `projects/omniemu.html`, `blog/gelectron-devlog.html`, and `now.html`.
2. **Stop and show me those three.** Wait for my OK.
3. Do the rest of the project pages, posts, and info pages.
4. Do the pages with their own scripts, one at a time.

## Check before you say it's done

For every page you changed:

- Open it at 1280px and 390px wide and look at it. Nothing overlaps, gets cut off, or scrolls sideways.
- No errors in the browser console.
- Every link on it works, including the `#` ones.
- You can use it with only a keyboard, and you can see what's focused.
- Compared with the old version in git, no text, link, or feature is missing unless this prompt says to remove it.

Then run `npm test` again and compare it with the first run. Finish with a short list of what you changed, what you left alone, and anything I need to decide. Delete this `PROMPT.md` so it doesn't end up on the public site.
