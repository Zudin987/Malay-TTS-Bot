import fs from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { settings, tempDir } from './config.js';
import { getOrAssignUserTtsVoice, getUserTtsVoice, setUserTtsVoice } from './store.js';
import { TTS_VOICES, LEGACY_VOICE_MAP } from './voices.js';
import { synthesizeTiny, getTinyStatus, restartTiny } from './providers/tiny.js';
import { synthesizeGoogleMalay } from './providers/google.js';
import { throwIfAborted, raceWithSignal } from './cancellation.js';

let googleActive = 0;
const state = { tiny: { successCount: 0, failureCount: 0, lastError: null, cooldownUntil: 0 }, google: { successCount: 0, failureCount: 0, lastError: null, cooldownUntil: 0 }, lastProvider: null };
export async function cleanupTempDirectory() {
  await fs.rm(tempDir, { recursive: true, force: true });
  await fs.mkdir(tempDir, { recursive: true });
}
export function getOrAssignTtsVoice(guildId, userId) {
  const old = getUserTtsVoice(guildId, userId);
  if (old && Object.hasOwn(LEGACY_VOICE_MAP, old)) setUserTtsVoice(guildId, userId, LEGACY_VOICE_MAP[old]);
  // Newly assigned users get the native Malaysian voices.
  return TTS_VOICES.includes(getUserTtsVoice(guildId, userId)) ? getUserTtsVoice(guildId, userId) : getOrAssignUserTtsVoice(guildId, userId, TTS_VOICES.slice(0, 2));
}
function format(buffer, provider, voice, start, attempts) {
  const local = provider === 'tiny-tts';
  const elapsed = performance.now() - start;
  return { audioBuffer: buffer, audioFormat: local ? 's16le' : 'mp3', mimeType: local ? 'audio/pcm' : 'audio/mpeg',
    ...(local ? { sampleRate: 24000, channels: 1 } : {}), provider, voice,
    completion: Promise.resolve({ audioBytes: buffer.length }), cancel() {},
    metrics: { providerMs: elapsed, firstAudioTotalMs: elapsed, attempts } };
}
export async function synthesize(text, context = {}, deps = { tiny: synthesizeTiny, google: synthesizeGoogleMalay }) {
  const signal = context.signal;
  const start = performance.now();
  const attempts = [];
  const voice = TTS_VOICES.includes(context.voice) ? context.voice : context.guildId && context.userId ? getOrAssignTtsVoice(context.guildId, context.userId) : 'malay_female';
  throwIfAborted(signal);
  if (!context.skipPrimary && Date.now() >= state.tiny.cooldownUntil) {
    try {
      const pcm = await raceWithSignal(deps.tiny(text, { voice, lang: settings.tinyTts?.language ?? 'en-my', signal, prefetch: context.prefetch, promotionSignal: context.promotionSignal }), signal);
      throwIfAborted(signal);
      if (!Buffer.isBuffer(pcm) || !pcm.length || pcm.length % 2 || pcm.length > 2160000) throw new Error('Invalid local speech.');
      state.tiny.successCount++; state.tiny.lastError = null; state.lastProvider = 'tiny-tts';
      attempts.push({ provider: 'tiny-tts', outcome: 'completed', ms: performance.now() - start });
      return format(pcm, 'tiny-tts', voice, start, attempts);
    } catch (error) {
      throwIfAborted(signal);
      if (error?.cancelled) throw error;
      state.tiny.failureCount++; state.tiny.lastError = 'Local generation unavailable';
      if (!error?.busy) state.tiny.cooldownUntil = Date.now() + 15000;
      attempts.push({ provider: 'tiny-tts', outcome: 'failed', ms: performance.now() - start });
      console.warn('[tiny-tts] Local generation unavailable; attempting Google fallback.');
    }
  }
  throwIfAborted(signal);
  if (settings.tinyTts?.googleFallback === false) throw new Error('Local TTS unavailable; Google fallback disabled.');
  if (Date.now() < state.google.cooldownUntil) throw new Error('Google fallback temporarily unavailable.');
  if (googleActive >= 2) throw new Error('Google fallback is busy.');
  googleActive++;
  const googleStart = performance.now();
  try {
    const buffer = await raceWithSignal(deps.google(context.googleText || text, { ...settings.googleTts, maximumLength: settings.googleTts.chunkLength, signal }), signal);
    throwIfAborted(signal);
    if (!Buffer.isBuffer(buffer) || !buffer.length) throw new Error('Invalid Google speech.');
    state.google.successCount++; state.google.lastError = null; state.lastProvider = 'google-ms';
    attempts.push({ provider: 'google-ms', outcome: 'completed', ms: performance.now() - googleStart });
    return format(buffer, 'google-ms', voice, start, attempts);
  } catch (error) {
    throwIfAborted(signal);
    if (error?.cancelled) throw error;
    state.google.failureCount++; state.google.lastError = 'Google generation unavailable'; state.google.cooldownUntil = Date.now() + 8000;
    throw new Error('Both TTS providers unavailable.');
  } finally { googleActive--; }
}
export function restartTtsRuntime() {
  restartTiny();
  for (const p of [state.tiny, state.google]) { p.cooldownUntil = 0; p.lastError = null; }
}
export function getTtsProviderStatus() {
  return { ...state, tiny: { ...state.tiny }, google: { ...state.google }, limiter: getTinyStatus(), googleActive };
}
