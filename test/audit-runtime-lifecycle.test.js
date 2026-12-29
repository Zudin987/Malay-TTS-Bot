import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

process.env.DISCORD_TOKEN ||= 'test-token';
process.env.DISCORD_CLIENT_ID ||= '123456789012345678';

const voice = await import('../src/voice.js');

test('voice recovery tracker exposes direct recovery and de-duplicates concurrent recovery work', async () => {
  const state = { recoveryPromise: null };
  let runs = 0;
  let release;
  const first = voice.__test.trackRecovery(state, async () => {
    runs += 1;
    return new Promise((resolve) => { release = resolve; });
  });
  const second = voice.__test.trackRecovery(state, async () => {
    runs += 1;
    return false;
  });

  assert.equal(first, second);
  assert.equal(runs, 0);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(runs, 1);
  assert.equal(state.recoveryPromise, first);
  release(true);
  assert.equal(await first, true);
  assert.equal(state.recoveryPromise, null);
});

