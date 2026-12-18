import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { gzipSync } from 'node:zlib';

const catalog = JSON.parse(readFileSync('site/catalog.json', 'utf8')) as Array<{ slug: string; title: string; author: string; genres: string[]; rank: number | null; published: string | null; publishedSort: number | null }>;
const modern = JSON.parse(readFileSync('site/modern.json', 'utf8')) as Array<{ slug: string; title: string; author: string; year: number }>;
// Gutenberg and modern books share one shelf.
const shelfSize = catalog.length + modern.length;
// How many shelf books a one-word search finds in a title or author; a search finds modern books too.
const shelfMatches = (word: string) => [...catalog, ...modern].filter(b => `${b.title} ${b.author}`.toLowerCase().includes(word)).length;

// Fail any test that throws in the page or trips the Content-Security-Policy.
test.beforeEach(({ page }) => {
  page.on('pageerror', error => {
    throw error;
  });
  page.on('console', message => {
    if (/Content Security Policy/i.test(message.text())) throw new Error(message.text());
  });
});

async function openBook(page: Page, slug: string) {
  await page.goto(`books/${slug}/`);
  await expect(page.locator('#book')).toBeVisible();
  // #book is in the built HTML, so it shows before the text loads; the view buttons
  // only work once reader.js has analyzed the book and marked it ready.
  await expect(page.locator('#book[data-ready]')).toBeAttached();
}

test('the front page opens on the shelf, most read first, a page at a time', async ({ page }) => {
  await page.goto('./');
  // Only the page in view is drawn.
  await expect(page.locator('#shelf .cover')).toHaveCount(72);
  await expect(page.locator('#shelf-count')).toHaveText(`Showing 1–72 of ${shelfSize.toLocaleString("en-US")} books`);
  // Covers get dithered into pink-and-black posters.
  await expect(page.locator('#shelf .poster-art').first()).toBeVisible();
  await page.locator('#shelf').getByRole('link', { name: /Pride and Prejudice/ }).click();
  await expect(page).toHaveURL(/books\/pride-and-prejudice\/$/);
  await expect(page.locator('#book-title')).toHaveText('Pride and Prejudice');
});

test('the front page shows books on its first screen, and one opens', async ({ page }) => {
  // The longer intro (2026-12-11, mockup A) was judged at 1440 by 900; on a 720-tall screen it pushes the covers just below.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');
  // Before the Pick a book row the shelf started below the fold, and 10% of front-page visits opened a book (2026-11).
  const first = page.locator('.pick-shelf .cover a').first();
  await expect(first).toBeInViewport({ ratio: 0.3 });
  await expect(page.locator('.pick-all')).toHaveText(`All ${shelfSize.toLocaleString('en-US')} books\u00a0\u2193`);
  await first.click();
  await expect(page).toHaveURL(/books\/pride-and-prejudice\/$/);
});

test('the front page scanner reads a first page and leaves its marks lit', async ({ page }) => {
  await page.goto('./');
  await page.locator('#scanner-stage').scrollIntoViewIfNeeded();
  await expect(page.locator('#scanner-book a')).toHaveAttribute('href', 'books/pride-and-prejudice/');
  await expect(page.locator('#scanner-stage .scan-word.read').first()).toBeAttached();
  await expect(page.locator('#scanner-stage .scan-mark.lit').first()).toHaveText(',');
  await expect(page.locator('.scanner-tags text').first()).toHaveText('comma #1');
  // At the end, every mark on the page gathers into one line.
  await expect(page.locator('.scanner-finale span')).toHaveCount(await page.locator('#scanner-stage .scan-mark').count(), { timeout: 30_000 });
});

test('the shelf searches by title or author, filters by genre, and sorts', async ({ page }) => {
  await page.goto('./');
  const visible = page.locator('#shelf .cover:not([hidden])');
  await page.getByLabel('Search').fill('austen');
  await expect(visible).toHaveCount(Math.min(shelfMatches('austen'), 24));
  await expect(page).toHaveURL(/\?q=austen/);

  await page.getByLabel('Search').fill('');
  await page.getByLabel('Genre').selectOption('Poetry');
  await expect(visible).toHaveCount(Math.min(catalog.filter(b => b.genres.includes('Poetry')).length, 72));

  await page.getByLabel('Genre').selectOption('');
  await page.getByLabel('Sort').selectOption('short-sentences');
  const { slug, wps } = (await (await page.request.get('shelf-index.json')).json()) as { slug: string[]; wps: number[] };
  const shortest = slug.map((s, i) => ({ s, wps: wps[i]! })).sort((a, b) => a.wps - b.wps).slice(0, 72).map(b => b.s);
  await expect.poll(() => visible.evaluateAll(els => els.map(el => (el as HTMLElement).dataset['slug']))).toEqual(shortest);

  await page.getByLabel('Sort').selectOption('oldest');
  const oldest = catalog.filter(b => b.publishedSort !== null).sort((a, b) => a.publishedSort! - b.publishedSort!)[0]!;
  await expect(visible.first()).toContainText(oldest.title);
  await expect(visible.first().locator('.cover-author')).toHaveText(`${oldest.author}, ${oldest.published}`);

  await page.getByLabel('Search').fill('zzzz not a book');
  await expect(page.locator('#shelf-empty')).toBeVisible();
});

test('the shelf turns pages, keeps the page in the URL, and a new search starts at page one', async ({ page }) => {
  await page.goto('./');
  const { slug: shelf } = (await (await page.request.get('shelf-index.json')).json()) as { slug: string[] };
  const visible = page.locator('#shelf .cover:not([hidden])');
  const pages = page.getByRole('navigation', { name: 'Shelf pages' });
  await pages.getByRole('button', { name: '2', exact: true }).click();
  await expect(page).toHaveURL(/\?page=2/);
  await expect(page.locator('#shelf-count')).toHaveText(`Showing 73–144 of ${shelfSize.toLocaleString("en-US")} books`);
  await expect(visible.first()).toHaveAttribute('data-slug', shelf[72]!);
  await expect(pages.getByRole('button', { name: '2', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#shelf-heading')).toBeFocused();
  await pages.getByRole('button', { name: 'Next' }).click();
  await expect(page).toHaveURL(/\?page=3/);
  await page.reload();
  await expect(page.locator('#shelf-count')).toHaveText(`Showing 145–216 of ${shelfSize.toLocaleString("en-US")} books`);
  // A computer screen offers every page, from Previous to Next.
  const pageCount = Math.ceil(shelfSize / 72);
  await expect(pages.getByRole('button')).toHaveCount(pageCount + 2);
  await expect(pages.getByRole('button', { name: String(pageCount), exact: true })).toBeVisible();
  await page.getByLabel('Search').fill('dracula');
  await expect(page).not.toHaveURL(/page=/);
  await expect(visible).toHaveCount(shelfMatches('dracula'));
  await expect(pages).toBeHidden();
});

test('shelf choices survive a reload from the URL', async ({ page }) => {
  await page.goto('./?q=dracula');
  await expect(page.getByLabel('Search')).toHaveValue('dracula');
  await expect(page.locator('#shelf .cover:not([hidden])')).toHaveCount(shelfMatches('dracula'));
});

test('old read.html?b= links go to the book page', async ({ page }) => {
  await page.goto('read.html?b=alice');
  await expect(page).toHaveURL(/books\/alice\/$/);
  await expect(page.locator('#book-title')).toHaveText("Alice's Adventures in Wonderland");
});

test('a shelf book opens on the score with its stats', async ({ page }) => {
  await openBook(page, 'alice');
  await expect(page.locator('#book-title')).toHaveText("Alice's Adventures in Wonderland");
  await expect(page.locator('#stat-marks')).toHaveText('8,076');
  await expect(page.locator('[data-view]')).toHaveText(['Score', 'Spiral', 'Pages', 'Counts']);
  await expect(page.locator('#view-score')).toBeVisible();
  // The score canvas has been drawn at its real size.
  await expect.poll(() => page.locator('#score-canvas').evaluate(c => (c as HTMLCanvasElement).height)).toBeGreaterThan(300);
  // A book page isn't any of the nav's pages, so none is marked current.
  await expect(page.locator('.site-header [aria-current]')).toHaveCount(0);
  // The counts are in the HTML, and book pages have no upload box.
  await expect(page.locator('#counts li').first()).toContainText('comma');
  await expect(page.locator('#upload')).toHaveCount(0);
});

test('the score still draws when the web fonts are blocked', async ({ page }) => {
  // Content blockers and crawlers drop font downloads, and document.fonts.load then
  // rejects with "A network error occurred." (56 Plausible JS Errors, 2026-11).
  await page.route('**/*.woff2', route => route.abort());
  await openBook(page, 'alice');
  await expect.poll(() => page.locator('#score-canvas').evaluate(c => (c as HTMLCanvasElement).height)).toBeGreaterThan(300);
});

test('an unknown old link says so and offers the upload', async ({ page }) => {
  await page.goto('read.html?b=not-a-book');
  await expect(page.locator('#status')).toContainText('no "not-a-book" on the shelf');
  await expect(page.locator('#upload')).toBeVisible();
});

test('a book page has its own share metadata and share links', async ({ page }) => {
  await page.goto('books/moby-dick/');
  const meta = (key: string) => page.locator(`meta[property="${key}"], meta[name="${key}"]`).getAttribute('content');
  expect(await meta('og:title')).toBe('Moby-Dick, without words');
  expect(await meta('og:url')).toBe('https://punc.joekarlsson.com/books/moby-dick/');
  expect(await meta('og:image')).toBe('https://punc.joekarlsson.com/share/moby-dick.png');
  expect(await meta('twitter:card')).toBe('summary_large_image');
  expect(await meta('og:description')).toMatch(/^Herman Melville's Moby-Dick \(1851\) with every word removed\. [\d,]+ punctuation marks are left/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://punc.joekarlsson.com/books/moby-dick/');
  await expect(page.locator('.book-poster .poster-art')).toHaveCount(1);
  await expect(page.locator('#book-byline')).toHaveText('Herman Melville, 1851');
  const poster = page.getByRole('link', { name: 'On Gutenberg: Moby-Dick (opens in a new tab)' });
  await expect(poster).toHaveAttribute('href', 'https://www.gutenberg.org/ebooks/2701');
  await expect(poster).toHaveAttribute('target', '_blank');

  const hn = page.locator('.share').getByRole('link', { name: 'Hacker News' });
  await expect(hn).toHaveAttribute('href', /news\.ycombinator\.com\/submitlink\?u=https%3A%2F%2Fpunc\.joekarlsson\.com%2Fbooks%2Fmoby-dick%2F/);
  for (const network of ['Reddit', 'Bluesky', 'Threads', 'LinkedIn', 'X']) {
    await expect(page.locator('.share').getByRole('link', { name: network, exact: true })).toBeVisible();
  }
});

test('copy the link puts the page URL on the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('about.html');
  await page.getByRole('button', { name: 'copy the link' }).click();
  await expect(page.locator('.share [role=status]')).toHaveText('Copied');
  await expect(page.locator('.share [data-copied] .copy-done')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('https://punc.joekarlsson.com/about.html');
});

test('the favicons, manifest and share image are served', async ({ request }) => {
  for (const path of ['favicon.svg', 'favicon-32.png', 'apple-touch-icon.png', 'icon-512.png', 'site.webmanifest', 'og.png']) {
    expect((await request.get(path)).status(), path).toBe(200);
  }
});

test('an uploaded file is read in the browser', async ({ page }) => {
  await page.goto('read.html');
  await page.locator('#file-input').setInputFiles({
    name: 'my-short_story.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('"Wait," she said. "Is it you?" It was! (Mostly.)'),
  });
  await expect(page.locator('#book-title')).toHaveText('my short story');
  await expect(page.locator('#stat-marks')).toHaveText('11');
  // The focused file input is gone: focus moves to the book, and the status says it's
  // ready to screen readers only, since the stats show the same count.
  await expect(page.locator('#book-title')).toBeFocused();
  await expect(page.locator('#status')).toHaveText('my short story: 11 marks left.');
  await expect(page.locator('#status')).toHaveClass(/visually-hidden/);
});

test('pasted text is read in the browser', async ({ page }) => {
  await page.goto('read.html');
  await page.getByRole('button', { name: 'Take the words out' }).click();
  await expect(page.locator('#status')).toHaveText('Paste some text first.');
  await expect(page.locator('#status')).not.toHaveClass(/visually-hidden/);
  await page.getByLabel('Or paste some text').fill('"Wait," she said. "Is it you?" It was! (Mostly.)');
  await page.getByRole('button', { name: 'Take the words out' }).click();
  await expect(page.locator('#book-title')).toHaveText('Your text');
  await expect(page.locator('#stat-marks')).toHaveText('11');
});

test('a search typo offers the title it meant', async ({ page }) => {
  await page.goto('./');
  await page.getByLabel('Search').fill('frankenstien');
  await expect(page.locator('#shelf-empty')).toBeVisible();
  await page.locator('#shelf-suggest').getByRole('button', { name: 'frankenstein' }).click();
  await expect(page.getByLabel('Search')).toHaveValue('frankenstein');
  await expect(page.locator('#shelf .cover:not([hidden])')).toHaveCount(shelfMatches('frankenstein'));
});

test('security.txt has at least two months before it expires', async ({ request }) => {
  const text = await (await request.get('.well-known/security.txt')).text();
  const expires = Date.parse(/^Expires: (.+)$/m.exec(text)![1]!);
  expect(expires - Date.now(), 'renew Expires in site/static/.well-known/security.txt').toBeGreaterThan(60 * 24 * 3600 * 1000);
});

test('a copy that the browser refuses says so', async ({ page }) => {
  await page.goto('about.html');
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('Write permission denied.'));
  });
  await page.getByRole('button', { name: 'copy the link' }).click();
  await expect(page.locator('.share [role=status]')).toHaveText("Couldn't copy: Write permission denied.");
  await expect(page.locator('.share [role=status]')).toBeVisible();
});

test('the figures rest on their finished still and play when asked', async ({ page }) => {
  await page.goto('numbers.html');
  // The method figures sit in the closed "How this was counted"
  await page.locator('#time .how-counted summary').click();
  const figure = page.locator('.anim-figure').first();
  await figure.scrollIntoViewIfNeeded();
  await expect(figure.locator('.figure-wide .anim-still')).toBeVisible();
  await expect(figure.locator('.figure-wide .anim-live')).toBeHidden();
  await figure.getByRole('button', { name: 'Play' }).click();
  await expect(figure.locator('.figure-wide .anim-live')).toBeVisible();
  await figure.getByRole('button', { name: 'Stop' }).click();
  await expect(figure.locator('.figure-wide .anim-still')).toBeVisible();
});

test('the 404 page offers the closest real page', async ({ page }) => {
  // The test server has no 404 handling; serve 404.html the way GitHub Pages does.
  const notFound = readFileSync('site-dist/404.html', 'utf8');
  await page.route('**/books/moby-dik/', route => route.fulfill({ status: 404, contentType: 'text/html', body: notFound }));
  await page.goto('books/moby-dik/');
  // The most read books, dithered like the front page's (option A, DECISIONS.md 2026-12-04)
  const mostRead = page.locator('.pick-404 .pick-shelf .cover');
  await expect(mostRead).toHaveCount(6);
  await expect(mostRead.first().locator('a')).toHaveAttribute('href', 'books/pride-and-prejudice/');
  await expect(mostRead.first().locator('.poster-art')).toBeVisible();
  await expect(page.locator('.pick-404 .pick-all')).toHaveText(`All ${shelfSize.toLocaleString('en-US')} books`);
  await expect(page.locator('#closest-page')).toHaveText('Did you mean Moby-Dick?');
  await page.locator('#closest-page a').click();
  await expect(page).toHaveURL(/books\/moby-dick\/$/);
});

test('a book that left the shelf keeps its page, marked off the shelf and left out of the shelf', async ({ page }) => {
  await page.goto('books/irene-iddesleigh/');
  await expect(page.locator('h1')).toHaveText('Irene Iddesleigh');
  await expect(page.locator('.retired-note')).toContainText("dropped out of Gutenberg's most-read books in November 2026");
  await expect(page.locator('.fp-twin')).toHaveCount(0);
  await expect(page.locator('#stat-marks')).toHaveText('4,884');
  await page.goto('./');
  await expect(page.locator('a[href="books/frankenstein/"]').first()).toBeAttached();
  await expect(page.locator('a[href="books/irene-iddesleigh/"]')).toHaveCount(0);
});

test('at 2560 pixels wide every page stays in one centered column', async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1440 });
  for (const path of ['./', 'about.html', 'numbers.html', 'read.html', 'books/frankenstein/', '404.html']) {
    await page.goto(path);
    const outside = await page.evaluate(() => {
      const column = document.querySelector('main')!;
      const style = getComputedStyle(column);
      const left = column.getBoundingClientRect().left + parseFloat(style.paddingLeft);
      const right = column.getBoundingClientRect().right - parseFloat(style.paddingRight);
      // The score (.bleed) and the scribble round "without" (.ring) break out on purpose,
      // and the taped-up posters lean a few pixels past the edge.
      const lean = 12;
      return [...column.querySelectorAll('*')]
        .filter(el => !el.closest('.bleed, .ring') && el.checkVisibility())
        .map(el => ({ el, box: el.getBoundingClientRect() }))
        .filter(({ box }) => box.width > 0 && (box.left < left - lean || box.right > right + lean))
        .map(({ el }) => `${el.tagName}.${el.className}`);
    });
    expect(outside, path).toEqual([]);
  }
});

test('the spiral zooms, pans, resets and downloads', async ({ page }) => {
  await openBook(page, 'alice');
  await page.getByRole('button', { name: 'Spiral', exact: true }).click();
  const canvas = page.locator('#spiral-canvas');
  const readout = page.locator('#spiral-readout');
  await expect(canvas).toBeVisible();
  await expect(readout).toHaveText('');

  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.3);
  // A plain wheel scrolls the page; Ctrl and the wheel (or a trackpad pinch) zooms.
  await page.keyboard.down('Control');
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -200);
  await page.keyboard.up('Control');
  await expect(readout).toContainText('x');
  const zoomed = await readout.textContent();

  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.7, { steps: 5 });
  await page.mouse.up();

  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect(readout).not.toHaveText(zoomed!);

  await page.getByRole('button', { name: 'Whole book' }).click();
  await expect(readout).toHaveText('');

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download PNG' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('alice-spiral.png');
});

test('pages turn with the buttons and the arrow keys', async ({ page }) => {
  await openBook(page, 'alice');
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  const folio = page.locator('#folio-left');
  await expect(folio).toHaveText(/^1 of \d+$/);
  await page.getByRole('button', { name: 'Turn' }).click();
  await expect(folio).toHaveText(/^3 of /);
  await page.keyboard.press('ArrowLeft');
  await expect(folio).toHaveText(/^1 of /);
  // Erased pages keep the marks and none of the letters.
  await expect(page.locator('#page-left')).not.toHaveText(/[A-Za-z]/);
});

test('copy the marks puts only the punctuation on the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openBook(page, 'alice');
  await page.getByRole('button', { name: 'Copy the marks' }).click();
  await expect(page.locator('#copy-marks + [role=status]')).toHaveText('Copied 8,076 marks');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect([...copied]).toHaveLength(8076);
  expect(copied).not.toMatch(/[A-Za-z0-9\s]/);
  expect(copied.slice(0, 40)).toMatch(/^[.,;:'"!?()\-\[\]*_]+$/);
});

test('a book page shows its fingerprint, how its marks change, and describes its canvases', async ({ page }) => {
  await openBook(page, 'alice');
  const fingerprint = page.locator('#book-fingerprint .fingerprint');
  await expect(fingerprint.locator('.fp-slot')).toHaveCount(10);
  await expect(fingerprint).toHaveAttribute('aria-label', /^Punctuation fingerprint: comma 30.1%, period 12.4%, double quote 27.6%/);
  await expect(page.locator('#score-canvas')).toHaveAttribute('aria-label', /8,076 marks, mostly comma 30%, double quote 28%, period 12%/);
  await expect(page.locator('#spiral-canvas')).toHaveAttribute('aria-label', /arrow keys to move\.$/);

  await page.getByRole('button', { name: 'Counts', exact: true }).click();
  const rows = page.locator('#through-book li');
  await expect(rows).toHaveCount(10);
  await expect(rows.first()).toContainText('comma');
  await expect(rows.first().locator('rect')).toHaveCount(10);
});

test('modern books take turns with Gutenberg books on the shelf, and From narrows to either', async ({ page }) => {
  await page.goto('./');
  const visible = page.locator('#shelf .cover:not([hidden])');
  // Most read: the most read Gutenberg book, then the best known modern one.
  await expect(visible.nth(1)).toContainText(modern[0]!.title);
  await expect(page.locator('#shelf .cover-modern')).toHaveCount(36);
  await page.getByLabel('From').selectOption('modern');
  await expect(page.locator('#shelf .cover-modern .fingerprint')).toHaveCount(72);
  await expect(page.locator('#shelf-count')).toContainText(`of ${modern.length.toLocaleString('en-US')} matching books`);
  await expect(page).toHaveURL(/from=modern/);
  await page.getByLabel('From').selectOption('gutenberg');
  await expect(page.locator('#shelf .cover-modern')).toHaveCount(0);
  await expect(page.locator('#shelf-count')).toContainText(`of ${catalog.length.toLocaleString('en-US')} matching books`);

  await page.getByLabel('From').selectOption('');
  await page.getByLabel('Search').fill('orwell');
  await expect(visible).toHaveCount(shelfMatches('orwell'));
  await expect(page.locator('#shelf .cover-modern', { hasText: 'Nineteen Eighty-Four' })).toBeVisible();
});

test('a modern book page shows its HathiTrust counts and fingerprint, credits HathiTrust, and has no views that need the text', async ({ page }) => {
  await page.goto('books/nineteen-eighty-four/');
  await expect(page.locator('h1')).toHaveText('Nineteen Eighty-Four');
  await expect(page.locator('#book-byline')).toHaveText('George Orwell, 1949');
  await expect(page.locator('#stat-wps')).toHaveText(/^\d+\.\d$/);
  await expect(page.locator('.book-fingerprint .fingerprint .fp-slot')).toHaveCount(10);
  await expect(page.locator('.compare-table tbody tr')).toHaveCount(6);
  await expect(page.locator('.tb-bars')).toHaveCount(10);
  await expect(page.locator('#counts li')).toHaveCount(10);
  await expect(page.locator('.modern-others a', { hasText: 'Animal Farm' })).toHaveAttribute('href', /books\/animal-farm\/$/);
  await expect(page.locator('.book-poster')).toHaveAttribute('href', /^https:\/\/hdl\.handle\.net\/2027\//);
  await expect(page.locator('.modern-credit')).toContainText('CC BY 4.0');
  await expect(page.locator('[data-view], #score, #spiral-canvas')).toHaveCount(0);
  await page.getByRole('link', { name: 'the modern shelf' }).click();
  await expect(page).toHaveURL(/\/\?from=modern$/);
  await expect(page.getByLabel('From')).toHaveValue('modern');
});

test('every book, A to Z, links each title to its page', async ({ page }) => {
  await page.goto('books/');
  await expect(page.locator('.az-list a')).toHaveCount(shelfSize);
  await page.locator('.az-list a', { hasText: 'Moby-Dick' }).first().click();
  await expect(page).toHaveURL(/\/books\/moby-dick\/$/);
});

test('every shelf card has a fingerprint', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#shelf .cover .fingerprint')).toHaveCount(72);
});

test('keyboard focus shows on the pink paper panel', async ({ page }) => {
  await page.goto('numbers.html');
  const button = page.locator('.paper-panel .paper-panel-button');
  // Reached by Tab, so the browser treats it as keyboard focus.
  await button.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(button).toBeFocused();
  // The global pink ring is invisible on the pink panel; it must be ink.
  await expect(button).toHaveCSS('outline-color', 'rgb(0, 0, 0)');
});

test('the map places every book, with a tooltip and a table', async ({ page }) => {
  await page.goto('numbers.html');
  const dots = page.locator('.shelf-map a[data-tip]');
  await expect(dots).toHaveCount(catalog.length);
  // Dots overlap on a full shelf, so reach Alice by keyboard rather than pointer.
  const alice = page.locator('.shelf-map a[href="books/alice/"]');
  await alice.focus();
  await expect(page.locator('#map-tip')).toBeVisible();
  await expect(page.locator('#map-tip')).toContainText(/^Alice's Adventures in Wonderland, Lewis Carroll: [\d.]+ pauses per stop, [\d.]+% \? and !$/);
  await page.getByText("Every book's numbers as a table").click();
  const rows = page.locator('.map-table tbody tr');
  await expect(rows).toHaveCount(150);
  await page.getByRole('button', { name: `Show 150 more (150 of ${shelfSize.toLocaleString('en-US')} shown)` }).click();
  await expect(rows).toHaveCount(300);
  await alice.press('Enter');
  await expect(page).toHaveURL(/books\/alice\/$/);
});

test('the numbers page filters by genre, switches career measures and compares any two', async ({ page }) => {
  await page.goto('numbers.html');
  const charts = page.locator('#time figure.chart');
  await expect(charts).toHaveCount(6);
  const dated = await charts.first().locator('.chart-dot').count();
  expect(dated).toBeGreaterThan(300);
  // A faint dot for each modern book on the charts with the modern line, all in one path.
  const modernDots = await charts.first().locator('.chart-dots-modern').getAttribute('d');
  expect(modernDots!.match(/M/g)).toHaveLength(modern.filter(b => b.year < 2010).length);
  await page.selectOption('#genre-pick', 'Plays');
  await expect(page.locator('#genre-key')).toContainText('plays books');
  expect(await charts.first().locator('.chart-dot:not(.chart-dot-out)').count()).toBeLessThan(dated);
  const career = page.locator('#author-career svg');
  await expect(career).toHaveAttribute('aria-label', /semicolons against the shelf/);
  await page.selectOption('#career-pick', 'wps');
  await expect(career).toHaveAttribute('aria-label', /words per sentence against the shelf/);
  await expect(page.locator('#author-career .chart-dot').first()).toHaveAttribute('data-tip', /words per sentence$/);
  await expect(page.locator('#compare-out .compare-name').first()).toHaveText('Jane Austen');
  await expect(page.locator('#compare-list option[value="Moby-Dick, Herman Melville"]')).toHaveCount(1);
  await page.locator('#compare-b').fill('Moby-Dick, Herman Melville');
  await page.locator('#compare-b').press('Enter');
  await expect(page.locator('#compare-out .compare-name').nth(1)).toHaveText('Moby-Dick');
  await expect(page.locator('#compare-out .compare-detail').nth(1)).toHaveText('Herman Melville, 1851');
  // A modern book compares too; its dialogue needs the text, so it shows a dash.
  await page.locator('#compare-a').fill('Nineteen Eighty-Four, George Orwell');
  await page.locator('#compare-a').press('Enter');
  await expect(page.locator('#compare-out .compare-name').first()).toHaveText('Nineteen Eighty-Four');
  await expect(page.locator('#compare-out tr', { hasText: 'Dialogue' }).locator('td').first()).toHaveText('–');
});

test('Tab moves past the chart dots, and hovering a dot still shows its tooltip', async ({ page }) => {
  await page.goto('numbers.html');
  await expect(page.locator('#time .chart-dot').first()).toBeAttached();
  await page.locator('#genre-pick').focus();
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.classList.contains('chart-dot'))).toBe(false);
  }
  const dot = page.locator('#time .chart-dot:not(.chart-dot-out)').first();
  await dot.hover({ force: true });
  await expect(dot.locator('xpath=ancestor::figure').locator('.map-tip')).toBeVisible();
});

test('the old map address lands on the map on the numbers page', async ({ page }) => {
  await page.goto('map.html');
  await expect(page).toHaveURL(/numbers\.html#map$/);
});

test('/about/ lands on the about page', async ({ page }) => {
  await page.goto('about/');
  await expect(page).toHaveURL(/\/about\.html$/);
});

test('a book page names its punctuation twin', async ({ page }) => {
  await openBook(page, 'moby-dick');
  await expect(page.locator('.book-fingerprint')).toContainText('Its punctuation twin');
});

test('a book page shows its author on the shelf, linked to the author on the numbers page', async ({ page }) => {
  await openBook(page, 'a-christmas-carol');
  const author = page.locator('.book-author');
  await expect(author.locator('h2')).toHaveText('Charles Dickens on the shelf');
  await expect(author.locator('[aria-current="page"]')).toHaveText('A Christmas Carol');
  await author.getByRole('link', { name: 'Charles Dickens on the numbers page' }).click();
  await expect(page.locator('.author-detail-name')).toHaveText('Charles Dickens');
  await expect(page.locator('.author-pick[aria-pressed="true"]')).toHaveAttribute('data-author', 'Charles Dickens');
  await expect(page.locator('#author-career svg')).toHaveAttribute('aria-label', /^Charles Dickens's books/);
});

test('a book whose author has no other book on the shelf still shows its author against the shelf', async ({ page }) => {
  await openBook(page, 'frankenstein');
  const author = page.locator('.book-author');
  await expect(author.locator('h2')).toHaveText('Mary Shelley on the shelf');
  await expect(author).toContainText("It's the only book by Mary Shelley on the shelf.");
  await expect(author).toContainText("Mary Shelley's punctuation is closest to");
  await expect(author.locator('thead th')).toHaveText(['This book', "Every book's median"]);
  await expect(author.locator('.author-books')).toHaveCount(0);
});

test('the numbers page picks an author from the list or a search, and points to the books of one with too few', async ({ page }) => {
  await page.goto('numbers.html');
  const picks = page.locator('.author-pick:visible');
  expect(await picks.count()).toBeGreaterThan(20);
  await page.locator('.author-pick[data-author="Jane Austen"]').click();
  await expect(page.locator('.author-detail-name')).toHaveText('Jane Austen');
  await expect(page.locator('.author-detail-books li')).toHaveCount(await page.locator('.author-pick[data-author="Jane Austen"] .named').count());
  await expect(page).toHaveURL(/author=Jane\+Austen/);
  await page.fill('#author-search', 'dickens');
  await expect(picks).toHaveCount(1);
  await expect(page.locator('.author-detail-name')).toHaveText('Charles Dickens');
  await page.fill('#author-search', 'kafka');
  await expect(page.locator('#author-found')).toContainText('Metamorphosis');
  await page.fill('#author-search', '');
  await expect(page.locator('#author-found')).toBeHidden();
});

test('a book page marks the book on the shelf map', async ({ page }) => {
  const shelfFetches: string[] = [];
  page.on('request', r => {
    if (r.url().endsWith('/books.json')) shelfFetches.push(r.url());
  });
  await openBook(page, 'moby-dick');
  // The map's data waits until Counts is opened.
  expect(shelfFetches).toEqual([]);
  await page.getByRole('button', { name: 'Counts', exact: true }).click();
  const map = page.locator('#book-map');
  await expect(map.locator('a[data-tip]')).toHaveCount(catalog.length - 1);
  await expect(map.locator('.map-here')).toHaveAttribute('aria-label', /^Moby-Dick: [\d.]+ pauses per stop/);
  await expect(map.locator('a').first()).toHaveAttribute('href', /^\.\.\/\.\.\/books\//);
});

test('an uploaded file lands on the shelf map', async ({ page }) => {
  await page.goto('read.html');
  await page.locator('#file-input').setInputFiles({
    name: 'shouting.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('What?! No! Stop! Why?! '.repeat(50)),
  });
  await page.getByRole('button', { name: 'Counts', exact: true }).click();
  const here = page.locator('#book-map .map-here');
  await expect(here).toHaveAttribute('aria-label', /^shouting: 0\.0 pauses per stop, 100\.0% \? and !$/);
  await expect(page.locator('#book-map a[data-tip]')).toHaveCount(catalog.length);
});

test('share links are tagged for analytics', async ({ page }) => {
  await page.goto('about.html');
  await expect(page.locator('.share').getByRole('link', { name: 'Hacker News' })).toHaveClass(/plausible-event-name=Share plausible-event-method=hacker-news/);
  await expect(page.locator('.share').getByRole('button', { name: 'copy the link' })).toHaveClass(/plausible-event-name=Share plausible-event-method=copy/);
});

test('the counts list every mark, most used first', async ({ page }) => {
  await openBook(page, 'alice');
  await page.getByRole('button', { name: 'Counts', exact: true }).click();
  await expect(page.locator('#counts li').first()).toContainText('comma 2,427');
});

test('the about page has the artist statement and the footer links out', async ({ page }) => {
  await page.goto('about.html');
  await expect(page.getByRole('heading', { name: 'Artist statement' })).toBeVisible();
  await expect(page.locator('.about')).toContainText('blackout poems');
  await expect(page.getByRole('link', { name: 'joekarlsson.com' })).toHaveAttribute('href', 'https://joekarlsson.com');
  await expect(page.getByRole('link', { name: 'Source on GitHub' })).toHaveAttribute('href', 'https://github.com/JoeKarlsson/punc');
});

test('pages declare a dark color scheme, the sitemap lists them, and the 404 page links home', async ({ page, request }) => {
  await page.goto('about.html');
  await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'only dark');
  await expect(page.locator('meta[name="darkreader-lock"]')).toHaveCount(1);

  const sitemap = await (await request.get('sitemap.xml')).text();
  expect(sitemap).toContain('<loc>https://punc.joekarlsson.com/</loc>');
  expect(sitemap).toContain('<loc>https://punc.joekarlsson.com/books/ulysses/</loc>');
  expect(sitemap).not.toContain('404');

  const ldJSON = async () => JSON.parse((await page.locator('script[type="application/ld+json"]').textContent()) ?? '');
  expect(await ldJSON()).toMatchObject({ '@type': 'AboutPage', about: { '@type': 'WebSite', name: 'Punc' } });
  await page.goto('books/');
  expect(await ldJSON()).toMatchObject({ '@type': 'CollectionPage', mainEntity: { '@type': 'ItemList' } });

  await page.goto('404.html');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  await expect(page.locator('base')).toHaveAttribute('href', '/');
  await expect(page.locator('.share')).toHaveCount(0);
});

test('a book page shares its own card and describes the book for search engines', async ({ page, request }) => {
  await openBook(page, 'frankenstein');
  expect((await request.get('share/frankenstein.png')).status()).toBe(200);
  const data = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent()) ?? '');
  expect(data.about).toMatchObject({ '@type': 'Book', name: 'Frankenstein', author: { name: 'Mary Shelley' } });
});

// The map's dots and the table's rows repeat one template per book; checking
// 50 of each keeps the scans from growing with the shelf.
async function expectNoAxeViolations(page: Page, where: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .exclude('svg a:nth-of-type(n+51)')
    .exclude('.map-table tbody tr:nth-child(n+51)')
    .analyze();
  expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`), where).toEqual([]);
}

test('every page type passes axe (WCAG 2.2 AA)', async ({ page }) => {
  // The shelf is hundreds of cards; axe needs longer than the default on CI.
  test.slow();
  for (const path of ['./', 'read.html', 'numbers.html', 'about.html', '404.html', 'books/nineteen-eighty-four/']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await expectNoAxeViolations(page, path);
  }
  await openBook(page, 'frankenstein');
  for (const view of ['score', 'spiral', 'pages', 'counts']) {
    await page.click(`[data-view=${view}]`);
    await expectNoAxeViolations(page, `book, ${view}`);
  }
});

test('the numbers page passes axe at phone width with the table open', async ({ page }) => {
  // Every book is a table row and a map dot, so axe needs longer than the default on CI.
  test.slow();
  // On a phone the map and the full table scroll sideways in their own frames.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('numbers.html');
  await page.waitForLoadState('networkidle');
  await page.getByText("Every book's numbers as a table").click();
  await expect(page.locator('.map-table tbody tr')).toHaveCount(150);
  await expectNoAxeViolations(page, 'numbers.html at phone width');
});

test("each numbers section holds about its drawn height before it's drawn, so the page doesn't jump", async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('numbers.html');
    await page.waitForLoadState('networkidle');
    const heights = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.numbers-section')].map(section => {
      section.style.contentVisibility = 'visible';
      return { id: section.id, drawn: section.getBoundingClientRect().height, placeholder: parseFloat(getComputedStyle(section).getPropertyValue('--section-height')) };
    }));
    // A shelf refresh changes these; update --section-height in styles.css to the drawn heights.
    for (const { id, drawn, placeholder } of heights) {
      expect(Math.abs(drawn - placeholder) / drawn, `#${id} at ${width}px is ${Math.round(drawn)}px drawn, ${placeholder}px held`).toBeLessThan(0.1);
    }
  }
});

test('the main pages share one header: same nav, same title size and the same space above it', async ({ page }) => {
  const measure = async (path: string) => {
    await page.goto(path);
    return page.evaluate(() => {
      const nav = document.querySelector('.site-header nav')!.getBoundingClientRect();
      const h1 = [...document.querySelectorAll('h1')].find(h => h.checkVisibility())!;
      return { nav: [nav.left, nav.top], h1Top: h1.getBoundingClientRect().top + scrollY, h1Size: getComputedStyle(h1).fontSize };
    });
  };
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const about = await measure('about.html');
    for (const path of ['numbers.html', 'read.html']) expect(await measure(path), `${path} at ${width}px`).toEqual(about);
    // The front page's ransom note and a book's title are their own size, but start at the same height.
    const home = await measure('./');
    expect(home.nav).toEqual(about.nav);
    expect(home.h1Top).toBe(about.h1Top);
    if (width > 720) expect((await measure('books/frankenstein/')).h1Top).toBe(about.h1Top);
  }
});

// Reads the built files straight from disk: every page's head, and every link
// and asset it points at.
test('every built page has complete metadata, and every internal link and asset exists', () => {
  const OUT = 'site-dist';
  const pages: string[] = [];
  const walk = (dir: string) =>
    readdirSync(dir, { withFileTypes: true }).forEach(entry => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith('.html')) pages.push(path);
    });
  walk(OUT);
  expect(pages.length).toBeGreaterThan(catalog.length);

  // One expect per page per rule would be about 130,000 expects, which took
  // Playwright minutes to record, so each rule a page breaks becomes a line in
  // problems and the list is checked once.
  const problems: string[] = [];
  const check = (ok: unknown, problem: string) => {
    if (!ok) problems.push(problem);
  };
  const indexable: Array<{ url: string; title: string; description: string }> = [];
  for (const file of pages) {
    const html = readFileSync(file, 'utf8');
    const head = html.slice(0, html.indexOf('</head>'));
    // A moved page (map.html) only forwards to where it went, out of search.
    const forward = head.match(/<meta http-equiv="refresh" content="0; url=([^"#]+)/)?.[1];
    if (forward) {
      check(head.includes('<meta name="robots" content="noindex">'), `${file} forwards but isn't noindex`);
      check(existsSync(join(OUT, forward)), `${file} forwards to ${forward}`);
      continue;
    }
    const notFound = file.endsWith('404.html');
    const where = file.slice(OUT.length + 1);
    // The CSP comes straight after charset and viewport, so it covers everything else.
    check(/^<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport"[^>]*>\n<meta http-equiv="Content-Security-Policy"/.test(head), `${where} head doesn't open with charset, viewport, CSP`);
    const title = head.match(/<title>([^<]+)<\/title>/)?.[1];
    check(title, `${where} title`);
    check(/<meta name="description" content="[^"]{20,}">/.test(head), `${where} description under 20 characters`);
    for (const tag of ['<meta name="color-scheme" content="only dark">', '<meta name="darkreader-lock">', '<meta name="referrer" content="strict-origin-when-cross-origin">']) {
      check(head.includes(tag), `${where} lacks ${tag}`);
    }
    // Exactly one h1 in the HTML itself, before any script runs; the front
    // page's h1 is a ransom note of separate words.
    const h1s = [...html.matchAll(/<h1([^>]*)>([\s\S]*?)<\/h1>/g)];
    check(h1s.length === 1, `${where} has ${h1s.length} h1s`);
    if (h1s[0]) check(h1s[0][1]!.match(/aria-label="([^"]+)"/)?.[1] ?? h1s[0][2]!.replace(/<[^>]+>/g, '').trim(), `${where} h1 is empty`);
    // Counted as a reader sees it: &quot; is one character, not six.
    const description = (head.match(/<meta name="description" content="([^"]*)">/)?.[1] ?? '').replace(/&(?:quot|amp|lt|gt|#39);/g, 'x');
    check(description.length <= 160, `${where} description is ${description.length} characters`);
    check(!/(?:src|href)="http:/.test(html), `${where} loads something over http`);
    if (!notFound) {
      const canonical = head.match(/<link rel="canonical" href="(https:\/\/punc\.joekarlsson\.com\/[^"]*)">/)?.[1];
      check(canonical, `${where} canonical`);
      if (canonical && title) indexable.push({ url: canonical, title, description });
      const image = head.match(/<meta property="og:image" content="https:\/\/punc\.joekarlsson\.com\/([^"]+)">/)?.[1];
      check(image && existsSync(join(OUT, image)), `${where} og:image`);
    }
    const base = notFound ? OUT : dirname(file);
    for (const [, target] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      if (/^(https?:|mailto:|#|data:|blob:)/.test(target!) || target === '/') continue;
      const clean = target!.replace(/[?#].*$/, '');
      const resolved = normalize(join(base, clean));
      check(existsSync(resolved) && (!clean.endsWith('/') || existsSync(join(resolved, 'index.html'))), `${where} -> ${target}`);
    }
  }
  expect([...new Set(problems)]).toEqual([]);

  // No two indexable pages share a title or description, and the sitemap
  // lists exactly the indexable pages.
  const repeats = (key: 'title' | 'description') => indexable.map(p => p[key]).filter((v, i, all) => all.indexOf(v) !== i);
  expect(repeats('title')).toEqual([]);
  expect(repeats('description')).toEqual([]);
  const sitemap = [...readFileSync(join(OUT, 'sitemap.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]).sort();
  expect(sitemap).toEqual(indexable.map(p => p.url).sort());
  // Site pages, then the books in the shelf's "most read" order, then the books that left the shelf.
  const sitemapBooks = [...readFileSync(join(OUT, 'sitemap.xml'), 'utf8').matchAll(/<loc>[^<]+\/books\/([^<]+)\/<\/loc>/g)].map(m => m[1]);
  const { slug: shelfSlugs } = JSON.parse(readFileSync(join(OUT, 'shelf-index.json'), 'utf8')) as { slug: string[] };
  const retiredSlugs = (JSON.parse(readFileSync('site/retired.json', 'utf8')) as Array<{ slug: string }>).map(b => b.slug);
  expect(sitemapBooks).toEqual([...shelfSlugs, ...retiredSlugs]);

  // A page's lastmod is never older than the last commit to its own fragment.
  const aboutLastmod = readFileSync(join(OUT, 'sitemap.xml'), 'utf8').match(/about\.html<\/loc><lastmod>([^<]+)</)?.[1];
  const aboutCommitted = execFileSync('git', ['-c', `safe.directory=${process.cwd()}`, 'log', '-1', '--format=%cs', '--', 'site/pages/about.html'], { encoding: 'utf8' }).trim();
  expect(aboutLastmod! >= aboutCommitted).toBe(true);
  // A book page is dated by its own counted text, not by commits to the shared build code.
  const mobyLastmod = readFileSync(join(OUT, 'sitemap.xml'), 'utf8').match(/books\/moby-dick\/<\/loc><lastmod>([^<]+)</)?.[1];
  const mobyCommitted = execFileSync('git', ['-c', `safe.directory=${process.cwd()}`, 'log', '-1', '--format=%cs', '--', 'site/marks/moby-dick.json.gz', 'site/pages/read.html'], { encoding: 'utf8' }).trim();
  expect(mobyLastmod).toBe(mobyCommitted);
});

// The shelf's search and sort data is all the front page loads; the cards past
// the first page wait until one is wanted (finding 5 of the 2026-11-23 performance review).
test('the front page loads only the shelf index until a card past the first page is wanted', async ({ page }) => {
  const fetched: string[] = [];
  page.on('request', r => fetched.push(new URL(r.url()).pathname));
  await page.goto('./');
  await expect(page.locator('#shelf-controls')).toBeVisible();
  await expect(page.locator('#shelf-count')).toContainText(shelfSize.toLocaleString('en-US'));
  expect(fetched).toContain('/shelf-index.json');
  expect(fetched).not.toContain('/shelf-faces.json');
  await page.getByRole('navigation', { name: 'Shelf pages' }).getByRole('button', { name: '2', exact: true }).click();
  await expect(page.locator('#shelf .cover').first()).toHaveAttribute('data-slug', /.+/);
  expect(fetched).toContain('/shelf-faces.json');
});

const gzippedSize = async (page: Page, file: string) => gzipSync(await (await page.request.get(file)).body()).length;
// A number's significant digits: 0.003612 has 4.
const significantDigits = (n: number) => String(Math.abs(n)).replace('.', '').replace(/^0+/, '').length;

test('the shelf and numbers data stay within their download budgets, rounded to what the page shows', async ({ page }) => {
  // Budgets: the 2026-11-23 sizes plus about 5%, for a growing shelf.
  expect(await gzippedSize(page, 'shelf-index.json')).toBeLessThan(350_000);
  expect(await gzippedSize(page, 'numbers-columns.json') + (await gzippedSize(page, 'modern-numbers.json'))).toBeLessThan(600_000);
  for (const file of ['numbers-columns.json', 'modern-numbers.json', 'books.json']) {
    const loose: number[] = [];
    JSON.parse((await (await page.request.get(file)).text()), (_, value: unknown) => {
      if (typeof value === 'number' && !Number.isInteger(value) && significantDigits(value) > 5) loose.push(value);
      return value;
    });
    expect(loose, file).toEqual([]);
  }
});

test('the first feature tile on the numbers and about pages loads at once', async ({ page }) => {
  for (const path of ['numbers.html', 'about.html']) {
    await page.goto(path);
    await expect(page.locator('.tiles li:first-child img'), path).not.toHaveAttribute('loading', 'lazy');
  }
});

// On a slow phone the page paints before its fonts arrive. The fallback fonts
// are sized to Fraunces and Anton, so nothing jumps when they swap in (finding 1
// of the 2026-11-23 performance review).
test('the front page does not jump when its fonts arrive after it paints', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 412, height: 823 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  // Every shift counts: the test never touches the page, though Chrome's phone
  // emulation marks the font swap's shift as just after input.
  await page.addInitScript(() => {
    const state = { total: 0, observer: new PerformanceObserver(list => (state.total += sum(list.getEntries()))) };
    const sum = (entries: PerformanceEntryList) => entries.reduce((s, e) => s + (e as PerformanceEntry & { value: number }).value, 0);
    state.observer.observe({ type: 'layout-shift', buffered: true });
    (window as unknown as { shiftTotal: () => number }).shiftTotal = () => state.total + sum(state.observer.takeRecords());
  });
  // The fonts arrive only once the page has painted in the fallbacks, as on a slow phone.
  await page.route(/\.woff2$/, async route => {
    await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0);
    await route.continue();
  });
  await page.goto('./');
  const total = await page.evaluate(async () => {
    await Promise.all([document.fonts.load('400 16px Fraunces'), document.fonts.load('16px Anton')]);
    // The swap's shift is reported with the next frames.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return (window as unknown as { shiftTotal: () => number }).shiftTotal();
  });
  expect(total).toBeLessThan(0.1);
  await context.close();
});
