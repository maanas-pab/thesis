import test from 'node:test';
import assert from 'node:assert/strict';
import { getEvent } from '../lib/gemini.ts';

test('market requests share work and evict old cache entries', async () => {
  const original = globalThis.fetch;
  let calls = 0, active = 0, peak = 0;
  globalThis.fetch = async () => {
    calls++; active++; peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 1));
    active--;
    return { ok: true, json: async () => ({ticker: 'test', contracts: []}) };
  };
  try {
    await Promise.all(Array.from({length: 20}, () => getEvent('shared')));
    assert.equal(calls, 1);
    await Promise.all(Array.from({length: 180}, (_, i) => getEvent(`event-${i}`)));
    assert.ok(peak <= 3);
    assert.ok(globalThis.__gemCache2.size <= 128);
    const before = calls;
    await getEvent('shared');
    assert.equal(calls, before + 1);
  } finally { globalThis.fetch = original; globalThis.__gemCache2.clear(); }
});
