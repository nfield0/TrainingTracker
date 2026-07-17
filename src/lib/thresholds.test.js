import test from 'node:test';
import assert from 'node:assert/strict';
import { applyQuizThreshold, clampThreshold } from './thresholds.js';

test('clamps threshold values to a valid percentage range', () => {
  assert.equal(clampThreshold(120), 100);
  assert.equal(clampThreshold(-10), 0);
  assert.equal(clampThreshold('85'), 85);
});

test('applies a quiz threshold to the library and assigned site components', () => {
  const state = {
    settings: { passThreshold: 80 },
    library: [{ id: 'quiz-1', name: 'Quiz 1', passThreshold: 70 }],
    sites: [
      { id: 'site-a', components: [{ id: 'trained' }, { id: 'quiz-1', passThreshold: 70 }] },
      { id: 'site-b', components: [{ id: 'trained' }, { id: 'quiz-2', passThreshold: 60 }] },
    ],
  };

  const next = applyQuizThreshold(state, 'quiz-1', 90);

  assert.equal(next.library[0].passThreshold, 90);
  assert.equal(next.sites[0].components[1].passThreshold, 90);
  assert.equal(next.sites[1].components[1].passThreshold, 60);
});
