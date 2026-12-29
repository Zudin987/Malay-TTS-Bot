import test from 'node:test';
import assert from 'node:assert/strict';
process.env.DISCORD_TOKEN ||= 'test-token';
const { synthesize, restartTtsRuntime, getTtsProviderStatus } = await import('../src/tts.js');
const { settings } = await import('../src/config.js');
const { synthesizeTiny } = await import('../src/providers/tiny.js');
const { commands } = await import('../src/commands.js');
const { TTS_VOICES, LEGACY_VOICE_MAP } = await import('../src/voices.js');

test('local speech returns complete 24 kHz PCM without contacting Google', async () => {
  restartTtsRuntime();
  const audio = await synthesize('saya nak join', { voice: 'malay_male' }, {
    tiny: async (text, opt) => { assert.equal(text, 'saya nak join'); assert.equal(opt.voice, 'malay_male'); return Buffer.alloc(4800); },
    google: async () => { assert.fail('No Google call expected'); }
  });
  assert.equal(audio.provider, 'tiny-tts');
  assert.equal(audio.audioFormat, 's16le');
  assert.equal(audio.sampleRate, 24000);
  assert.equal(audio.channels, 1);
  assert.equal((await audio.completion).audioBytes, 4800);
  assert.equal(audio.metrics.attempts[0].provider, 'tiny-tts');
});

test('local failure uses normalized fallback exactly once, with safe diagnostics', async () => {
  restartTtsRuntime();
  const count = getTtsProviderStatus().google.successCount;
  let calls = 0;
  const audio = await synthesize('hello', { googleText: 'hello fallback' }, {
    tiny: async () => { throw new Error('sensitive fixture'); },
    google: async (text) => { calls++; assert.equal(text, 'hello fallback'); return Buffer.alloc(200); }
  });
  assert.equal(calls, 1);
  assert.equal(audio.provider, 'google-ms');
  assert.equal(audio.audioFormat, 'mp3');
  assert.equal(getTtsProviderStatus().google.successCount, count + 1);
  assert.doesNotMatch(JSON.stringify(getTtsProviderStatus()), /sensitive fixture/u);
});

test('opt-out cancellation does not send text to fallback even if local work hangs', async () => {
  restartTtsRuntime();
  const controller = new AbortController();
  const work = synthesize('private', { signal: controller.signal }, {
    tiny: () => new Promise(() => {}),
    google: () => assert.fail('Cancelled speech sent to Google')
  });
  controller.abort(new Error('cancelled'));
  await assert.rejects(work, /cancelled/);
});

test('disable fallback keeps text local even after generation failure', async () => {
  restartTtsRuntime();
  const previous = settings.tinyTts.googleFallback;
  settings.tinyTts.googleFallback = false;
  try {
    await assert.rejects(synthesize('private', {}, { tiny: async () => { throw new Error('failed'); }, google: () => assert.fail('Fallback disabled') }), /fallback disabled/);
  } finally { settings.tinyTts.googleFallback = previous; restartTtsRuntime(); }
});

test('pre-aborted local worker requests do not acquire ownership', async () => {
  const controller = new AbortController();
  controller.abort(new Error('cancelled before start'));
  await assert.rejects(synthesizeTiny('hello', { signal: controller.signal }), /cancelled/);
  assert.equal(getTtsProviderStatus().limiter.active, 0);
});

test('actual command registration and voice migration contract', () => {
  assert.equal(commands.some(c => c.data.name === 'ask'), false);
  assert.ok(commands.some(c => c.data.name === 'changevoice'));
  assert.deepEqual(TTS_VOICES.slice(0, 2), ['malay_male', 'malay_female']);
  assert.equal(LEGACY_VOICE_MAP.Schedar, 'malay_male');
  assert.equal(LEGACY_VOICE_MAP.Gacrux, 'malay_female');
});
