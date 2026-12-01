import { createReadStream } from 'fs';
import { pipeline } from 'stream/promises';
import { PuncOptions, PuncResult } from './types';
import { validateOptions } from './validation';
import {
  removeAndReplace,
  findAndCount,
  findWordsPerSentence,
  mapText,
} from './streams';
import { foldTypography } from './text';

export async function punc(
  filePath: string,
  options?: PuncOptions | string
): Promise<PuncResult> {
  const validatedOptions = validateOptions(filePath, options);
  const punctuationStore: string[] = [];
  let wordsPerSentence = 0;
  let spaced = '';

  await pipeline(
    createReadStream(filePath, { encoding: validatedOptions.encoding }),
    mapText(foldTypography),
    removeAndReplace(/[\r\n]/g, ' '),
    removeAndReplace(/[\s]+/g, ' '),
    findAndCount(validatedOptions.mapping!, punctuationStore),
    findWordsPerSentence(count => {
      wordsPerSentence = count;
    }),
    removeAndReplace(/[a-zA-Z\d]+/g, ' ', chunk => {
      spaced += chunk;
    })
  );

  return {
    body: punctuationStore.join(''),
    count: validatedOptions.mapping!,
    wordsPerSentence,
    spaced,
  };
}
