# Punc design

How the Punc site looks as built, for agents making visual changes. Every value below is read from `site/styles.css` unless another file is named. `DECISIONS.md` outranks this file: where they disagree, follow `DECISIONS.md` and fix this one.

## 1. Overview

A photocopied punk zine about books: black ground, one hot pink, warm chalk white for paper and masking tape, Anton poster type for headlines and Fraunces for reading and for the punctuation marks themselves. Shelf covers are Gutenberg covers dithered to pink and black, taped to the wall at slight angles; the home headline is a ransom note cut from magazines. The tokens match joekarlsson.com.

It is not a clean data dashboard, not a light theme (`color-scheme: only dark`), and has no gradients, glass, soft shadows or rounded cards.

## 2. Colors

| Name | Hex | Role | Source |
| --- | --- | --- | --- |
| `--ink` | `#000000` | Page ground, text on pink and chalk, label backs | `site/styles.css` `:root` |
| `--paper` | `#ededed` | Body text, nav links, the right-hand page of the Pages spread | `site/styles.css` `:root` |
| `--chalk` | `#ece6da` | Masking tape, author stickers, hover fill on pager buttons, tooltip ground | `site/styles.css` `:root` |
| `--pink` | `#ff4fd8` | Links, wordmark, numbers, bars, focus ring, cover ground, footer ground | `site/styles.css` `:root` |
| `--muted` | `#a3a3a3` | Captions, counts, axis ticks, placeholders, disabled pager | `site/styles.css` `:root` |
| `--surface-line` | `#3a3a3a` | Hairlines, chart grids, out-of-genre dots, disabled border | `site/styles.css` `:root` |
| `--read-word` | `#1f1f1f` | Words the scanner has already read (fade almost to black) | `site/styles.css` `:root` |
| thin chart line | `#555555` | Thin median lines, dimmer than `--muted` | `site/styles.css` `.chart-line-thin` |
| next-grid ramp | `#3d1335`, `#6e2160`, `#a2308d`, `#d23fb5` | The punctuation "what comes next" heat grid, one pink darker for rarer | `site/styles.css` `.next-1` to `.next-4` |
| theme color | `#000000` | Browser chrome | `site/build.mjs` `<meta name="theme-color">` |

Canvas drawings (score, spiral) read `--ink`, `--paper` and `--pink` from CSS at runtime (`site/src/canvas.ts`); sentence-ending marks draw pink, every other mark paper.

Accent rationing: pink is the only accent. It marks what is a link, a number, a sentence end or the current thing; everything else is paper, chalk or muted on black. Large pink fields (covers, dropzone, footer, paper panel) always carry ink text.

## 3. Typography

Fonts: Anton and Fraunces, self-hosted woff2 in `site/static/fonts/` (latin and latin-ext subsets), `font-display: optional`. Fallbacks `Anton fallback` (local Impact, sized 95%) and `Fraunces fallback` (local Georgia, sized 104.5%) are metric-matched in `site/styles.css`. Monospace is the system `ui-monospace, Menlo, monospace`, used only for the scanner's machine readout and `code`. `lib/fonts/` (Inconsolata, Open Sans) is for the CLI's PDF output, not the site.

| Role | Font | Size | Weight | Line height | Where |
| --- | --- | --- | --- | --- | --- |
| Body | Fraunces | `clamp(1.0625rem, 0.95rem + 0.4vw, 1.25rem)` | 400 | 1.6 | `body` |
| Wordmark | Anton, uppercase | `clamp(2.6rem, 6vw, 4rem)` | 400 | 1 | `.wordmark`, rotated -2deg |
| Nav | Anton, uppercase | `clamp(1rem, 2.4vw, 1.5rem)` | 400 | inherit | `.site-header nav` |
| Ransom headline | Anton caps and Fraunces 700 cut-outs | `clamp(2.4rem, 7vw, 5.5rem)`; 1.95rem on phones | 400 / 700 | 1 | `.ransom .cut` |
| Page title | Anton, uppercase | `clamp(3rem, 10vw, 7rem)` | 400 | 1 | `.page-title`, `.book-title` (0.95) |
| Long book title | Anton, uppercase | `clamp(2.2rem, 5.5vw, 4.5rem)` | 400 | 0.95 | `.book-title-long` (over 40 chars, from `site/build.mjs`) |
| Section title | Anton, uppercase | `clamp(2rem, 5vw, 3.25rem)` | 400 | 1 | `.section-title` |
| View heading | Anton, uppercase | `clamp(1.6rem, 4vw, 2.2rem)` | 400 | inherit | `.view-heading`, `.views button` |
| Lede | Fraunces | `clamp(1.15rem, 1rem + 0.6vw, 1.45rem)` | 400 | 1.6 | `.lede` |
| Big numbers | Anton, pink | `clamp(2.2rem, 5vw, 3.5rem)` | 400 | 1 | `.stats dd`; `.tile-num` `clamp(2.6rem, 2rem + 2.5vw, 3.6rem)` |
| Marks as glyphs | Fraunces, pink | 2.4rem to 2.6rem | 700 | 1 | `.tb-mark`, `.count-mark`, `.cluster-marks` |
| Cover title | Anton, uppercase, ink label | 1.55rem; 1.05rem on phones | 400 | 1.05 | `.cover-title` |
| Cover author | Fraunces on chalk | 1rem; 0.875rem on phones | 600 | 1.25 | `.cover-author` |
| Scanner text | Fraunces | `clamp(1.5rem, 1rem + 2vw, 2.5rem)` | 340 | 1.38 | `.scanner-text` |
| Scanner readout | system mono, uppercase, 0.04em tracking | 12px | 400 | inherit | `.scanner-readout`, `.scanner-tags text` |
| Chart labels | Fraunces | 15px ticks, 18px axis; 21px on phones | 400 | inherit | `.chart-tick`, `.chart-axis` |
| Footer links | Anton, uppercase | `clamp(2rem, 7vw, 4.5rem)` | 400 | 1.1 | `.footer-links` |

Headings and cover labels use `text-wrap: balance`; paragraphs `text-wrap: pretty`.

## 4. Layout

- **Page column:** `--page-max: 1440px`, centered with `--page-inset: max(var(--gutter), calc((100% - 1440px) / 2))`. Gutter `clamp(16px, 4vw, 48px)`. At 2560 px the header, main and footer stay 1440 px wide with even margins; the scanner, score and spiral use `.bleed` to run out through the gutter.
- **Reading widths:** prose 32 to 40em; charts, through-book rows and tables 900 to 1100px.
- **Spacing scale:** `--space-1` 0.5rem, `--space-2` 0.75rem, `--space-3` 1rem, `--space-4` 1.5rem, `--space-5` 2rem, `--space-6` 2.5rem, `--space-7` 3.5rem, `--space-8` 5rem, `--space-9` 6rem. Paddings inside stickers and labels stay in em. `--page-top: clamp(2rem, 6vw, 4rem)` sets where every h1 starts.
- **Grids:** the shelf is `repeat(auto-fill, minmax(min(100%, 190px), 1fr))` with 3.5rem row gaps; tiles go three across at most; chart rows `minmax(min(100%, 420px), 1fr)`; the book head is title, byline, stats and fingerprint on the left with the poster on the right.
- **Breakpoints:** 720px (phone layout: two-column shelf, the poster goes full width with title and byline pasted on its bottom edge, the Pages spread becomes one page, the map scrolls sideways in its own frame at 640px minimum); 899/900px (phones show four "Pick a book" covers and page the shelf 24 at a time; author explorer stacks); 1000px (compare stacks); 639px (animated figures show the phone still and hide Play); 40rem (scanner readout holds two lines).
- **Touch:** under `(pointer: coarse)` every link and control listed in the CSS gets a 44px minimum.
- Long pages use `content-visibility: auto` with measured `--section-height` per numbers section; update those when e2e flags a held height.

## 5. Shapes and depth

- **Corners:** square everywhere (`border-radius: 0` on inputs and buttons). The only radii are 2px tops on fingerprint bars (`.fp-bar`, `.fp-more`, `.fp-less`) and the 3px score scroll thumb.
- **Borders:** 3px pink underline on inputs; 3px pink box on the paste textarea; 2px pink on pager buttons; 1px `--surface-line` hairlines around the scanner.
- **Shadows:** none. Depth comes from tilt instead: covers carry a `--tilt` rotation, labels rotate ±1 to 2deg, the book poster 2deg, the dropzone and paper panel -0.8deg, records alternate -1.2 and 1.4deg.
- **Texture:** masking tape is a chalk strip with a torn `clip-path` across each cover's top; modern-book type covers add a 45deg hatching on pink; hand-drawn rings and underlines use the SVG `#crayon` filter (`site/build.mjs`).

## 6. Components

### Links and nav

| Variant | Rest | Hover | Pressed | Keyboard focus | Disabled |
| --- | --- | --- | --- | --- | --- |
| Body link | pink, underlined, offset 0.15em | paper | not styled | 3px pink outline, 3px offset | n/a |
| Header nav | paper Anton caps, no underline | pink, 4px underline | not styled | pink outline | n/a |
| Current page | pink, 4px underline (`aria-current`) | same | not styled | pink outline | n/a |
| Footer link | ink Anton caps on pink | 5px underline | not styled | ink outline | n/a |
| Share link / `.link-button` | paper, underlined | pink | not styled | pink outline | n/a |
| Skip link | off-screen | n/a | n/a | pink box, ink text, top left | n/a |

### Buttons

| Variant | Rest | Hover | Pressed | Keyboard focus | Disabled |
| --- | --- | --- | --- | --- | --- |
| `.button` | pink fill, ink Anton caps 1.25rem, square | chalk fill | `scale: 0.97` over 60ms | pink outline | not styled |
| View tabs `.views button` | paper Anton caps, no box | pink, 5px underline | `scale: 0.97` | pink outline | n/a |
| View tab, selected (`aria-pressed`) | pink, 5px underline | same | same | pink outline | n/a |
| Shelf pager `.shelf-page` | paper text, 2px pink border | chalk fill and border, ink text | `scale: 0.97` | pink outline | muted text, `--surface-line` border |
| Shelf pager, current | pink fill, ink text | chalk | `scale: 0.97` | pink outline | n/a |
| Author pick | paper text, no box | name turns pink | `scale: 0.97` | pink outline | n/a |
| Author pick, selected | pink fill, ink text | same | `scale: 0.97` | pink outline | n/a |
| Copy button | label crossfades to "Copied" with 2px blur and a 1.06 pulse | as its base button | as base | pink outline | n/a |
| Paper panel button | ink fill, pink Anton caps, min 44px | not styled | not styled | pink outline on a pink panel (see Known gaps) | n/a |

### Cards

| Variant | Rest | Hover | Pressed | Keyboard focus | Disabled |
| --- | --- | --- | --- | --- | --- |
| Shelf cover | 2:3 pink poster, dithered art, tape, ink marks strip, ink title label, chalk author sticker, tilted | `scale(1.03)` over 220ms | not styled | same scale via `:focus-within`, plus pink outline | n/a |
| Modern type cover | pink with hatching, title and author labels only | as shelf cover | not styled | as shelf cover | n/a |
| Book poster | 2deg tilt, chalk "source" sticker | `scale(1.02)` | not styled | same scale | n/a |
| Tile | image, pink number, Anton name, text | name and underlined words turn pink | not styled | 3px pink outline, 6px offset | n/a |
| Record | tilted cover, bold title, pink Anton number | title pink | not styled | title pink | n/a |

### Inputs

| Variant | Rest | Hover | Pressed | Keyboard focus | Disabled |
| --- | --- | --- | --- | --- | --- |
| Search and select | ink fill, paper Fraunces 1.05rem, 3px pink bottom border, square | not styled | n/a | pink outline | not styled |
| Paste textarea | ink fill, 3px pink border | not styled | n/a | pink outline | not styled |
| Dropzone | big tilted pink block, Anton caps | not styled | n/a | 3px paper outline, 6px offset | n/a |
| Dropzone, dragging | chalk fill, straightened | n/a | n/a | n/a | n/a |
| Range (pager) | `accent-color: pink` | browser default | browser default | pink outline | n/a |

### Distinctive pieces

- **Ransom headline** (`.ransom .cut`): words as cut-outs on pink, chalk, paper or ink, alternating Anton caps and Fraunces 700, each rotated -2.5 to 2deg by `nth-child`.
- **Fingerprint** (`.fingerprint`): ten fixed slots, pink bars 30px tall (72px large), mark under each in Fraunces 700. The genre diff variant grows pink up and paper down from a muted midline.
- **Scanner** (`site/src/scanner.ts`): reads an opening word by word, read words fade to `#1f1f1f`, marks light pink with pink tag boxes and a mono readout, then gathers the marks into one line.
- **Charts and map** (`site/src/numbers.ts`): pink dots with 1.5px ink stroke on `--surface-line` grids, paper median lines 3px, modern decade line 4px pink over a 9px ink outline, map dots pink at 55% opacity, labels paper with a 6px ink halo.
- **Next grid**: one pink in six steps from ink to `--pink`.

## 7. Motion

- Tokens: `--ease-enter: cubic-bezier(0.22, 1, 0.36, 1)`, `--ease-exit: cubic-bezier(0.3, 0, 0.6, 0.6)`, `--duration-enter: 220ms`, `--duration-exit: 175ms`.
- What animates: cover and poster hover scale (220ms); press squash `scale 0.97` (60ms ease-out); the copy-button crossfade and 250ms pulse; chart dot fill (150ms); a genre median line wiping in from the left (`clip-path`, 300ms, `@starting-style`); the hero ring drawn once in 22 stop-motion steps over 1.8s after 0.6s; the scanner (45ms per step, 1100ms gather with `cubic-bezier(0.65, 0, 0.35, 1)`, 4200ms hold, page lift 500ms, read-word fade 600ms; `site/src/scanner.ts`); animated paper figures only after Play is pressed (`site/src/figures.ts`).
- Never animates: nothing plays on scroll; figures rest on their finished still; no parallax, no page transitions.
- Reduced motion: every transition above goes to 0s, the ring is drawn complete, the scanner jumps to its finished state, and on touch screens the copy button keeps only a 150ms opacity fade.

## 8. Do's and don'ts

From `DECISIONS.md`:

- **Do** keep fonts on `font-display: optional` with the sized fallbacks; never let them swap late (2026-11-23, option B).
- **Do** draw spiral specks under 5 device pixels as ink-matched dots, pink for sentence ends; don't hide the spiral on phones or use plain 2px dots (2026-11-23, option C).
- **Do** keep "Pick a book" (six covers, four on phones) right under the headline, scanner after it (2026-11-27, option A).
- **Do** show Records as the holder's dithered cover with title, author and the number in large pink type; modern books get the type-only cover (2026-12-03, option A).
- **Do** fold Authors' method under "How this was tested" (2026-12-03, option C).
- **Do** draw genre fingerprints as the difference from the shelf average, pink up and white down, points printed under each mark (2026-12-04, option B).
- **Do** put the six most-read posters on the 404 page (four on phones) with the "Did you mean" line (2026-12-04, option A).
- **Don't** add a Popularity section to the numbers page (2026-12-03).
- **Don't** put modern books on the map or in the twins (2026-11-22).
- **Don't** ship book texts in git or on the site; only marks and measures (2026-11-21).
- **Don't** replace "Compare any two" with menus of every book; it is two text fields sharing one suggestion list (2026-11-23).

From the code:

- One accent only. No second highlight color, no gradients except the modern-cover hatching.
- No shadows and no rounded corners; depth is tilt and tape.
- Mono only where the machine is talking (marked `design-ok` in the CSS).
- Every touch target at least 44px under `(pointer: coarse)`.
- Keep `forced-colors` fallbacks for data bars and selected states.

## 9. Example prompts

1. "Add a section to the numbers page: an Anton caps `.view-heading` (`clamp(1.6rem, 4vw, 2.2rem)`), a `.numbers-finding` sentence first, then the chart in a `.chart` figure with pink `#ff4fd8` dots on `--surface-line` grid lines, and its method in a closed `.how-counted` details. Give the section a measured `--section-height` for desktop and under 720px."
2. "Add a new sticker label on the book page: Fraunces 600 at 1rem on chalk `#ece6da` with ink text, `padding: 0 0.4em`, rotated -1.5deg like `.poster-source`. No border, no shadow, no radius."
3. "Add a button to the book page using `.button`: pink fill, ink Anton caps 1.25rem, square, chalk on hover, the 0.97 press squash, 44px tall under `(pointer: coarse)`, and a 0s transition under reduced motion."

## 10. Known gaps

- `.button`, the shelf search and selects, and the paste textarea have no disabled style.
- Inputs and textarea have no hover style; their focus is the global pink outline, which sits right under the 3px pink bottom border.
- **Focus on the numbers page paper panel is invisible**: `.paper-panel` is pink, and its links (`.paper-panel-button` and the blog link) get the global 3px pink outline with a 3px offset, inside the pink panel. Only the About page's `.paper-panel-tile` overrides it to paper.
- The paper panel's links have no hover change (`.paper-panel a` overrides the global `a:hover`, and `.paper-panel-button` has none).
- `.chart-line-thin` `#555555` on black is about 2.8:1, under the 3:1 non-text contrast guideline.
- Pressed (`:active`) states exist only on buttons, the pager and author picks; links and cards have none.
- Canvas views (score, spiral) and the share cards (`site/scripts/make-images.mjs`) are not described here beyond their colors.
- The paper's PDF figures (`site/figures/`, `paper/`) have their own styling, not covered.
