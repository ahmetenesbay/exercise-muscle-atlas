import { describe, it, expect } from 'vitest';
import { tendonVisible, TENDON_PARENTS, TENDON_LABELS, pickTarget } from '../tendons.js';
import muscles from '../data/muscles.json';

describe('tendonVisible', () => {
  it('names only real muscles as tendon owners', () => {
    for (const parents of Object.values(TENDON_PARENTS)) for (const k of parents) expect(muscles[k], k).toBeTruthy();
  });
  it('hides the Achilles tendon once every calf muscle it belongs to is hidden', () => {
    expect(tendonVisible('calcaneal_tendon', new Set(['gastrocnemius_medial', 'gastrocnemius_lateral']))).toBe(true);
    expect(tendonVisible('calcaneal_tendon', new Set(['gastrocnemius_medial', 'gastrocnemius_lateral', 'soleus']))).toBe(false);
  });
  it('hides the IT band with TFL and gluteus maximus', () => {
    expect(tendonVisible('iliotibial_tract', new Set(['tensor_fasciae_latae', 'gluteus_maximus']))).toBe(false);
    expect(tendonVisible('iliotibial_tract', new Set())).toBe(true);
  });
});

describe('pointer over a tendon', () => {
  const hits = [{ kind: 'tendon', key: 'iliotibial_tract' }, { kind: 'muscle', key: 'vastus_lateralis' }];
  it('hovering names the tendon itself and says it is not a muscle', () => {
    expect(pickTarget(hits).hover).toEqual({ kind: 'tendon', key: 'iliotibial_tract' });
    expect(TENDON_LABELS.iliotibial_tract).toMatch(/Iliotibial Band.*not a muscle/);
    expect(TENDON_LABELS.calcaneal_tendon).toMatch(/Achilles Tendon.*not a muscle/);
  });
  it('clicking still selects the muscle underneath (a tendon has no exercises of its own)', () => {
    expect(pickTarget(hits).click).toBe('vastus_lateralis');
  });
  it('the skeleton stops the ray; nothing behind it is picked', () => {
    const t = pickTarget([{ kind: 'bone' }, { kind: 'muscle', key: 'soleus' }]);
    expect(t).toEqual({ hover: null, click: null });
  });
  it('a muscle in front is hovered and clicked as before', () => {
    expect(pickTarget([{ kind: 'muscle', key: 'soleus' }, { kind: 'tendon', key: 'calcaneal_tendon' }]))
      .toEqual({ hover: { kind: 'muscle', key: 'soleus' }, click: 'soleus' });
  });
});
