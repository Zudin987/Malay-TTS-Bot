// Copied into the extracted package by the disposable Windows CI smoke test.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { startBot } from '../src/bootstrap.js';
import { readInstanceRecord } from '../src/single-instance.js';

const root = path.resolve(import.meta.dirname, '..');
assert.equal(process.cwd().toLowerCase(), root.toLowerCase());
const gracefulMode = fs.existsSync(path.join(root, 'data', 'ci-graceful-mode'));
await startBot({ directory: root, startupTimeoutMs: 90000, loadApp: async () => {
  const account = execFileSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true });
  assert.match(account, /S-1-5-18/u);
  assert.equal(process.versions.node, '24.19.0');
  const { synthesize, restartTtsRuntime } = await import('../src/tts.js');
  const { synthesizeTiny } = await import('../src/providers/tiny.js');
  // A failed local-only probe must expose the exact runtime error, not mask it
  // behind fallback. All sentences here are fixed fixtures.
  const python = path.join(root, 'runtime', 'tinytts', 'python', 'python.exe');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(SystemRoot|WINDIR|TEMP|TMP|TMPDIR|HOME|USERPROFILE)$/iu.test(key)));
  env.PATH = path.dirname(python);
  const probe = spawnSync(python, ['-I', '-B', '-X', 'utf8', '-u', path.join(root, 'src', 'tinytts', 'worker.py'), path.join(root, 'runtime', 'tinytts', 'model'), '--self-test'], { cwd: path.join(root, 'runtime', 'tinytts'), env, encoding: 'utf8', windowsHide: true, timeout: 25000, maxBuffer: 256000 });
  assert.equal(probe.status, 0, 'Tiny-TTS Windows self-test: ' + (probe.error?.message ?? '') + '\n' + (probe.stderr ?? '') + '\n' + (probe.stdout ?? ''));
  assert.match(probe.stdout, /Tiny-TTS local self-test passed/u);
  for (const sentence of ['Selamat pagi semua.', 'Jom join party, boss dah spawn.']) {
    const local = await synthesizeTiny(sentence, { voice: 'malay_female' });
    assert.ok(local.length >= 4800);
    const speech = await synthesize(sentence, { voice: 'malay_female' }, { tiny: synthesizeTiny, google: () => { throw new Error('Local smoke must not use Google'); } });
    assert.equal(speech.provider, 'tiny-tts');
    assert.equal(speech.sampleRate, 24000);
    assert.ok(speech.audioBuffer.length >= 4800);
  }
  restartTtsRuntime();
  const store = await import('../src/store.js');
  store.setUserTtsVoice('111111111111111111', '222222222222222222', 'Charon');
  store.setUserTtsOptOut('111111111111111111', '222222222222222222', true);
  assert.equal(store.isUserTtsOptedOut('111111111111111111', '222222222222222222'), true);
  const doctor = execFileSync(process.execPath, [path.join(root, 'src', 'doctor.js')], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  assert.match(doctor, /Doctor result: 0 failure/u);
  assert.match(doctor, /Real audio pipeline: PCM/u);
  assert.match(doctor, /Tiny-TTS XL INT8 real local speech/u);
  const result = {
    accountSid: 'S-1-5-18', node: process.versions.node, cwd: process.cwd(),
    nonce: readInstanceRecord(root).nonce, doctorPassed: true, tinySpeechPassed: true, opusRoundTripPassed: true,
    preAppStop: !gracefulMode
  };
  if (gracefulMode) {
    const deferredGuild = `${Date.now()}${process.pid}`;
    const deferredUser = '444444444444444444';
    Object.assign(result, { storeFlushScheduled: true, deferredGuild, deferredUser });
    fs.writeFileSync(path.join(root, 'data', 'ci-system-result.json'), JSON.stringify(result));
    return {
      gracefulShutdown() {
        try {
          assert.equal(store.getOrAssignUserTtsVoice(deferredGuild, deferredUser, ['Charon']), 'Charon');
          process.exit(store.flushStore() ? 0 : 1);
        } catch {
          process.exit(1);
        }
      }
    };
  }
  fs.writeFileSync(path.join(root, 'data', 'ci-system-result.json'), JSON.stringify(result));
  // Exercise stop control while bootstrap is still waiting for remote login.
  return new Promise(() => {});
} }).catch((error) => {
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.writeFileSync(path.join(root, 'data', 'ci-system-error.txt'), String(error.stack || error.message));
  process.exit(1);
});
