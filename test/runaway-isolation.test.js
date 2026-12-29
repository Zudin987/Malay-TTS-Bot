import test from 'node:test';
import assert from 'node:assert/strict';

process.env.DISCORD_TOKEN ||= 'test-token';
process.env.DISCORD_CLIENT_ID ||= '123456789012345678';
process.env.DISCORD_GUILD_ID ||= '123456789012345678';

const audio = await import('../src/audio.js');




test('runaway Live output never schedules cutoff recovery', () => {
  const item = audio.__test.createQueueItem('hello world', { verificationText: 'hello world' });
  item.runSerial = 1;
  item.recoveryEpoch = 0;
  const state = { disposed: false, recoveryEpoch: 0, runSerial: 1, suppressedCutoffReplays: 0, runawayRecoveriesSuppressed: 0 };
  const error = Object.assign(new Error('runaway'), { runawayLike: true });
  const recovered = audio.__test.handleCompletionRecovery(
    'test-guild', state, item,
    { audioFormat: 's16le', sampleRate: 24_000, channels: 1 },
    1200, 1, { error, triggerError: error }
  );
  assert.equal(recovered, false);
  assert.equal(item.recoveryScheduled, false);
  assert.equal(state.runawayRecoveriesSuppressed, 1);
  assert.equal(state.suppressedCutoffReplays, 1);
});
