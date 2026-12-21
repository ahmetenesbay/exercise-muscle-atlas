import { describe, it, expect } from 'vitest';
import { normalizeTr, searchMuscles } from '../search.js';

const entries = [
  { key: 'biceps_brachii_long', en: 'Biceps Brachii (Long Head)', tr: 'Pazı kası (biceps uzun baş)', latin: 'Caput longum musculi bicipitis brachii' },
  { key: 'soleus', en: 'Soleus', tr: 'Kalkan kası (soleus)', latin: 'Soleus' },
  { key: 'gluteus_maximus', en: 'Gluteus Maximus', tr: 'Büyük kalça kası', latin: 'Gluteus maximus' },
];

describe('normalizeTr', () => {
  it('ignores case, Turkish letters and spaces', () => {
    expect(normalizeTr('İKİ BAŞLI')).toBe('ikibasli');
    expect(normalizeTr('iki başli')).toBe('ikibasli');
    expect(normalizeTr('ÇĞÖÜŞ ığüşöç')).toBe('cgousigusoc');
  });
});

describe('searchMuscles', () => {
  it('finds by English/Latin words', () => {
    expect(searchMuscles('biceps', entries)).toEqual(['biceps_brachii_long']);
  });
  it('finds by the English display name', () => {
    expect(searchMuscles('long head', entries)).toEqual(['biceps_brachii_long']);
  });
  it('finds by Turkish name without Turkish characters', () => {
    expect(searchMuscles('pazi', entries)).toEqual(['biceps_brachii_long']);
    expect(searchMuscles('BÜYÜK KALÇA', entries)).toEqual(['gluteus_maximus']);
  });
  it('returns all keys for an empty query', () => {
    expect(searchMuscles('  ', entries)).toEqual(['biceps_brachii_long', 'soleus', 'gluteus_maximus']);
  });
  it('returns an empty list when nothing matches', () => {
    expect(searchMuscles('xyz', entries)).toEqual([]);
  });
});
