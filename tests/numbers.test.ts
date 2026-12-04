import {
  authorTestShares,
  authorsWithWorks,
  countDashes,
  dialogueShare,
  fingerprintDistance,
  guessAuthors,
  hitRateWithout,
  nextMarkShares,
  shrinkingSentence,
  touchingClusters,
  trend,
  type BookNumbers,
} from '../site/src/numbers';
import { TRACKED_MARKS } from '../site/src/patterns';

const book = (over: Partial<BookNumbers>): BookNumbers =>
  ({ slug: 's', title: 'T', author: 'A', year: null, yearLabel: null, genres: [], rank: null, words: 0, shares: TRACKED_MARKS.map(() => 0.1), semicolon: 0, comma: 0, colon: 0, dash: 0, exclaim: 0, question: 0, marks: 0, wps: 0, dialogue: 0, ...over }) as BookNumbers;

describe('numbers page measures', () => {
  test('countDashes counts a run once and leaves out rules', () => {
    expect(countDashes('well-known -- then - and ---- and ------------')).toBe(3);
  });

  test('dialogueShare counts words inside double quotes, closing at the paragraph end', () => {
    expect(dialogueShare('"Come here," she said. "Now."')).toBeCloseTo(3 / 5);
    // An unclosed quote stops at the paragraph break
    expect(dialogueShare('"One two\n\nthree four')).toBeCloseTo(2 / 4);
  });

  test('dialogueShare tells single quotes from apostrophes', () => {
    // Two quotes open with single marks; "boys'" and "don't" are apostrophes
    const text = "'I don't know,' he said. 'Ask the boys' mother.'";
    // 7 of its 9 words are quoted
    expect(dialogueShare(text)).toBeCloseTo(7 / 9);
    expect(dialogueShare('')).toBe(0);
  });

  test('touchingClusters finds marks with nothing between them, not rules', () => {
    const clusters = touchingClusters('"Stop!" he said. "Why?" ---- (yes),');
    expect(Object.fromEntries(clusters)).toEqual({ '!"': 1, '?"': 1, '),': 1 });
  });

  test('nextMarkShares gives each mark the share of each mark after it', () => {
    const grid = nextMarkShares([...',.,,.']);
    const at = (m: string) => TRACKED_MARKS.findIndex(t => t.mark === m);
    expect(grid[at(',')]![at('.')]).toBeCloseTo(2 / 3);
    expect(grid[at(',')]![at(',')]).toBeCloseTo(1 / 3);
    expect(grid[at(';')]!.every(v => v === 0)).toBe(true);
  });

  test('fingerprintDistance runs from 0 (same) to 1 (nothing shared)', () => {
    expect(fingerprintDistance([0.5, 0.5], [0.5, 0.5])).toBe(0);
    expect(fingerprintDistance([1, 0], [0, 1])).toBeCloseTo(1);
  });

  test('trend takes the median of each span with enough books', () => {
    const books = [1800, 1801, 1802, 1830].map((year, i) => book({ year, semicolon: i }));
    expect(trend(books, 'semicolon', 1800, 1850, 25, 3)).toEqual([{ from: 1800, to: 1825, books: 3, value: 1 }]);
  });

  test('shrinkingSentence splits the fall in sentence length into punctuation and real shortening', () => {
    // Early books: 30 words a sentence (33.3 stops per 1,000 words), and 50
    // semicolons and colons on top make clauses of 1000 / 83.3 = 12 words.
    // Late books: 12 words a sentence and no semicolons, so the clause stays 12.
    const early = Array.from({ length: 20 }, () => book({ year: 1780, wps: 30, semicolon: 40, colon: 10 }));
    const late = Array.from({ length: 20 }, () => book({ year: 1950, wps: 12 }));
    const shrink = shrinkingSentence([...early, ...late]);
    expect(shrink.sentence).toEqual([30, 12]);
    expect(shrink.clause[0]).toBeCloseTo(12);
    expect(shrink.punctuationShare).toBeCloseTo(1);
  });

  test('hitRateWithout reruns the author test with each mark left out', () => {
    // Two authors told apart only by commas and periods
    const shares = (comma: number) => TRACKED_MARKS.map(({ mark }) => (mark === ',' ? comma : mark === '.' ? 1 - comma : 0));
    const authors = ['A', 'B'].map((author, i) => ({ author, books: [0, 1, 2].map(n => book({ author, slug: `${author}${n}`, shares: shares(i ? 0.8 : 0.2) })) }));
    const rates = Object.fromEntries(hitRateWithout(authors).map(r => [r.mark, r.rate]));
    // Without the comma every book is all periods, and the guess can't tell them apart
    expect(rates[',']).toBe(0.5);
    // A mark no fingerprint holds, like the apostrophe in the author test's, has nothing to leave out
    expect(Object.keys(rates)).toEqual([',', '.']);
  });

  test("the author test's fingerprint counts both quote marks as one and a run of hyphens as one dash", () => {
    // Two marks of each quote style, and one dash printed as --
    const shares = authorTestShares([',', '"', '"', "'", "'", '-', '-'], 1);
    const share = (mark: string) => shares[TRACKED_MARKS.findIndex(m => m.mark === mark)];
    expect(share('"')).toBeCloseTo(4 / 6);
    expect(share("'")).toBe(0);
    expect(share('-')).toBeCloseTo(1 / 6);
    expect(share(',')).toBeCloseTo(1 / 6);
  });

  test('authors need enough different works, volumes of one work counting once', () => {
    const books = [
      book({ author: 'Henry', title: 'Voyages, Vol. 1' }),
      book({ author: 'Henry', title: 'Voyages, Vol. 2' }),
      book({ author: 'Austen', title: 'Emma' }),
      book({ author: 'Austen', title: 'Persuasion' }),
      book({ author: 'Various', title: 'One' }),
      book({ author: 'Various', title: 'Two' }),
    ];
    expect(authorsWithWorks(books, 2).map(a => a.author)).toEqual(['Austen']);
  });

  test('guessAuthors names the author whose other books are closest', () => {
    const comma = TRACKED_MARKS.map((_, i) => (i === 0 ? 0.9 : 0.1 / 9));
    const period = TRACKED_MARKS.map((_, i) => (i === 1 ? 0.9 : 0.1 / 9));
    const authors = [
      { author: 'Commas', books: [book({ author: 'Commas', shares: comma }), book({ author: 'Commas', shares: comma })] },
      { author: 'Periods', books: [book({ author: 'Periods', shares: period }), book({ author: 'Periods', shares: period })] },
    ];
    expect(guessAuthors(authors).every(g => g.guessed === g.book.author)).toBe(true);
  });
});
