// Builds the static site into site-dist/ for GitHub Pages: bundles the browser
// code, reads every shelf book's marks (for the cards, sort data and share text),
// writes one page per book, and wraps each page in the shared layout.
// The shelf itself comes from site/scripts/fetch-books.mjs.
import { build } from 'esbuild';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const SITE = 'site';
const OUT = 'site-dist';
const SITE_URL = 'https://punc.joekarlsson.com/';

await rm(OUT, { recursive: true, force: true });
await mkdir(join(OUT, 'assets'), { recursive: true });

await build({
  entryPoints: [join(SITE, 'src/reader.ts'), join(SITE, 'src/shelf.ts'), join(SITE, 'src/page.ts'), join(SITE, 'src/numbers-page.ts'), join(SITE, 'src/analyze-worker.ts'), join(SITE, 'src/spiral-worker.ts')],
  bundle: true,
  format: 'esm',
  target: 'es2020',
  minify: true,
  outdir: join(OUT, 'assets'),
});

// The browser's own code, bundled for Node so the pages match what it draws.
const analyzerPath = join(tmpdir(), `punc-site-analyze-${process.pid}.mjs`);
await build({ entryPoints: [join(SITE, 'src/node-entry.ts')], bundle: true, platform: 'node', format: 'esm', outfile: analyzerPath });
const { bookPageTitle, booksIndexHTML, cardHTML, perMille, toColumns, countsHTML, fingerprintDiffHTML, fingerprintHTML, markCounts, markShares, marksThroughBook, modernMarkCount, modernMedians, modernNumbers, modernPageHTML, modernShares, numbers: N, typeCoverHTML, TRACKED_MARKS, shelfPosition, SHELF_PAGE_SIZE, throughBookHTML } = await import(pathToFileURL(analyzerPath).href);
await rm(analyzerPath);

// GitHub Pages can't send headers, so the policy rides in a meta tag, first in
// <head> so it covers everything after it. A meta CSP can't set
// frame-ancestors, so it gives no clickjacking protection. Style attributes
// (card tilts, chart positions) need 'unsafe-inline' in style-src-attr; scripts get
// none. No upgrade-insecure-requests: Pages is https-only and the site has no
// http:// assets (a test checks), and WebKit would apply it to localhost.
const PLAUSIBLE = 'https://plausible.joekarlsson.io';
const CSP = [
  "default-src 'self'",
  `script-src 'self' ${PLAUSIBLE}`,
  `connect-src 'self' ${PLAUSIBLE}`,
  "style-src 'self'",
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');
const AUTHOR = { '@type': 'Person', name: 'Joe Karlsson', url: 'https://joekarlsson.com' };
const WEBSITE = { '@type': 'WebSite', name: 'Punc', url: SITE_URL };
const escapeHTML = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmt = n => n.toLocaleString('en-US');

const catalog = JSON.parse(await readFile(join(SITE, 'catalog.json'), 'utf8'));
// Novels first published 1930 on, from HathiTrust counts (site/scripts/import-modern.mjs).
const modern = JSON.parse(await readFile(join(SITE, 'modern.json'), 'utf8'));
const modernShelfNumbers = modern.map(modernNumbers);
// The day site/scripts/fetch-books.mjs last fetched the shelf.
const fetched = (await readFile(join(SITE, 'fetched.txt'), 'utf8')).trim();
if (!/^\d{4}-\d{2}-\d{2}$/.test(fetched)) throw new Error(`site/fetched.txt should be a YYYY-MM-DD date, not "${fetched}"`);

// A page's sitemap lastmod is the later of the fetch date and the last commit to
// its sources: the templates and counting code every page shares plus its own
// page fragment and figures. A shallow clone only knows its newest commit, so it
// can't date them.
const PAGE_TEMPLATES = ['site/build.mjs', 'site/src', 'src', 'site/catalog.json'];
// The Playwright container (CI screenshots, npm run test:visual) runs as a user that
// doesn't own the checkout, which git refuses to read unless told it's safe.
const git = (...args) => execFileSync('git', ['-c', `safe.directory=${process.cwd()}`, ...args], { encoding: 'utf8' }).trim();
const shallowClone = git('rev-parse', '--is-shallow-repository') === 'true';
if (shallowClone) console.warn('Shallow git clone: every sitemap lastmod is the fetch date. Deploy from a full clone (fetch-depth: 0).');
const lastmodBySources = new Map();
function lastmodFor(sources) {
  const files = [...PAGE_TEMPLATES, ...sources];
  const key = files.join('\n');
  if (!lastmodBySources.has(key)) {
    const committed = shallowClone ? '' : git('log', '-1', '--format=%cs', '--', ...files);
    lastmodBySources.set(key, committed > fetched ? committed : fetched);
  }
  return lastmodBySources.get(key);
}
// Book pages are dated by their own data only: a Gutenberg book by its counted
// text (site/marks/<slug>.json.gz), a modern one by site/modern.json, plus the
// page fragment. Counting the shared build code too re-dated all 8,849 URLs on
// every code commit, which teaches Google to ignore lastmod. One git log pass,
// not one per book.
const lastCommitByFile = new Map();
if (!shallowClone) {
  let date;
  for (const line of git('log', '--format=%cs', '--name-only', '--', 'site/marks', 'site/modern.json', 'site/pages/read.html').split('\n')) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(line)) date = line;
    else if (line && !lastCommitByFile.has(line)) lastCommitByFile.set(line, date);
  }
}
function lastmodOfOwnData(files) {
  const committed = files.map(f => lastCommitByFile.get(f) ?? '').sort().at(-1);
  return committed || fetched;
}
const books = [];
// For the numbers page: each book's measures, the clusters of touching marks
// across the shelf, and each book's "which mark comes next" grid.
const shelfNumbers = [];
const authorTestPrints = new Map();
const clusters = new Map();
const nextMarkGrids = [];
const readMarks = async slug => {
  const marksPath = join(SITE, 'marks', `${slug}.json.gz`);
  if (!existsSync(marksPath)) throw new Error(`${marksPath} is missing; run site/scripts/analyze-books.mjs`);
  const record = JSON.parse(gunzipSync(await readFile(marksPath)).toString('utf8'));
  return { ...record, marks: Array.from(record.marks) };
};
// What a book page shows, from the book's catalog entry and its marks.
const pageData = (meta, book) => {
  // A stretch from a tenth of the way in, past the title page and contents.
  const start = Math.floor(book.marks.length * 0.1);
  return {
    ...meta,
    byline: meta.published ? `${meta.author}, ${meta.published}` : meta.author,
    authorSort: meta.author.split(' ').at(-1),
    sample: book.marks.slice(start, start + 90).join(' '),
    words: book.wordCount,
    marks: book.marks.length,
    wps: book.wordsPerSentence,
    density: (book.marks.length / Math.max(book.wordCount, 1)) * 100,
    shares: markShares(book.marks),
    fingerprintLarge: fingerprintHTML(markShares(book.marks), 'fingerprint fingerprint-large'),
    topMark: book.counts[0]?.[0] ?? '',
    // Written into the book page, so the counts are in the HTML without the script.
    countsList: countsHTML(book.counts),
    throughBook: throughBookHTML(marksThroughBook(book.marks), markCounts(book.marks)),
    ...shelfPosition(book.marks),
  };
};
for (const meta of catalog) {
  const book = await readMarks(meta.slug);
  shelfNumbers.push(N.bookNumbers(book, meta));
  authorTestPrints.set(meta.slug, N.authorTestShares(book.marks, book.dashes));
  for (const [cluster, count] of book.clusters) {
    const seen = clusters.get(cluster) ?? { count: 0, books: 0 };
    clusters.set(cluster, { count: seen.count + count, books: seen.books + 1 });
  }
  nextMarkGrids.push(N.nextMarkShares(book.marks));
  books.push(pageData(meta, book));
}
// Books that left the shelf keep their pages, out of the shelf and the numbers
// (site/retired.json, written by site/scripts/fetch-books.mjs).
const retired = JSON.parse(await readFile(join(SITE, 'retired.json'), 'utf8'));
const retiredBooks = [];
for (const meta of retired) retiredBooks.push(pageData(meta, await readMarks(meta.slug)));
const byRank = [...books].sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity));
const genres = [...new Set(books.flatMap(b => b.genres))].sort();


// The whole shelf for site/src/shelf.ts, which searches, sorts and pages it
// and draws cards past the first page. Shares are rounded to the thousandths
// shelf-faces.json carries, so the cards built here match the ones drawn there.
const shelfShares = shares => shares.map(s => perMille(s) / 1000);
const shelfBook = ({ slug, title, author, published, publishedSort, genres, rank, words, marks, wps, density, sample, shares, cover }) => ({
  slug,
  title,
  author,
  yearLabel: String(published ?? '') === String(publishedSort ?? '') ? null : String(published ?? ''),
  genres,
  rank,
  modern: null,
  publishedSort,
  words,
  marks,
  wps: Number(wps.toFixed(2)),
  density: Number(density.toFixed(2)),
  sample,
  shares: shelfShares(shares),
  cover,
});
const modernShelfBook = book => ({
  slug: book.slug,
  title: book.title,
  author: book.author,
  yearLabel: null,
  genres: [],
  rank: null,
  modern: book.rank,
  publishedSort: book.year,
  words: book.words,
  marks: modernMarkCount(book),
  wps: book.wps,
  density: Number(((modernMarkCount(book) / book.words) * 100).toFixed(2)),
  sample: '',
  shares: shelfShares(modernShares(book)),
  cover: false,
});
// "Most read" takes turns between the two shelves, each in its own order: Gutenberg
// downloads, and Wikipedia languages for the modern books (site/modern.json is in that order).
const shelfOrder = Array.from({ length: Math.max(byRank.length, modern.length) }, (_, i) => [byRank[i] && shelfBook(byRank[i]), modern[i] && modernShelfBook(modern[i])])
  .flat()
  .filter(Boolean);
await writeFile(join(OUT, 'shelf-index.json'), JSON.stringify(toColumns(shelfOrder.map(({ sample, shares, ...book }) => book))));
await writeFile(join(OUT, 'shelf-faces.json'), JSON.stringify({ sample: shelfOrder.map(b => b.sample), shares: shelfOrder.map(b => b.shares.map(perMille)) }));

// The public dataset (llms.txt, the paper's scripts): one object per book.
const browserNumbers = shelfNumbers.map(N.forBrowser);
await writeFile(join(OUT, 'numbers.json'), JSON.stringify(browserNumbers));
// The numbers page reads the same as columns, rounded to what its charts and
// tables show: four digits, and shares in the thousandths a fingerprint shows.
const forNumbersPage = b => ({
  ...b,
  ...Object.fromEntries(N.METRICS.map(({ key }) => [key, Number(b[key].toPrecision(4))])),
  shares: b.shares.map(s => perMille(s) / 1000),
});
await writeFile(join(OUT, 'numbers-columns.json'), JSON.stringify(toColumns(browserNumbers.map(forNumbersPage))));
// Without what every modern book has the same, which numbers-page.ts puts back:
// it's thousands of books, parsed while the page loads.
const SAME_FOR_EVERY_MODERN_BOOK = ['yearLabel', 'genres', 'rank', 'dialogue', 'pausesPerStop', 'loudness'];
await writeFile(
  join(OUT, 'modern-numbers.json'),
  JSON.stringify(toColumns(modernShelfNumbers.map(b => Object.fromEntries(Object.entries(forNumbersPage(b)).filter(([k]) => !SAME_FOR_EVERY_MODERN_BOOK.includes(k))))))
);
// Book pages and uploads draw themselves on the shelf map from this.
await writeFile(join(OUT, 'books.json'), JSON.stringify(books.map(({ slug, title, author, pausesPerStop, loudness }) => ({ slug, title, author, ...N.mapPosition({ pausesPerStop, loudness }) }))));
await cp(join(SITE, 'marks'), join(OUT, 'marks'), { recursive: true });
await cp(join(SITE, 'covers'), join(OUT, 'covers'), { recursive: true });
await cp(join(SITE, 'static'), OUT, { recursive: true });
// Per-book share cards, rendered by site/scripts/make-images.mjs
await cp(join(SITE, 'share'), join(OUT, 'share'), { recursive: true });
await cp(join(SITE, 'styles.css'), join(OUT, 'styles.css'));
// The research paper built from this shelf (paper/build.sh), linked from About and Numbers.
await cp(join('paper', 'paper.pdf'), join(OUT, 'paper.pdf'));

const crayonFilter = `<svg class="defs" aria-hidden="true" focusable="false"><filter id="crayon" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="1.2" numOctaves="2" seed="3" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="2.5" result="d"/><feTurbulence type="fractalNoise" baseFrequency="2.2" seed="8" result="g"/><feColorMatrix in="g" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.6 1.5" result="holes"/><feComposite in="d" in2="holes" operator="in"/></filter></svg>`;

const NAV = [
  { key: 'shelf', href: './', label: 'The shelf' },
  { key: 'numbers', href: 'numbers.html', label: 'Numbers' },
  { key: 'read', href: 'read.html', label: 'Read your own' },
  { key: 'about', href: 'about.html', label: 'About' },
];

// Share targets, as in the share line under joekarlsson.com posts
function shareLinks(url, title) {
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(title.slice(0, 80));
  const both = encodeURIComponent(`${title} ${url}`);
  const networks = [
    ['Hacker News', `https://news.ycombinator.com/submitlink?u=${u}&t=${t}`],
    ['Reddit', `https://www.reddit.com/submit?url=${u}&title=${t}`],
    ['Bluesky', `https://bsky.app/intent/compose?text=${both}`],
    ['Threads', `https://www.threads.net/intent/post?text=${both}`],
    ['LinkedIn', `https://www.linkedin.com/sharing/share-offsite/?url=${u}`],
    ['X', `https://x.com/intent/post?text=${t}&url=${u}`],
  ];
  const links = networks.map(
    ([label, href]) =>
      `<a href="${escapeHTML(href)}" target="_blank" rel="noopener noreferrer" class="plausible-event-name=Share plausible-event-method=${label.toLowerCase().replace(/ /g, '-')}">${label}</a>`
  );
  return `<p class="share">Share it on ${links.join(', ')}, or <button type="button" class="link-button copy-button plausible-event-name=Share plausible-event-method=copy" data-copy-link="${escapeHTML(url)}"><span class="copy-idle">copy the link</span><span class="copy-done" aria-hidden="true">Copied</span></button>.</p>`;
}

const sitemapURLs = [];

// notFound: GitHub Pages serves 404.html at any missing path, so its links
// resolve from the site root, and it stays out of search and the sitemap.
async function writePage({ path, nav, title, socialTitle, description, body, script, depth = 0, dataset = {}, image = 'og.png', imageAlt, structuredData, notFound = false, sources = [], lastmod }) {
  const url = SITE_URL + path.replace(/index\.html$/, '');
  const root = '../'.repeat(depth);
  const navHTML = NAV.map(n => `<a href="${n.href}"${n.key === nav ? ' aria-current="page"' : ''}>${n.label}</a>`).join('');
  const data = Object.entries({ ...dataset, root, ...(notFound ? { 'not-found': 'true' } : {}) }).map(([k, v]) => ` data-${k}="${escapeHTML(v)}"`).join('');
  const imageURL = SITE_URL + image;
  const jsonLD = structuredData
    ? `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...structuredData }).replace(/</g, '\\u003c')}</script>\n`
    : '';
  if (!notFound) sitemapURLs.push({ url, lastmod: lastmod ?? lastmodFor(sources) });
  const alt = imageAlt ?? 'A ransom note cut from pink and white paper asks: What does a book look like without words?';
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="referrer" content="strict-origin-when-cross-origin">
${notFound ? '<base href="/">\n' : ''}<title>${escapeHTML(title)}</title>
<meta name="description" content="${escapeHTML(description)}">
${notFound ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${url}">`}
<meta name="color-scheme" content="only dark">
<meta name="darkreader-lock">
<meta name="theme-color" content="#000000">
<meta name="author" content="Joe Karlsson">
${path === 'index.html' ? '<meta name="google-site-verification" content="QRPrUDjca6IhevyDBOqQCygKZqp45Xyrr2HZooS1LSE">\n<meta name="msvalidate.01" content="BA95135B22E369C003B007BEE5ECC2F2">\n' : ''}<link rel="icon" href="favicon-32.png" sizes="32x32" type="image/png">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<link rel="manifest" href="site.webmanifest">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Punc">
<meta property="og:locale" content="en_US">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${escapeHTML(socialTitle ?? title)}">
<meta property="og:description" content="${escapeHTML(description)}">
<meta property="og:image" content="${imageURL}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${escapeHTML(alt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHTML(socialTitle ?? title)}">
<meta name="twitter:description" content="${escapeHTML(description)}">
<meta name="twitter:image" content="${imageURL}">
<meta name="twitter:image:alt" content="${escapeHTML(alt)}">
<meta name="twitter:site" content="@joekarlsson1">
<meta name="twitter:creator" content="@joekarlsson1">
${jsonLD}<link rel="preload" href="fonts/anton-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="fonts/fraunces-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="styles.css?v=${version}">
<script defer src="analytics.js?v=${version}"></script>
</head>
<body${data}>
${crayonFilter}
<a class="skip" href="#main">Skip to the page</a>
<header class="site-header">
  <a class="wordmark" href="./">Punc</a>
  <nav aria-label="Site">${navHTML}</nav>
</header>
<main id="main">
${body}
${notFound ? '' : shareLinks(url, socialTitle ?? title)}
</main>
<footer class="site-footer">
  <nav class="footer-links" aria-label="Elsewhere">
    <a href="books/">Every book, A to Z</a>
    <a href="https://joekarlsson.com">joekarlsson.com</a>
    <a href="https://github.com/JoeKarlsson/punc">Source on GitHub</a>
  </nav>
  <p>Punc is an art project by Joe Karlsson. Shelf books and covers from Project Gutenberg; counts for books from 1930 on from the HathiTrust Research Center's Extracted Features (CC BY 4.0).</p>
</footer>
<script type="module" src="assets/${script}?v=${version}"></script>
</body>
</html>
`;
  // Pages in subfolders reach shared files through `root`; "./" is the shelf, and
  // "./x" is already relative to the page.
  const rooted = depth
    ? html.replace(/(href|src)="(?!https?:|#|data:|mailto:|\.\/[^"])([^"]*)"/g, (_, attr, target) => `${attr}="${root}${target === './' ? '' : target}"`)
    : html;
  await mkdir(join(OUT, path, '..'), { recursive: true });
  await writeFile(join(OUT, path), rooted);
}

// GitHub Pages lets browsers cache CSS and JS for 10 minutes. A content hash
// in the URL makes each deploy load the new files right away.
const assetHash = createHash('sha256');
for (const file of ['styles.css', 'analytics.js', 'assets/reader.js', 'assets/shelf.js', 'assets/page.js', 'assets/numbers-page.js', 'assets/analyze-worker.js']) assetHash.update(await readFile(join(OUT, file)));
const version = assetHash.digest('hex').slice(0, 10);

// <!--FIGURE:name|alt--> in a page becomes site/figures/<name>.svg inline, with its
// .phone.svg for narrow screens: animated figures from the joekarlsson.com write-up.
// Inline so they use the page's fonts; site/src/figures.ts plays each when Play is pressed.
const inlineFigures = async html => {
  for (const [marker, name, alt] of [...html.matchAll(/<!--FIGURE:([\w-]+)\|([^>]*)-->/g)]) {
    const svg = async file =>
      (await readFile(join(SITE, 'figures', file), 'utf8')).replace(/aria-label="[^"]*"/, `aria-label="${escapeHTML(alt)}"`);
    // A function, so $' or $& inside an SVG isn't read as a replacement pattern
    const figure = `<figure class="anim-figure"><div class="figure-wide">${await svg(`${name}.svg`)}</div><div class="figure-phone">${await svg(`${name}.phone.svg`)}</div><button type="button" class="button figure-play">Play</button></figure>`;
    html = html.replace(marker, () => figure);
  }
  return html;
};
const fragment = async name => inlineFigures(await readFile(join(SITE, 'pages', name), 'utf8'));

// The front page scanner's openings, cut by site/scripts/analyze-books.mjs.
const scannerOpenings = JSON.parse(await readFile(join(SITE, 'scanner-openings.json'), 'utf8')).map(({ slug, text }) => {
  const book = books.find(b => b.slug === slug);
  if (!book) throw new Error(`The scanner's opening book ${slug} isn't on the shelf`);
  return { slug, title: book.title, author: book.author, text };
});

const PICK_SIZE = 6;
// The front page's "Pick a book" row and the 404's "The most read" row
const pickCards = shelfOrder.slice(0, PICK_SIZE).map((book, i) => cardHTML(book, i)).join('\n');
const indexBody = (await fragment('index.html'))
  .replace('<!--SCANNEROPENINGS-->', () => JSON.stringify(scannerOpenings).replace(/</g, '\\u003c'))
  .replace('<!--SCANNERTEXT-->', () => escapeHTML(scannerOpenings[0].text))
  // Only the first page is in the HTML; site/src/shelf.ts draws the rest from the shelf files.
  .replace('<!--SHELF-->', shelfOrder.slice(0, SHELF_PAGE_SIZE).map((book, i) => cardHTML(book, i)).join('\n'))
  // A row of the most-read books under the headline, so a first visit sees books on its first screen
  // (2026-11-27: the shelf started below the fold and 10% of front-page visits opened a book).
  .replace('<!--PICK-->', () => pickCards)
  .replace('<!--BOOKCOUNT-->', fmt(books.length + modern.length))
  .replace('<!--GENRES-->', genres.map(g => `<option>${escapeHTML(g)}</option>`).join(''));
await writePage({
  path: 'index.html',
  nav: 'shelf',
  title: 'Punc: famous books as punctuation only, without words',
  socialTitle: 'Punc: what does a book look like without words?',
  description: `${fmt(books.length + modern.length)} books with every word taken out and only the punctuation left. Browse the shelf or bring your own text.`,
  body: indexBody,
  script: 'shelf.js',
  sources: ['site/pages/index.html'],
  structuredData: { ...WEBSITE, description: 'Famous books with every word taken out and only the punctuation left.', author: AUTHOR },
});

const readBody = await fragment('read.html');
await writePage({
  path: 'read.html',
  nav: 'read',
  title: 'Read your own · Punc',
  description: 'Open a plain text file or paste some text and see it as punctuation only. It never leaves your browser.',
  // The upload box shows without waiting for the script, h1 and all.
  body: readBody.replace('<!--POSTER-->', '').replace('<!--AUTHOR-->', '').replace('<section id="upload" class="upload" hidden>', '<section id="upload" class="upload">')
    // Its h1 is "Read your own"; site/src/reader.ts makes the title the h1 once a book is open.
    .replace('<h1 id="book-title" class="book-title"></h1>', '<h2 id="book-title" class="book-title"></h2>'),
  script: 'reader.js',
  sources: ['site/pages/read.html'],
  structuredData: {
    '@type': 'WebApplication',
    name: 'Punc: read your own',
    url: `${SITE_URL}read.html`,
    description: 'Open a plain text file or paste some text and see it as punctuation only. It never leaves your browser.',
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Any',
    isAccessibleForFree: true,
    isPartOf: WEBSITE,
    author: AUTHOR,
  },
});

// Each book's closest fingerprint on the shelf, named under its own.
const closest = N.twins(shelfNumbers);
const twinLine = book => {
  const { twin } = closest.get(book.slug);
  return `<p class="fp-caption fp-twin">Its punctuation twin, the closest fingerprint on the shelf: <a href="books/${twin.slug}/">${escapeHTML(twin.title)}</a>, ${escapeHTML(twin.author)}. <a href="numbers.html#twins">More twins</a></p>`;
};

// Can the marks name the author: each book of the authors with three or more
// works, held out and guessed. Shown on the numbers page and book pages.
const authors = N.authorsWithWorks(shelfNumbers, 3);
const authorTestPrint = b => authorTestPrints.get(b.slug);
const guesses = N.guessAuthors(authors, authorTestPrint);
// Every book with a named author gets a section on its author; "Various" and
// "Anonymous" aren't one.
const authorShelf = new Map(N.authorsWithWorks(shelfNumbers, 1).map(({ author, books: list }) => [author, list]));
const authorPrints = N.authorFingerprints(shelfNumbers);
const medians = N.shelfMedians(shelfNumbers);
const numbersBySlug = new Map(shelfNumbers.map(b => [b.slug, b]));
const authorSection = book => {
  const list = authorShelf.get(book.author);
  if (!list) return '';
  const numbers = numbersBySlug.get(book.slug);
  return N.bookAuthorHTML(numbers, list, guesses.find(g => g.book === numbers), authorPrints, medians);
};

const missingShareImages = [];
const monthYear = date => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
// A book that left the shelf says so under its head, in place of the twin and
// author sections, which compare it with the shelf it's no longer on. A book
// taken off for another reason than downloads carries its own first sentence (why).
const retiredNote = ({ left, why }) =>
  `<p class="retired-note"><span class="retired-tape">Off the shelf</span> ${why ?? `It dropped out of Gutenberg's most-read books in ${monthYear(left)}, so it isn't in the numbers.`} Its marks stay here.</p>`;
async function writeBookPage(book) {
  const left = book.left ?? null;
  const poster = book.cover
    ? `    <a class="book-poster poster" href="https://www.gutenberg.org/ebooks/${book.id}" target="_blank" rel="noopener noreferrer" aria-label="On Gutenberg: ${escapeHTML(book.title)} (opens in a new tab)"><img data-poster src="covers/${book.slug}.jpg" alt=""><span class="poster-source" aria-hidden="true">On Gutenberg</span></a>`
    : '';
  const shareImage = `share/${book.slug}.png`;
  if (!left && !existsSync(join(SITE, shareImage))) missingShareImages.push(book.slug);
  // Search results cut descriptions at about 160 characters; long titles lose
  // the last clause, then the author, then the end of the title.
  const removed = `${book.author}'s ${book.title}${book.published ? ` (${book.published})` : ''} with every word removed. ${fmt(book.marks)} punctuation marks are left`;
  const titleOnly = ' with every word removed.';
  const description = [`${removed}, about ${book.wps.toFixed(1)} words to a sentence.`, `${removed}.`, `${book.title}${titleOnly}`].find(d => d.length <= 160)
    ?? `${book.title.slice(0, 159 - titleOnly.length).replace(/\s+\S*$/, '')}…${titleOnly}`;
  await writePage({
    path: `books/${book.slug}/index.html`,
    depth: 2,
    title: bookPageTitle(book.title),
    socialTitle: `${book.title}, without words`,
    description,
    image: existsSync(join(SITE, shareImage)) ? shareImage : 'og.png',
    imageAlt: `${book.title} as a pink and black punk poster, with the share of each punctuation mark in the book`,
    structuredData: {
      '@type': 'WebPage',
      name: `${book.title}, without words`,
      url: `${SITE_URL}books/${book.slug}/`,
      description,
      isPartOf: WEBSITE,
      inLanguage: 'en',
      author: AUTHOR,
      ...(existsSync(join(SITE, shareImage)) ? { primaryImageOfPage: { '@type': 'ImageObject', url: SITE_URL + shareImage, width: 1200, height: 630 } } : {}),
      about: {
        '@type': 'Book',
        name: book.title,
        author: { '@type': 'Person', name: book.author },
        ...(book.published ? { datePublished: String(book.published) } : {}),
        sameAs: `https://www.gutenberg.org/ebooks/${book.id}`,
      },
    },
    lastmod: lastmodOfOwnData([`site/marks/${book.slug}.json.gz`, 'site/pages/read.html']),
    // The head is written in at build time, so search engines get a real h1
    // and nothing below it jumps when the script fills in the rest.
    body: readBody
      // Book pages have no upload box.
      .replace(/<section id="upload"[\s\S]*?<\/section>\n*/, '')
      .replace('<!--POSTER-->', poster)
      .replace('<!--AUTHOR-->', left ? retiredNote(book) : authorSection(book))
      .replace('<article id="book" class="book" hidden>', '<article id="book" class="book">')
      .replace('<h1 id="book-title" class="book-title"></h1>', `<h1 id="book-title" class="book-title${book.title.length > 40 || book.title.split(/[\s\-—]+/).some(w => w.length > 14) ? ' book-title-long' : ''}">${escapeHTML(book.title)}</h1>`)
      .replace('<p id="book-byline" class="book-byline"></p>', `<p id="book-byline" class="book-byline">${escapeHTML(book.byline)}</p>`)
      .replace('<dd id="stat-marks"></dd>', `<dd id="stat-marks">${fmt(book.marks)}</dd>`)
      .replace('<dd id="stat-wps"></dd>', `<dd id="stat-wps">${book.wps ? book.wps.toFixed(1) : 'n/a'}</dd>`)
      .replace('<dd id="stat-top" class="serif-mark"></dd>', `<dd id="stat-top" class="serif-mark">${escapeHTML(book.topMark)}</dd>`)
      .replace('<div id="through-book"></div>', `<div id="through-book">${book.throughBook}</div>`)
      .replace('<ol id="counts" class="counts"></ol>', `<ol id="counts" class="counts">${book.countsList}</ol>`)
      .replace('<div id="book-fingerprint" class="book-fingerprint"></div>', `<div id="book-fingerprint" class="book-fingerprint">${book.fingerprintLarge}<p class="fp-caption">Its punctuation fingerprint: each mark's share, on the same square-root scale as every book on the shelf, so small marks still show.</p>${left ? '' : twinLine(book)}</div>`),
    script: 'reader.js',
    dataset: { slug: book.slug, title: book.title, byline: book.byline },
  });
}
for (const book of books) await writeBookPage(book);
for (const book of retiredBooks) await writeBookPage(book);

// Modern book pages: counts only, so no reader.js (site/src/modern-page.ts).
// The modern shelf is novels, so it's set against the Gutenberg novels, not every book.
const novels = shelfNumbers.filter(b => b.genres.includes('Novels'));
const modernContext = { modernMedians: modernMedians(modernShelfNumbers), gutenbergMedians: N.shelfMedians(novels) };
const byAuthor = new Map();
for (const b of [...books.map(g => ({ slug: g.slug, title: g.title, author: g.author, year: g.publishedSort })), ...modern]) {
  byAuthor.set(b.author, [...(byAuthor.get(b.author) ?? []), b]);
}
for (const book of modern) {
  const otherBooks = byAuthor.get(book.author)
    .filter(b => b.slug !== book.slug)
    .sort((a, b) => (a.year ?? Infinity) - (b.year ?? Infinity));
  const numbers = modernNumbers(book);
  const said = `${book.author}'s ${book.title} (${book.year}): ${book.wps.toFixed(1)} words to a sentence and ${numbers.semicolon.toFixed(1)} semicolons per 1,000 words`;
  const description = [`${said}, counted from HathiTrust.`, `${said}.`, `The punctuation of ${book.title}, counted from HathiTrust.`].find(d => d.length <= 160)
    ?? `The punctuation of ${book.title.slice(0, 120).replace(/\s+\S*$/, '')}…`;
  await writePage({
    path: `books/${book.slug}/index.html`,
    depth: 2,
    // With the year: some modern titles are an older book's too (Endymion, Keats and Dan Simmons).
    title: bookPageTitle(`${book.title} (${book.year})`),
    socialTitle: `The punctuation of ${book.title}`,
    description,
    structuredData: {
      '@type': 'WebPage',
      name: `The punctuation of ${book.title}`,
      url: `${SITE_URL}books/${book.slug}/`,
      description,
      isPartOf: WEBSITE,
      inLanguage: 'en',
      author: AUTHOR,
      about: { '@type': 'Book', name: book.title, author: { '@type': 'Person', name: book.author }, datePublished: String(book.year) },
    },
    lastmod: lastmodOfOwnData(['site/modern.json']),
    body: modernPageHTML(book, { ...modernContext, otherBooks }),
    script: 'page.js',
  });
}

// Label the two books at each extreme and the four most read; the rest are
// hover-only, or the middle of the map turns into a pile of text.
const mapLabels = [
  ...[...books].sort((a, b) => b.pausesPerStop - a.pausesPerStop).slice(0, 2),
  ...[...books].sort((a, b) => b.loudness - a.loudness).slice(0, 2),
  ...byRank.slice(0, 4),
].map(b => b.slug);

// The numbers page. The measures and charts are in site/src/numbers.ts.
const percentOf = (n, total) => `${Math.round((n / total) * 100)}%`;
const timelineMetrics = ['semicolon', 'comma', 'wps', 'question', 'exclaim', 'dialogue'];
// The measures HathiTrust's counts get right (exclamation marks only roughly).
const MODERN_TIMELINE_METRICS = ['semicolon', 'comma', 'wps', 'question'];
// Novels alone beside every book: the early spans are mostly philosophy and
// history, so a change across the whole shelf can be a change in its mix.
const timelines = timelineMetrics
  .map(key => `      <figure class="chart">
        <figcaption><strong>${N.metric(key).label}</strong>: ${escapeHTML(N.trendSentence(shelfNumbers, key))}. Novels alone: ${escapeHTML(N.trendSentence(novels, key, false))}${key === 'wps' ? '. Dotted: counting ; and : as stops too' : ''}</figcaption>
        ${N.timelineSVG(shelfNumbers, key, genres, MODERN_TIMELINE_METRICS.includes(key) ? modernShelfNumbers : [])}
        <p class="map-tip" hidden></p>
      </figure>`)
  .join('\n');

const shelfAverage = N.averageShares(shelfNumbers.map(b => b.shares));
const genrePrints = genres
  .map(genre => {
    const inGenre = shelfNumbers.filter(b => b.genres.includes(genre));
    return `      <li><h3 class="genre-name">${escapeHTML(genre)}</h3><p class="genre-count">${inGenre.length} books</p>${fingerprintDiffHTML(N.averageShares(inGenre.map(b => b.shares)), shelfAverage)}</li>`;
  })
  .join('\n');

const typical = N.typicalDistance(shelfNumbers);
const hits = guesses.filter(g => g.guessed === g.book.author).length;
// The same test on the marks as printed, for the note on editions.
const printedHits = N.guessAuthors(authors).filter(g => g.guessed === g.book.author).length;
// The author list, and the first author shown in full until another is
// picked; the browser draws the rest, and every career chart.
const guessedBySlug = new Map(guesses.map(g => [g.book.slug, g.guessed]));
const authorPicks = authors
  .map(({ author, books: list }) => `          ${N.authorPickHTML(author, list, guessedBySlug, N.authorSpread(list, typical))}`)
  .join('\n');
// The career chart sits under the author's fingerprint; the browser moves it
// into each author it shows.
const careerFigure = `<figure id="author-career" class="chart career">
            <figcaption><strong>Over a career</strong>: their books in the order they came out (pink), against the median of the shelf's books from within 15 years of each one (dashed). Every author's chart shares one scale.</figcaption>
            <div class="shelf-controls numbers-controls">
              <label>Measure
                <select id="career-pick">
${N.METRICS.map(({ key, label }) => `                  <option value="${key}">${label}</option>`).join('\n')}
                </select>
              </label>
            </div>
            <div class="career-chart"></div>
            <p id="career-none" class="chart-key" hidden>Too few dated books for a career: it takes four from 1600 on, at least eight years apart.</p>
            <p class="map-tip" hidden></p>
          </figure>`;
const firstAuthor = authors[0];
const firstAuthorDetail = N.authorDetailHTML(firstAuthor.author, firstAuthor.books, guessedBySlug, Math.round(N.authorSpread(firstAuthor.books, typical)), careerFigure, modernShelfNumbers.filter(b => b.author === firstAuthor.author));

// Compare: every author with two or more books, then every book. The books
// are added in the browser, from numbers-columns.json.
const compareAuthors = N.authorsWithWorks(shelfNumbers, 2);
const compareOptions = compareAuthors.map(({ author }) => `        <option value="${escapeHTML(author)}">`).join('\n');
const authorBooks = name => compareAuthors.find(a => a.author === name).books;
const compareDefault = N.compareHTML(N.authorProfile('Jane Austen', authorBooks('Jane Austen')), N.authorProfile('Charles Dickens', authorBooks('Charles Dickens')));

const twinPairs = N.surprisingTwins(shelfNumbers);
const twinItems = twinPairs
  .map(pair => `      <li class="twin">${pair
    .map(b => `<div class="twin-book"><a class="twin-title" href="books/${b.slug}/">${escapeHTML(b.title)}</a><p class="twin-detail">${escapeHTML(b.author)}, ${escapeHTML(N.yearText(b))}</p>${fingerprintHTML(b.shares, 'fingerprint fingerprint-large')}</div>`)
    .join('')}</li>`)
  .join('\n');

// Each mark's row averaged over the books that use that mark.
const nextGrid = Array.from({ length: 10 }, (_, row) => {
  const rows = nextMarkGrids.map(g => g[row]).filter(r => r.some(v => v > 0));
  return Array.from({ length: 10 }, (_, col) => rows.reduce((s, r) => s + r[col], 0) / Math.max(rows.length, 1));
});
const clusterItems = [...clusters]
  .sort((a, b) => b[1].count - a[1].count)
  .slice(0, 12)
  .map(([cluster, { count, books: inBooks }]) => `      <li><span class="cluster-marks">${escapeHTML(cluster)}</span><span class="cluster-count">${fmt(count)} times, in ${inBooks} books</span></li>`)
  .join('\n');

// Prose fiction only: dictionaries, rosters, chess notation, textbooks and plays
// top the lists otherwise. Children's alone takes in schoolbooks, and a fiction
// genre on a play or a history of name lists doesn't make it running prose.
const FICTION = ['Novels', 'Short stories', 'Romance', 'Adventure', 'Science fiction and fantasy', 'Horror and gothic', 'Mystery and crime'];
const NOT_PROSE = ['Plays', 'Poetry', 'History and lives'];
const recordBooks = shelfNumbers.filter(b => b.words >= 2000 && b.genres.some(g => FICTION.includes(g)) && !b.genres.some(g => NOT_PROSE.includes(g)));
// Modern books hold only the records their counts get right (MODERN_TIMELINE_METRICS):
// not exclamation marks or colons (rough), dialogue (it needs the text),
// dashes (a fifth high) or all marks (only the ten tracked ones).
const modernSlugs = new Set(modern.map(b => b.slug));
const coverSlugs = new Set(catalog.filter(b => b.cover).map(b => b.slug));
const recordList = [
  ['Most semicolons', 'semicolon', -1],
  ['Most colons', 'colon', -1],
  ['Most commas', 'comma', -1],
  ['Most exclamation marks', 'exclaim', -1],
  ['Most question marks', 'question', -1],
  ['Longest sentences', 'wps', -1],
  ['Shortest sentences', 'wps', 1],
  ['Most dialogue', 'dialogue', -1],
  ['Most marks', 'marks', -1],
  ['Fewest marks', 'marks', 1],
];
const records = recordList
  .map(([heading, key, order]) => {
    // One book per author, or the volumes of one collected works fill a list.
    const candidates = MODERN_TIMELINE_METRICS.includes(key) ? [...recordBooks, ...modernShelfNumbers] : recordBooks;
    const top = [...candidates].sort((a, b) => order * (a[key] - b[key])).filter((b, i, all) => all.findIndex(o => o.author === b.author) === i).slice(0, 3);
    const [first, ...rest] = top;
    const from = b => (modernSlugs.has(b.slug) ? ' (counted from HathiTrust)' : '');
    const cover = coverSlugs.has(first.slug) ? `<img data-poster src="covers/${first.slug}.jpg" alt="" loading="lazy" decoding="async">` : typeCoverHTML(first);
    return `      <div class="record"><h3 class="record-name">${heading}</h3>
        <a class="record-top" href="books/${first.slug}/"><span class="record-cover poster">${cover}</span><span class="record-title">${escapeHTML(first.title)}</span></a>
        <p class="record-who">${escapeHTML(first.author)}</p><p class="record-value">${escapeHTML(N.describeValue(key, first[key]))}${from(first)}</p>
        <ol class="record-rest" start="2">${rest.map(b => `<li><a href="books/${b.slug}/">${escapeHTML(b.title)}</a>, ${escapeHTML(b.author)}: ${escapeHTML(N.formatValue(key, b[key]))}${from(b)}</li>`).join('')}</ol></div>`;
  })
  .join('\n');

// The findings the page leads with.
const shrink = N.shrinkingSentence(shelfNumbers);
const withoutMarks = N.hitRateWithout(authors, authorTestPrint)
  .map(r => (r.mark === '"' ? { ...r, name: 'quote marks' } : r))
  .sort((a, b) => a.rate - b.rate);
const genreMedian = (genre, key) => N.median(shelfNumbers.filter(b => b.genres.includes(genre)).map(b => b[key]));
const genresBy = key => [...genres].sort((a, b) => genreMedian(a, key) - genreMedian(b, key));
const mostDialogue = genresBy('dialogue').at(-1);
const [quietest, nextQuietest] = genresBy('exclaim');
const genreFinding = `${mostDialogue} has the most dialogue, ${N.formatValue('dialogue', genreMedian(mostDialogue, 'dialogue'))} of its words inside quotation marks. The quietest are ${quietest} (${N.formatValue('exclaim', genreMedian(quietest, 'exclaim'))} exclamation marks per 1,000 words) and ${nextQuietest} (${N.formatValue('exclaim', genreMedian(nextQuietest, 'exclaim'))}).`;
const [twinA, twinB] = twinPairs[0];
const percent = rate => `${Math.round(rate * 100)}%`;

// The six tiles at the top of the page.
const semiEnds = N.trendEnds(shelfNumbers, 'semicolon');
const twinSpan = Math.abs(twinA.year - twinB.year);
const tiles = {
  semiFrom: N.formatValue('semicolon', semiEnds.first.value),
  semiTo: N.formatValue('semicolon', semiEnds.last.value),
  semiFirstSpan: N.spanText(semiEnds.first),
  semiLastSpan: N.spanText(semiEnds.last),
  dialogueGenre: escapeHTML(mostDialogue.toLowerCase()),
  dialogueShare: N.formatValue('dialogue', genreMedian(mostDialogue, 'dialogue')),
  // Rounded to the century once the gap is that wide: the oldest years are approximate.
  twinYears: fmt(twinSpan >= 200 ? Math.round(twinSpan / 100) * 100 : twinSpan),
  twinTitles: `${escapeHTML(twinA.title)} and ${escapeHTML(twinB.title)}`,
};

const fetchedText = new Date(`${fetched}T12:00:00Z`).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
const fill = {
  books: fmt(books.length),
  modernBooks: fmt(modern.length),
  firstSpan: N.spanText(shrink.first),
  lastSpan: N.spanText(shrink.last),
  sentenceFrom: N.formatValue('wps', shrink.sentence[0]),
  sentenceTo: N.formatValue('wps', shrink.sentence[1]),
  clauseTo: N.formatValue('wps', shrink.clause[1]),
  punctuationShare: percent(shrink.punctuationShare),
  genreFinding: escapeHTML(genreFinding),
  withoutLow: percent(withoutMarks[0].rate),
  withoutHigh: percent(withoutMarks.at(-1).rate),
  markMost: withoutMarks[0].name,
  markLeast: withoutMarks.at(-1).name,
  ancient: shelfNumbers.filter(b => b.year !== null && b.year < N.TIMELINE_FROM).length,
  authors: authors.length,
  hits,
  printedHits,
  guessed: guesses.length,
  hitRate: percentOf(hits, guesses.length),
  // One decimal: it's under 1%.
  chance: `${(100 / authors.length).toFixed(1)}%`,
  topAuthor: escapeHTML(authors[0].author),
  topAuthorRate: `${((authors[0].books.length / guesses.length) * 100).toFixed(1)}%`,
  timelineBooks: fmt(shelfNumbers.filter(b => b.year !== null && b.year >= N.TIMELINE_FROM && b.year < N.TIMELINE_TO).length),
  undated: fmt(shelfNumbers.filter(b => b.year === null).length),
  fetched: fetchedText,
  ...tiles,
};
const numbersBody = (await fragment('numbers.html'))
  .replace(/\{\{(\w+)\}\}/g, (_, name) => {
    if (!(name in fill)) throw new Error(`numbers.html has no value for {{${name}}}`);
    return String(fill[name]);
  })
  .replace('<!--GENREOPTIONS-->', genres.map(g => `          <option>${escapeHTML(g)}</option>`).join('\n'))
  .replace('<!--TIMELINES-->', timelines)
  .replace('<!--GENREPRINTS-->', genrePrints)
  .replace('<!--AUTHORPICKS-->', authorPicks)
  .replace('<!--AUTHORDETAIL-->', firstAuthorDetail)
  .replace('<!--COMPAREOPTIONS-->', compareOptions)
  .replace('<!--COMPARE-->', compareDefault)
  .replace('<!--TWINS-->', twinItems)
  .replace('<!--NEXTGRID-->', N.nextMarkTableHTML(nextGrid))
  .replace('<!--CLUSTERS-->', clusterItems)
  .replace('<!--RECORDS-->', records)
  // The map is drawn in the browser from numbers.json, with these labelled.
  .replace('<!--MAPLABELS-->', mapLabels.join(' '))
  .replace('<!--TABLEHEAD-->', N.TABLE_METRICS.map(key => `<th scope="col">${N.metric(key).label}</th>`).join(''));
const numbersSources = ['site/pages/numbers.html', 'site/figures'];
await writePage({
  path: 'numbers.html',
  nav: 'numbers',
  title: 'Punc: the punctuation of famous books, by the numbers',
  description: `Punc took the words out of ${fmt(books.length)} books. Semicolons nearly vanished, sentences got shorter, and the marks alone name the author ${percentOf(hits, guesses.length)} of the time.`,
  body: numbersBody,
  script: 'numbers-page.js',
  sources: numbersSources,
  structuredData: {
    '@type': 'Dataset',
    name: 'Punc: the punctuation of famous books',
    description: `Punctuation counts for the ${fmt(books.length)} most downloaded Project Gutenberg books with a plain text: each mark's share, semicolons, commas, colons, dashes, question and exclamation marks per 1,000 words, words per sentence and the share of words in dialogue.`,
    url: `${SITE_URL}numbers.html`,
    creator: AUTHOR,
    isBasedOn: { '@type': 'WebSite', name: 'Project Gutenberg', url: 'https://www.gutenberg.org/' },
    dateModified: lastmodFor(numbersSources),
    distribution: { '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: `${SITE_URL}numbers.json` },
  },
});

// A page that only forwards to where its content lives now, kept out of search.
const forwardingPage = ({ target, canonical, title, body }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta http-equiv="refresh" content="0; url=${target}">
<meta name="robots" content="noindex">
<link rel="canonical" href="${SITE_URL}${canonical}">
<title>${title} · Punc</title>
</head>
<body>
<p>${body}</p>
</body>
</html>
`;

// The map moved to the numbers page; old links land on it there.
await writeFile(
  join(OUT, 'map.html'),
  forwardingPage({ target: 'numbers.html#map', canonical: 'numbers.html', title: 'The map', body: 'The map has moved to <a href="numbers.html#map">the numbers page</a>.' })
);

// GitHub Pages answers /about from about.html but 404s /about/, which an AI assistant asked for (Plausible, 2026-12).
await mkdir(join(OUT, 'about'), { recursive: true });
await writeFile(
  join(OUT, 'about', 'index.html'),
  forwardingPage({ target: '/about.html', canonical: 'about.html', title: 'About', body: 'This page is at <a href="/about.html">/about.html</a>.' })
);

// Old book addresses that forward to a page: other editions REPEAT_EDITIONS folded
// into one on the shelf, and books whose slug changed (site/scripts/fetch-books.mjs
// adds those). Google still asks for the old pages.
const redirects = JSON.parse(await readFile(join(SITE, 'redirects.json'), 'utf8'));
const shelfSlugs = new Set(catalog.map(b => b.slug));
const retiredSlugs = new Set(retired.map(b => b.slug));
for (const slug of retiredSlugs) {
  if (shelfSlugs.has(slug) || modernSlugs.has(slug) || slug in redirects) throw new Error(`site/retired.json: ${slug} is also on the shelf or a redirect`);
}
for (const [from, to] of Object.entries(redirects)) {
  if (shelfSlugs.has(from) || modernSlugs.has(from) || !(shelfSlugs.has(to) || retiredSlugs.has(to))) throw new Error(`site/redirects.json: ${from} -> ${to} needs ${from} without a page of its own and ${to} with one`);
  const target = `/books/${to}/`;
  await mkdir(join(OUT, 'books', from), { recursive: true });
  await writeFile(
    join(OUT, 'books', from, 'index.html'),
    forwardingPage({ target, canonical: `books/${to}/`, title: 'Moved', body: `This edition is on the shelf as <a href="${target}">another edition</a>.` })
  );
}

await writePage({
  path: 'about.html',
  nav: 'about',
  title: 'About Punc: how it strips books to punctuation',
  description: 'The artist statement behind Punc, how it works, and where the books come from.',
  body: await fragment('about.html'),
  script: 'page.js',
  sources: ['site/pages/about.html', 'site/figures'],
  structuredData: {
    '@type': 'AboutPage',
    name: 'About Punc',
    url: `${SITE_URL}about.html`,
    description: 'The artist statement behind Punc, how it works, and where the books come from.',
    about: WEBSITE,
    author: AUTHOR,
  },
});

await writePage({
  path: 'books/index.html',
  depth: 1,
  title: 'Every book on the shelf, A to Z · Punc',
  description: `All ${fmt(books.length + modern.length)} books on Punc's shelf by title, each a link to its punctuation with every word taken out.`,
  body: `<article class="az">
  <h1 class="page-title">Every book, A to Z</h1>
  <p class="lede">All ${fmt(books.length + modern.length)} books on the shelf, filed by title without "The", "A" or "An": ${fmt(books.length)} from Project Gutenberg, which open as punctuation only, and ${fmt(modern.length)} novels from 1930 on, counted from HathiTrust.</p>
${booksIndexHTML([...books, ...modern], './')}
</article>`,
  script: 'page.js',
  structuredData: {
    '@type': 'CollectionPage',
    name: 'Every book on the shelf, A to Z',
    url: `${SITE_URL}books/`,
    description: `All ${fmt(books.length + modern.length)} books on Punc's shelf by title.`,
    isPartOf: WEBSITE,
    author: AUTHOR,
    // The count, not every entry: the page lists thousands of books, each marked up on its own page.
    mainEntity: { '@type': 'ItemList', numberOfItems: books.length + modern.length, itemListOrder: 'https://schema.org/ItemListOrderAscending' },
  },
});

const TRACKED_ORDER = TRACKED_MARKS.map(({ mark, name }) => `${mark} (${name})`).join(', ');
// For AI tools that read llms.txt: what the site is and where its data lives.
await writeFile(
  join(OUT, 'llms.txt'),
  `# Punc

> Punc takes every word out of a book and leaves only the punctuation, in the order it was written. The shelf holds the ${fmt(books.length)} most downloaded Project Gutenberg books that have a plain text, fetched ${fetchedText}. It's an art project by Joe Karlsson.

Punc counts every punctuation mark left after the letters and numbers are removed. Curly quotes and long dashes count as their plain ASCII marks. Words are counted only to give rates: most measures are marks per 1,000 words.

## Pages

- [The numbers](${SITE_URL}numbers.html): what the marks show across the shelf, over time, by genre and by author
- [Every book, A to Z](${SITE_URL}books/): a page per book with its mark counts, its punctuation fingerprint and how its marks change through the book
- Modern books: ${fmt(modern.length)} novels first published 1930 on, from HathiTrust's page-by-page token counts (the HathiTrust Research Center's Extracted Features, CC BY 4.0), not the text. Their pages give each mark's count and share and words per sentence; dashes run about a fifth high
- [About](${SITE_URL}about.html): the artist statement and how Punc works
- [Read your own](${SITE_URL}read.html): any text as punctuation only, in the browser

## Data

- [numbers.json](${SITE_URL}numbers.json): one object per book. slug, title, author, year (first published, or null), yearLabel (the year as shown), genres, rank (Gutenberg download rank), words; shares: each mark's share of all marks, in the order ${TRACKED_ORDER}; pausesPerStop: commas, semicolons, colons and dashes per sentence ending; loudness: the share of marks that are ? or !; ${N.METRICS.map(({ key, unit }) => `${key}: ${key === 'dialogue' ? 'the share, 0 to 1, of the words inside quotation marks' : unit}`).join('; ')}.
`
);

await writePage({
  path: '404.html',
  nav: null,
  title: 'Not on the shelf · Punc',
  description: 'There is no page at this address.',
  // The most read books, so a dead link still lands next to a book (option A, DECISIONS.md 2026-12-04)
  body: `<article class="about">
  <h1 class="page-title">Not on the shelf</h1>
  <p>There's no page at this address. Try one of the most read books instead, or <a href="read.html">read your own</a>.</p>
  <p id="closest-page" hidden></p>
</article>
<section class="pick pick-404" aria-labelledby="pick-heading">
  <div class="pick-head">
    <h2 id="pick-heading" class="section-title">The most read</h2>
    <a class="pick-all" href="./#shelf-heading">All ${fmt(books.length + modern.length)} books</a>
  </div>
  <ul class="shelf pick-shelf">
${pickCards}
  </ul>
</section>`,
  script: 'page.js',
  notFound: true,
});

// Site pages first, then books in the shelf's "most read" order, so a crawler that
// stops partway has the best-known books (Gutenberg and modern alike).
// Books off the shelf go last.
const shelfRank = new Map([...shelfOrder, ...retired].map((book, i) => [`${SITE_URL}books/${book.slug}/`, i]));
sitemapURLs.sort((a, b) => (shelfRank.get(a.url) ?? -1) - (shelfRank.get(b.url) ?? -1));

// Every book address the site has ever published still answers: with its page,
// a retired page or a redirect. site/published.txt only grows
// (site/scripts/fetch-books.mjs and import-modern.mjs add to it).
const published = (await readFile(join(SITE, 'published.txt'), 'utf8')).split('\n').filter(Boolean);
const publishedSet = new Set(published);
const lost = published.filter(slug => !existsSync(join(OUT, 'books', slug, 'index.html')));
if (lost.length) throw new Error(`site/published.txt: ${lost.length} published book addresses have no page or redirect any more: ${lost.slice(0, 10).join(', ')}. Keep the book in site/retired.json or add it to site/redirects.json.`);
const unlisted = (await readdir(join(OUT, 'books'))).filter(slug => existsSync(join(OUT, 'books', slug, 'index.html')) && !publishedSet.has(slug));
if (unlisted.length) throw new Error(`site/published.txt is missing ${unlisted.length} book pages: ${unlisted.slice(0, 10).join(', ')}. Add them (fetch-books.mjs and import-modern.mjs do).`);

// robots.txt and .well-known/security.txt come from site/static: the site has its own
// domain, so GitHub Pages serves them at the root.
await writeFile(
  join(OUT, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapURLs.map(({ url, lastmod }) => `  <url><loc>${url}</loc><lastmod>${lastmod}</lastmod></url>`).join('\n')}\n</urlset>\n`
);

if (missingShareImages.length) {
  console.warn(`No share card for ${missingShareImages.join(', ')}; those pages share og.png. Run node site/scripts/make-images.mjs after this build.`);
}
console.log(`Built ${books.length} books and ${modern.length} modern books into ${OUT}/`);
