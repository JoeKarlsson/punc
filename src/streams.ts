import { Transform } from 'stream';
import { StringDecoder } from 'string_decoder';
import through2 from 'through2';
import { PunctuationCount } from './types';
import { countWords } from './text';

// Transform stream to remove and replace text
export function removeAndReplace(
  regex: RegExp,
  replace: string,
  dest?: (chunk: string) => void
): Transform {
  return through2.obj(function (
    chunk: Buffer | string,
    _: unknown,
    callback: (error: Error | null, data?: string) => void
  ) {
    const chunkStr = typeof chunk === 'string' ? chunk : chunk.toString();
    const result = chunkStr.replace(regex, replace);
    if (dest) dest(result);
    callback(null, result);
  });
}

// Transform stream that applies a text function to every chunk
export function mapText(fn: (text: string) => string): Transform {
  return through2.obj(function (
    chunk: Buffer | string,
    _: unknown,
    callback: (error: Error | null, data?: string) => void
  ) {
    callback(null, fn(typeof chunk === 'string' ? chunk : chunk.toString()));
  });
}

// Transform stream to find words per sentence across the whole stream.
// Reports once, at the end: 0 for no text, Infinity for words with no
// sentence ending, otherwise words over sentence-ending runs (as in
// wordsPerSentence). A word or run of marks cut off at the end of a chunk is
// held back and counted with the next one, so chunk size doesn't change it.
export function findWordsPerSentence(
  changeCount: (count: number) => void
): Transform {
  let words = 0;
  let sentenceEnds = 0;
  let carry = '';
  const tally = (text: string) => {
    words += countWords(text);
    sentenceEnds += text.match(/[.?!]+/g)?.length ?? 0;
  };
  return through2.obj(
    function (
      chunk: Buffer | string,
      _: unknown,
      callback: (error: Error | null, data?: string) => void
    ) {
      const chunkStr = typeof chunk === 'string' ? chunk : chunk.toString();
      const text = carry + chunkStr;
      carry = text.match(/[^\s]+$/)?.[0] ?? '';
      tally(text.slice(0, text.length - carry.length));
      callback(null, chunkStr);
    },
    function (callback: () => void) {
      tally(carry);
      changeCount(sentenceEnds > 0 ? words / sentenceEnds : words > 0 ? Infinity : 0);
      callback();
    }
  );
}

// Transform stream to find and count punctuation. Counts add to the values
// already in `map` (validateOptions makes every one a number). `dest` gets the
// single marks in reading order, then the runs. A run of marks (or half of a
// character) cut off at the end of a chunk is held back and counted with the
// next one, so chunk size doesn't change the counts.
export function findAndCount(map: PunctuationCount, dest: string[]): Transform {
  // Runs like "!!!" count as their own mark as well as three "!"s.
  const runs: string[] = [];
  const decoder = new StringDecoder('utf8');
  let carry = '';

  const tally = (text: string) => {
    for (const run of text.match(/!!!+|\?\?\?+|\.\.\.+|---+/g) ?? []) {
      const key = run.slice(0, 3) as keyof PunctuationCount;
      if (!(key in map)) continue;
      map[key]++;
      runs.push(run);
    }
    // Array.from splits by code point, so marks outside the BMP stay whole.
    for (const character of Array.from(text)) {
      if (character in map) {
        map[character as keyof PunctuationCount]++;
        dest.push(character);
      }
    }
  };

  return through2.obj(
    function (
      chunk: Buffer | string,
      _: unknown,
      callback: (error: Error | null, data?: string) => void
    ) {
      const chunkStr = typeof chunk === 'string' ? chunk : decoder.write(chunk);
      const text = carry + chunkStr;
      carry = text.match(/(?:([!?.-])\1*|[\uD800-\uDBFF])$/)?.[0] ?? '';
      tally(text.slice(0, text.length - carry.length));
      callback(null, chunkStr);
    },
    function (callback: () => void) {
      tally(carry + decoder.end());
      dest.push(...runs);
      callback();
    }
  );
}
