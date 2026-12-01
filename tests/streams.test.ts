import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { findAndCount } from '../src/streams';
import { defaultMapping } from '../src/mapping';

async function countInChunks(chunks: string[]) {
  const map = defaultMapping();
  const body: string[] = [];
  await pipeline(Readable.from(chunks), findAndCount(map, body), async source => {
    await source.toArray();
  });
  return { map, body: body.join('') };
}

describe('findAndCount', () => {
  test('counts the same however the text is split into chunks', async () => {
    const text = 'Wait!!! What??? So... she left---gone!!!! A 💙 heart?! Ok.';
    const whole = await countInChunks([text]);
    expect(whole.map['!!!']).toBe(2);
    expect(whole.map['???']).toBe(1);
    expect(whole.map['...']).toBe(1);
    expect(whole.map['---']).toBe(1);
    expect(whole.map['💙']).toBe(1);

    for (let cut = 1; cut < text.length; cut++) {
      const split = await countInChunks([text.slice(0, cut), text.slice(cut)]);
      expect({ cut, ...split }).toEqual({ cut, ...whole });
    }
    const oneCharAtATime = await countInChunks(text.split(''));
    expect(oneCharAtATime).toEqual(whole);
  });

  test('a UTF-8 character split across Buffer chunks is still counted', async () => {
    const bytes = Buffer.from('a💙b');
    const split = await countInChunks([bytes.subarray(0, 3), bytes.subarray(3)] as unknown as string[]);
    expect(split.map['💙']).toBe(1);
  });

  test('body lists the single marks in reading order, then the runs', async () => {
    const { body } = await countInChunks(['Hi!!! Yes, ok... Done?']);
    expect(body).toBe('!!!,...?!!!...');
  });
});
