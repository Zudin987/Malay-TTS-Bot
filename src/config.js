import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const rootDir = path.resolve(__dirname, '..');
export const tempDir = path.join(rootDir, 'temp');
export const dataDir = path.join(rootDir, 'data');
export const settingsPath = path.join(rootDir, 'config', 'settings.json');

let lastSettingsText = null;
let lastSettingsError = null;
let settingsFilePresent = false;

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name} in .env`);
  return value;
}

function isObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function finite(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function clamp(value, fallback, min, max) {
  return Math.max(min, Math.min(finite(value, fallback), max));
}

function clampInt(value, fallback, min, max) {
  return Math.floor(clamp(value, fallback, min, max));
}

const defaults = {
  speakerMode: 'username',
  speakerResetSeconds: 30,
  speakerLabel: {
    enabled: true,
    speed: 1.15,
    gapMs: 75,
    maxWaitMs: 300,
    gain: 1.50,
    memoryCacheEntries: 32,
    maxCacheAgeDays: 90,
    maxCacheFiles: 256,
    maxPcmDurationMs: 4_000
  },
  autoLeaveSeconds: 60,
  maximumCharacters: 400,
  maximumQueuedMessages: 10,
  imagePhrase: 'hantar gambar',
  fixedVolume: 0.6,
  providerGain: {
    tinyTts: 1.0,
    googleMs: 1.5
  },
  voiceLogEnabled: false,
  intonation: { enabled: true },
  diagnostics: { slowTtsMs: 1800 },
  audioPipeline: {
    lowLatencyFfmpeg: true,
    streamCutoffRecovery: true,
    streamCutoffRecoveryAttempts: 1,
    mirrorStreamingPcm: true,
    verifyStreamingPlayback: true,
    transcriptCutoffGuard: true,
    playbackCoverageMin: 0.82,
    playbackMissingToleranceMs: 350,
    hardPlaybackCoverageMax: 0.55,
    hardPlaybackMissingMs: 1200,
    playbackResumeOverlapMs: 120,
    replayOnlyBeforeMs: 250,
    transcriptMinCoverage: 0.60,
    completionGraceMs: 750,
    playbackSafetyMs: 10_000,
    playbackHardMaxMs: 60_000,
    progressWatchdogMs: 12_000,

    peakLimiter: {
      enabled: true,
      ceilingDb: -5.0,
      attackMs: 1,
      releaseMs: 60
    }
  },
  adaptiveQueue: {
    enabled: true,
    prefetchIdle: 1,
    prefetchBusy: 2,
    prefetchBusyThreshold: 2,
    catchUpEnabled: true,
    catchUpModerateThreshold: 3,
    catchUpBusyThreshold: 6,
    catchUpModerateBacklogMs: 6000,
    catchUpBusyBacklogMs: 12000,
    catchUpModerateSpeed: 1.05,
    catchUpBusySpeed: 1.10,
    staleSkipEnabled: false,
    staleAfterMs: 15000,
    preservePrefetchedOnOverflow: true
  },
  tinyTts: { timeoutMs: 8000, idleUnloadMs: 300000, language: "en-my", googleFallback: true },
  googleTts: {
    timeoutMs: 3500,
    completionTimeoutMs: 12000,
    chunkLength: 200,
    parallelChunks: 3,
    retryCount: 1,
    retryDelayMs: 150,
    maxAudioBytes: 4 * 1024 * 1024
  }
};

function normalizeSettings(parsed) {
  if (!isObject(parsed)) throw new TypeError('settings.json must contain a JSON object.');

  const intonation = isObject(parsed.intonation) ? parsed.intonation : {};
  const speakerLabel = isObject(parsed.speakerLabel) ? parsed.speakerLabel : {};
  const diagnostics = isObject(parsed.diagnostics) ? parsed.diagnostics : {};
  const providerGain = isObject(parsed.providerGain) ? parsed.providerGain : {};
  const pipeline = isObject(parsed.audioPipeline) ? parsed.audioPipeline : {};
  const limiter = isObject(pipeline.peakLimiter) ? pipeline.peakLimiter : {};
  const adaptive = isObject(parsed.adaptiveQueue) ? parsed.adaptiveQueue : {};
  const tiny = isObject(parsed.tinyTts) ? parsed.tinyTts : {};
  const google = isObject(parsed.googleTts) ? parsed.googleTts : {};
  const speakerMode = ['cakap', 'username', 'none'].includes(parsed.speakerMode) ? parsed.speakerMode : defaults.speakerMode;
  const normalized = {
    speakerMode,
    speakerResetSeconds: clampInt(parsed.speakerResetSeconds, defaults.speakerResetSeconds, 5, 300),
    speakerLabel: {
      enabled: speakerLabel.enabled !== false,
      speed: clamp(speakerLabel.speed, defaults.speakerLabel.speed, 0.8, 1.5),
      gapMs: clampInt(speakerLabel.gapMs, defaults.speakerLabel.gapMs, 0, 500),
      maxWaitMs: clampInt(speakerLabel.maxWaitMs, defaults.speakerLabel.maxWaitMs, 0, 3000),
      gain: clamp(speakerLabel.gain, defaults.speakerLabel.gain, 0.25, 2.0),
      memoryCacheEntries: clampInt(speakerLabel.memoryCacheEntries, defaults.speakerLabel.memoryCacheEntries, 0, 128),
      maxCacheAgeDays: clampInt(speakerLabel.maxCacheAgeDays, defaults.speakerLabel.maxCacheAgeDays, 1, 3650),
      maxCacheFiles: clampInt(speakerLabel.maxCacheFiles, defaults.speakerLabel.maxCacheFiles, 16, 2048),
      maxPcmDurationMs: clampInt(speakerLabel.maxPcmDurationMs, defaults.speakerLabel.maxPcmDurationMs, 500, 10_000)
    },
    autoLeaveSeconds: clampInt(parsed.autoLeaveSeconds, defaults.autoLeaveSeconds, 5, 3600),
    maximumCharacters: clampInt(parsed.maximumCharacters, defaults.maximumCharacters, 20, 2000),
    maximumQueuedMessages: clampInt(parsed.maximumQueuedMessages, defaults.maximumQueuedMessages, 1, 50),
    imagePhrase: String(parsed.imagePhrase ?? defaults.imagePhrase).trim() || defaults.imagePhrase,
    fixedVolume: clamp(parsed.fixedVolume, defaults.fixedVolume, 0, 2),
    providerGain: {
      tinyTts: clamp(providerGain.tinyTts, defaults.providerGain.tinyTts, 0, 2),
      googleMs: clamp(providerGain.googleMs, defaults.providerGain.googleMs, 0, 2)
    },
    voiceLogEnabled: parsed.voiceLogEnabled === true,
    intonation: { enabled: intonation.enabled !== false },
    diagnostics: { slowTtsMs: clampInt(diagnostics.slowTtsMs, defaults.diagnostics.slowTtsMs, 250, 60_000) },
    audioPipeline: {
      lowLatencyFfmpeg: pipeline.lowLatencyFfmpeg !== false,
      streamCutoffRecovery: pipeline.streamCutoffRecovery !== false,
      streamCutoffRecoveryAttempts: clampInt(pipeline.streamCutoffRecoveryAttempts, defaults.audioPipeline.streamCutoffRecoveryAttempts, 0, 2),
      mirrorStreamingPcm: pipeline.mirrorStreamingPcm !== false,
      verifyStreamingPlayback: pipeline.verifyStreamingPlayback !== false,
      transcriptCutoffGuard: pipeline.transcriptCutoffGuard !== false,
      playbackCoverageMin: clamp(pipeline.playbackCoverageMin, defaults.audioPipeline.playbackCoverageMin, 0.60, 0.97),
      playbackMissingToleranceMs: clampInt(pipeline.playbackMissingToleranceMs, defaults.audioPipeline.playbackMissingToleranceMs, 150, 1500),
      hardPlaybackCoverageMax: clamp(pipeline.hardPlaybackCoverageMax, defaults.audioPipeline.hardPlaybackCoverageMax, 0.20, 0.80),
      hardPlaybackMissingMs: clampInt(pipeline.hardPlaybackMissingMs, defaults.audioPipeline.hardPlaybackMissingMs, 500, 5000),
      playbackResumeOverlapMs: clampInt(pipeline.playbackResumeOverlapMs, defaults.audioPipeline.playbackResumeOverlapMs, 0, 400),
      replayOnlyBeforeMs: clampInt(pipeline.replayOnlyBeforeMs, defaults.audioPipeline.replayOnlyBeforeMs, 0, 1000),
      transcriptMinCoverage: clamp(pipeline.transcriptMinCoverage, defaults.audioPipeline.transcriptMinCoverage, 0.35, 0.95),
      completionGraceMs: clampInt(pipeline.completionGraceMs, defaults.audioPipeline.completionGraceMs, 250, 3000),
      playbackSafetyMs: clampInt(pipeline.playbackSafetyMs, defaults.audioPipeline.playbackSafetyMs, 3000, 30_000),
      playbackHardMaxMs: clampInt(pipeline.playbackHardMaxMs, defaults.audioPipeline.playbackHardMaxMs, 15_000, 60_000),
      progressWatchdogMs: clampInt(pipeline.progressWatchdogMs, defaults.audioPipeline.progressWatchdogMs, 3000, 30_000),

      peakLimiter: {
        enabled: limiter.enabled !== false,
        ceilingDb: clamp(limiter.ceilingDb, defaults.audioPipeline.peakLimiter.ceilingDb, -12, -0.1),
        attackMs: clamp(limiter.attackMs, defaults.audioPipeline.peakLimiter.attackMs, 0.1, 20),
        releaseMs: clamp(limiter.releaseMs, defaults.audioPipeline.peakLimiter.releaseMs, 10, 1000)
      }
    },
    adaptiveQueue: {
      enabled: adaptive.enabled !== false,
      prefetchIdle: clampInt(adaptive.prefetchIdle, defaults.adaptiveQueue.prefetchIdle, 0, 2),
      prefetchBusy: clampInt(adaptive.prefetchBusy, defaults.adaptiveQueue.prefetchBusy, 1, 3),
      prefetchBusyThreshold: clampInt(adaptive.prefetchBusyThreshold, defaults.adaptiveQueue.prefetchBusyThreshold, 1, 10),
      catchUpEnabled: adaptive.catchUpEnabled !== false,
      catchUpModerateThreshold: clampInt(adaptive.catchUpModerateThreshold, defaults.adaptiveQueue.catchUpModerateThreshold, 1, 20),
      catchUpBusyThreshold: clampInt(adaptive.catchUpBusyThreshold, defaults.adaptiveQueue.catchUpBusyThreshold, 2, 30),
      catchUpModerateBacklogMs: clampInt(adaptive.catchUpModerateBacklogMs, defaults.adaptiveQueue.catchUpModerateBacklogMs, 1000, 60_000),
      catchUpBusyBacklogMs: clampInt(adaptive.catchUpBusyBacklogMs, defaults.adaptiveQueue.catchUpBusyBacklogMs, 2000, 120_000),
      catchUpModerateSpeed: clamp(adaptive.catchUpModerateSpeed, defaults.adaptiveQueue.catchUpModerateSpeed, 1, 1.12),
      catchUpBusySpeed: clamp(adaptive.catchUpBusySpeed, defaults.adaptiveQueue.catchUpBusySpeed, 1, 1.12),
      staleSkipEnabled: adaptive.staleSkipEnabled === true,
      staleAfterMs: clampInt(adaptive.staleAfterMs, defaults.adaptiveQueue.staleAfterMs, 5000, 120_000),
      preservePrefetchedOnOverflow: adaptive.preservePrefetchedOnOverflow !== false
    },
    tinyTts: {
      timeoutMs: clampInt(tiny.timeoutMs, defaults.tinyTts.timeoutMs, 1000, 30000),
      idleUnloadMs: clampInt(tiny.idleUnloadMs, defaults.tinyTts.idleUnloadMs, 30000, 1800000),
      language: tiny.language === 'ms' ? 'ms' : 'en-my',
      googleFallback: tiny.googleFallback !== false
    },
    googleTts: {
      timeoutMs: clampInt(google.timeoutMs, defaults.googleTts.timeoutMs, 500, 15_000),
      completionTimeoutMs: clampInt(google.completionTimeoutMs, defaults.googleTts.completionTimeoutMs, 2000, 30_000),
      chunkLength: clampInt(google.chunkLength, defaults.googleTts.chunkLength, 40, 200),
      parallelChunks: clampInt(google.parallelChunks, defaults.googleTts.parallelChunks, 1, 3),
      retryCount: clampInt(google.retryCount, defaults.googleTts.retryCount, 0, 3),
      retryDelayMs: clampInt(google.retryDelayMs, defaults.googleTts.retryDelayMs, 0, 5000),
      maxAudioBytes: clampInt(google.maxAudioBytes, defaults.googleTts.maxAudioBytes, 256 * 1024, 8 * 1024 * 1024)
    }
  };
  return normalized;
}

export const config = {
  token: required('DISCORD_TOKEN'),
  clientId: process.env.DISCORD_CLIENT_ID?.trim() || null,
  guildId: process.env.DISCORD_GUILD_ID?.trim() || null,
};

export const settings = {};

export function loadSettings() {
  try {
    const rawText = fs.readFileSync(settingsPath, 'utf8');
    settingsFilePresent = true;
    if (rawText === lastSettingsText) {
      lastSettingsError = null;
      return false;
    }

    const next = normalizeSettings(JSON.parse(rawText));
    for (const key of Object.keys(settings)) delete settings[key];
    Object.assign(settings, next);
    lastSettingsText = rawText;
    lastSettingsError = null;
    console.log('[settings] Reloaded config/settings.json.');
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') {
      const wasPresent = settingsFilePresent;
      const wasInitialized = Object.keys(settings).length > 0;
      settingsFilePresent = false;
      lastSettingsText = null;
      const next = normalizeSettings({});
      for (const key of Object.keys(settings)) delete settings[key];
      Object.assign(settings, next);
      lastSettingsError = null;
      if (wasPresent || !wasInitialized) console.warn('[settings] config/settings.json not found; using defaults.');
      return true;
    }

    if (Object.keys(settings).length === 0) {
      Object.assign(settings, normalizeSettings({}));
      lastSettingsError = error.message;
      console.error('[settings] Invalid settings.json at startup; using defaults:', error.message);
      return true;
    }

    lastSettingsError = error.message;
    console.error('[settings] Reload ignored; keeping previous settings:', error.message);
    return false;
  }
}

export function getLastSettingsError() {
  return lastSettingsError;
}

loadSettings();

export const __test = { normalizeSettings };
