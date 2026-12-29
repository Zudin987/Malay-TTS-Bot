import fs from 'node:fs';
import path from 'node:path';
import { spawnManagedProcess, terminateChild } from '../child-processes.js';
import { rootDir, settings } from '../config.js';
import { cancellationError, throwIfAborted } from '../cancellation.js';

const runtime = path.join(rootDir, 'runtime', 'tinytts');
const python = process.platform === 'win32' ? path.join(runtime, 'python', 'python.exe') : path.join(runtime, 'python', 'bin', 'python3');
const model = path.join(runtime, 'model');
const script = path.join(rootDir, 'src', 'tinytts', 'worker.py');
const MAX_REPLY = 3_000_000;
const MAX_WAITING = 12;
let child = null, pending = null, idle = null, ready = null, sequence = 0;
let active = false;
const queue = [];

export function tinyInstalled() {
  return fs.existsSync(python) && fs.existsSync(path.join(model, 'xl', 'onnx', 'am.int8.onnx')) && fs.existsSync(path.join(model, 'xl', 'onnx', 'voc.int8.onnx'));
}
function reset(error = new Error('Tiny-TTS worker stopped.')) {
  clearTimeout(idle);
  const old = child;
  child = null;
  ready?.reject(error); ready = null;
  pending?.reject(error); pending = null;
  if (old) void terminateChild(old);
}
function localEnv() {
  const env = {};
  for (const key of ['SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  env.PATH = path.dirname(python);
  env.PYTHONUTF8 = '1';
  env.PYTHONNOUSERSITE = '1';
  env.OMP_NUM_THREADS = '2';
  env.OPENBLAS_NUM_THREADS = '1';
  return env;
}
function start() {
  if (child && ready) return ready.promise;
  if (!tinyInstalled()) return Promise.reject(new Error('Tiny-TTS runtime not installed.'));
  let resolve, reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  promise.catch(() => {});
  ready = { promise, resolve, reject };
  const proc = spawnManagedProcess(python, ['-I', '-B', '-X', 'utf8', '-u', script, model], {
    cwd: runtime, env: localEnv(), windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']
  });
  child = proc;
  let line = '';
  proc.stdin.on('error', () => { if (child === proc) reset(new Error('Tiny-TTS input closed.')); });
  proc.on('error', () => { if (child === proc) reset(new Error('Tiny-TTS failed to start.')); });
  proc.on('close', (code) => { if (child === proc) reset(new Error('Tiny-TTS exited (code ' + (Number.isInteger(code) ? code : 'unknown') + ').')); });
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (chunk) => {
    if (child !== proc) return;
    line += chunk;
    if (line.length > MAX_REPLY) return reset(new Error('Tiny-TTS response exceeded limit.'));
    let newline;
    while ((newline = line.indexOf('\n')) !== -1) {
      const raw = line.slice(0, newline); line = line.slice(newline + 1);
      try {
        const msg = JSON.parse(raw);
        if (msg.ready === true) { ready?.resolve(); continue; }
        if (!pending || pending.id !== msg.id) throw new Error('Unexpected worker response.');
        const request = pending; pending = null;
        if (msg.error) request.reject(new Error('Tiny-TTS synthesis failed (' + (/^[A-Za-z][A-Za-z0-9_]{0,63}$/u.test(msg.error) ? msg.error : 'unknown') + ').'));
        else {
          const pcm = Buffer.from(msg.pcm ?? '', 'base64');
          if (!pcm.length || pcm.length % 2 || pcm.length > 2_160_000) request.reject(new Error('Tiny-TTS returned invalid PCM.'));
          else request.resolve(pcm);
        }
      } catch { reset(new Error('Invalid Tiny-TTS worker response.')); return; }
    }
  });
  return promise;
}
async function pump() {
  if (active || !queue.length) return;
  active = true; clearTimeout(idle);
  const index = queue.findIndex(job => !job.prefetch || job.promotionSignal?.aborted);
  const [job] = queue.splice(index < 0 ? 0 : index, 1);
  clearTimeout(job.waitTimer);
  const signal = job.signal;
  const abort = () => reset(cancellationError(signal?.reason));
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => reset(new Error('Tiny-TTS synthesis timed out.')), settings.tinyTts?.timeoutMs ?? 8000);
  try {
    throwIfAborted(signal);
    await start();
    throwIfAborted(signal);
    const pcm = await new Promise((resolve, reject) => {
      const id = ++sequence;
      pending = { id, resolve, reject };
      child.stdin.write(JSON.stringify({ id, text: job.text, voice: job.voice, lang: job.lang }) + '\n');
    });
    throwIfAborted(signal);
    job.resolve(pcm);
  } catch (error) { job.reject(error); }
  finally {
    clearTimeout(timer); signal?.removeEventListener('abort', abort);
    active = false;
    if (queue.length) void pump();
    else { idle = setTimeout(() => reset(), settings.tinyTts?.idleUnloadMs ?? 300000); idle.unref?.(); }
  }
}
export function synthesizeTiny(text, { voice = 'malay_female', lang = 'en-my', signal, prefetch = false, promotionSignal } = {}) {
  return new Promise((resolve, reject) => {
    throwIfAborted(signal);
    if (queue.length >= MAX_WAITING) return reject(Object.assign(new Error('Tiny-TTS queue is full.'), { busy: true }));
    const job = { text, voice, lang, signal, prefetch, promotionSignal, resolve, reject };
    const abort = () => {
      const index = queue.indexOf(job);
      if (index >= 0) { queue.splice(index, 1); job.reject(cancellationError(signal.reason)); }
    };
    signal?.addEventListener('abort', abort, { once: true });
    const cleanup = () => { clearTimeout(job.waitTimer); signal?.removeEventListener('abort', abort); };
    job.resolve = value => { cleanup(); resolve(value); };
    job.reject = error => { cleanup(); reject(error); };
    job.waitTimer = setTimeout(() => {
      const index = queue.indexOf(job);
      if (index >= 0) { queue.splice(index, 1); job.reject(Object.assign(new Error('Tiny-TTS queue deadline.'), { busy: true })); }
    }, 10000);
    job.waitTimer.unref?.();
    queue.push(job); void pump();
  });
}
export function getTinyStatus() { return { installed: tinyInstalled(), loaded: Boolean(child), active: Number(active), queued: queue.length, max: 1 }; }
export function restartTiny() {
  for (const job of queue.splice(0)) job.reject(cancellationError('Tiny-TTS restarted.'));
  reset();
}
