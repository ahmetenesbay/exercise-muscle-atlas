import { describe, it, expect } from 'vitest';
import { parsePartsList } from '../lib/parts-list.mjs';

describe('parsePartsList', () => {
  it('skips the header row and reads tab-separated rows', () => {
    const text = 'concept id\trepresentation id\ten\nFMA9620\tFJ1234\tleft biceps brachii\n';
    expect(parsePartsList(text)).toEqual([
      { conceptId: 'FMA9620', repId: 'FJ1234', name: 'left biceps brachii' },
    ]);
  });

  it('skips blank lines', () => {
    const text = 'concept id\trepresentation id\ten\n\nFMA1\tFJ1\tfemur\n\n';
    expect(parsePartsList(text)).toHaveLength(1);
  });

  it('handles CRLF line endings', () => {
    const text = 'concept id\trepresentation id\ten\r\nFMA1\tFJ1\tfemur\r\nFMA2\tFJ2\ttibia\r\n';
    expect(parsePartsList(text).map((p) => p.name)).toEqual(['femur', 'tibia']);
  });
});
