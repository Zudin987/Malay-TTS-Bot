# Maintenance

GitHub main is stable; develop on feature branches and validate via CI before merging. Main pushes can publish a release automatically. Maintain the existing protected Windows SYSTEM task, application/private-data ACL separation, clean upgrade procedure and one-message/one-TTS-item rule.

## Provider rules

Tiny-TTS XL INT8 is the sole primary provider; Google Translate TTS is the sole optional fallback. Do not add text generation, remote speech providers or heavy model dependencies. The isolated local worker receives only speech, voice and language, with no bot credentials. It uses CPU execution and a bounded queue, deadline, and idle unload. Preserve message deletion, per-user opt-out, speaker-label ownership, bounded audio, and queue progression after failure. Generate speech fully before playback so provider failure cannot replay a partially spoken message.

## Validation

Run `npm ci`, `npm test`, `node scripts/validate-source.mjs`, `python scripts/test-clean-package.py`, and `node scripts/audit-dependencies.mjs`. Windows CI must verify the final extracted CLEAN ZIP under SYSTEM, real local Malay speech, PCM/Opus, stop/restart, store persistence, ACLs and integrity. Do not publish if any gate fails. Historical audit baseline is not valid after dependency changes.

Runtime pins: `scripts/runtime-sources.json` and `scripts/tiny-runtime-sources.json`. Runtime binaries do not belong in Git. Preserve upstream licenses and verify every payload against its pinned SHA-256.

On a production install use `doctor.cmd`, `/status` and `data\bot.log`. Do not upload private credentials, guild data or logs to GitHub.
