# Decisions

Joe's verdicts on Punc's design and data, newest first. Read before changing what they cover.

## 2026-12-14: a book page, once published, stays (option A)

- **A book that drops out of Gutenberg's top downloads keeps its page.** It leaves the shelf, the numbers and the paper's data, but its page stays up with an "Off the shelf" tape label and one muted line under the fingerprint: when it dropped out, that it isn't in the numbers, that its marks stay. Joe chose A over B (a pink sticker on the cover, which hid the art). Why: every monthly refresh deleted the pages of books that dropped off, so links in Google and anyone's saved links 404'd (211 pages by December). Joe: "that's not a good experience". `site/published.txt` lists every book address ever published, and the build fails if one stops producing a page or a redirect. Mockups in `.mockups/retired-books/`.

## 2026-12-11: homepage gets the longer intro, mockup A, Joe

- **The front page intro says why the punctuation is worth looking at**: a comma means take a breath, a period means stop, so without the words you see the book's rhythm. Chosen over A plus four book links in the intro (B), which pushed the first books off a phone's first screen. Why: Google crawled the front page but still hadn't indexed it two weeks after an indexing request; the longer intro gives the page more text of its own. On a phone the tops of the first two books still show on the first screen. Mockups in `.mockups/homepage-intro/`.
- **Keep it on short laptop screens too.** The longer intro pushes the first cover below the first screen at 1280x720 (none shows) and 1366x768 (13% shows), against the 2026-11-27 "books under the headline" call. Joe kept mockup A as is. Revisit only if Plausible shows fewer front-page book opens.

## 2026-12-04: the 404 lists the most read books (option A)

- **The 404 page shows "The most read": the front page's six dithered posters (four on a phone), in the shelf's "Most read" order, with a link to all the books.** The "Did you mean" line stays. Joe chose A over B (two numbered top-eight lists with fingerprints, which read like the numbers page) and C (a ransom-note headline with the books as their opening punctuation). Mockups in `.mockups/404-popular/`.

## 2026-12-04: genre fingerprints against the shelf average (option B)

- **The Genres grid draws each genre's fingerprint as its difference from the whole shelf's**, in percentage points. Pink rises above the line where a genre uses more of a mark, white drops below where it uses less, and the points are printed under each mark. Joe chose B. Before, all twelve looked alike because commas and periods dominate every genre. Joe passed on option A (straight-scale fingerprints with values everywhere): it shrinks the small marks that tell books apart to slivers.

## 2026-12-04: Records are prose fiction only; the author test ignores quote and dash style

- **The author test counts " and ' as one mark and -- as one dash.** Which quote mark a book uses, and whether it prints a dash as -- or as one mark, is up to the edition. In 860 of 2,456 books, -- doubles the dash share. Joe said to fix it. The hit rate barely moves (285 of 915 books, against 282 counted as printed), but Dickens goes from 0 of 24 books named to 7. Fingerprints, twins and the map still show the marks as printed.

- **Records count only prose fiction.** That means books in a fiction genre (novels, short stories, romance, adventure, science fiction, horror, mystery), excluding plays, poetry and histories. Joe said to fix it once a dictionary held two of the ten covers and a chess book a third. A dictionary of synonyms, a division roster, chess notation, a geography schoolbook and a burlesque play all topped lists, and none of them is running prose.

## 2026-12-03: Authors folded, Records with covers, chart fixes from the dataviz review

- **Authors: option C.** Joe said the old notes section felt "super unbalanced" and chose "the folded one". The finding stands alone. The method, the note on editions and the Darmon comparison sit under "How this was tested", like Over time's "How this was counted". The note on what the squares mean moved to the author list's key.
- **Records: option A.** Joe asked for something "more visual", with "the book cover and then ... underneath we can have like the name and the record". Each record shows the holder's dithered cover with its title, author and number in large pink type. Second and third place are plain lines below. Modern books get the type-only cover their own pages use.
- **The round 1 chart fixes ship as mocked:**
  - The white over-time line fades where 25 years hold fewer than 20 books.
  - Both median lines are labelled.
  - The map dots are smaller and see-through, with an axis ending at 9.
  - The table's book column is pinned and its numbers are right-aligned.
  - The scanner type is 12px.
  - Share cards gain a line saying what the bars are, plus the site's address.

## 2026-12-03: no Popularity section on the numbers page

- **The numbers page drops Popularity** (download rank against the measures). Joe: "we basically compare it and we're like, oh, there's nothing here. It feels like a waste of space." The closest link was a rank correlation of −0.17, for question marks.

## 2026-12-03: the site deploys only after CI passes

- **A push to main goes live only when every CI check passes** (tests, browser tests, screenshots, Lighthouse, dependency audit, workflow lint). The Pages build runs alongside the checks, so a deploy takes about as long as CI, about 3.5 minutes. Before, Pages shipped every push even when tests failed.

## 2026-11-27: a "Pick a book" row on the front page (option A)

- **Six of the most-read books sit right under the headline**, with a link to all of them on the shelf below; the scanner follows. Phones show four (two rows) so the scanner is still a scroll away. Chosen over buttons in the headline (B) and a button at the end of the scanner (C). Why: the shelf started below the fold on desktop and phone, and 10% of front-page visits opened a book (39 to 4, Oct 28 to Nov 26).

## 2026-11-23: the spiral draws specks as ink-matched dots (option C)

- **Where a mark would be under 5 device pixels, the spiral draws it as a dot carrying the ink its glyph would have** (measured per mark; pink for sentence ends), in every browser. Zoomed in past that, marks are text as before. Chosen over hiding the spiral on phones (Mac Safari froze too) and over plain 2-pixel dots (option B), which turned the spiral into a glowing disk. Whole-book views of long books (Moby-Dick and up) are dots.

## 2026-11-23: performance fixes (fonts never swap late; compare by typing)

- **Fraunces and Anton use `font-display: optional`** (option B), with fallbacks sized to them. If the fonts aren't there within about a tenth of a second, that page view stays in the resized Georgia and Impact and never swaps; later pages and visits get the cached fonts. Chosen over a late swap with resized fallbacks (option A), which still jumped 0.1 to 0.5 depending on screen width.
- **Compare any two is two text fields sharing one list of suggestions**, in place of two menus of every book.

## 2026-11-22: modern books on the main shelf and the numbers page (option A)

- **One shelf.** Modern books sit on the main shelf with the Gutenberg books; "Most read" takes turns between the two lists, each in its own order (Gutenberg downloads, Wikipedia languages). A "From" menu narrows to Project Gutenberg or 1930 on. Chosen over a separate "Since 1930" row below the Gutenberg shelf (option B).
- **The numbers page shows the modern books' data**: a faint dot per modern book on the over-time charts behind the pink decade line, and modern books in compare any two, the full table, authors and records. The map, the twins, and the written findings and the paper's numbers stay Gutenberg only.

## 2026-11-22: every matched modern novel, not just the best known

- **The modern shelf takes every Wikidata novel from 1930–2010 that matched a HathiTrust volume well** (6,388), not only the best known (2,927). More books steady the decade line; the shelf is no longer only famous books. Same rules: no late editions, nothing under 20,000 words, one page per scanned volume.

## 2026-11-22: fingerprints for modern books

- **Modern books get fingerprints and all ten marks.** Counted character by character the way Punc counts a text (brackets decoded from -LRB-/-RRB-, `` and '' as quotes), a novel's HathiTrust fingerprint is typically 18% of the gap between two shelf books from its Punc fingerprint, and finds its own book first of 2,456 for 10 of 17 test novels. Dashes run about a fifth high (cause not confirmed). Twins and the map stay off: the error is often bigger than the gap to a book's twin, and the map spot moves more than 10% for 7 of 17.

## 2026-11-22: the modern shelf (HathiTrust)

- **Modern books get their own book page, cut to what the counts support** (option A of the round 1 mockup, over a numbers-page table only). The page has words per sentence, the marks the counts support (all ten since the fingerprint verdict above), a page-by-page chart, a table against both shelves' medians, a typographic cover (real covers are copyrighted) and a note that Punc never had the text. No score, spiral, Pages view or twins.
- **Modern books stay off the map.** A book's spot needs colons and dashes, which OCR garbles; for 7 of 17 test novels the spot moved more than 10%.
- **Only books with a good match:** skip HathiTrust matches whose only edition came 15+ years after first publication, and books under 20,000 words.
- **The numbers page gets two decade charts** (semicolons per 1,000 words and words per sentence, Gutenberg to the 1920s, HathiTrust from the 1930s).

## 2026-11-21: marks, not texts

- Book texts never go in git or on the site. Each book is analyzed once at import into `site/marks/`; the site ships only marks and measures. `site/books` was purged from history on 2026-11-22.
