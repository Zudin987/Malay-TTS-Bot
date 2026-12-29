# Malay TTS Bot

Self-hosted Discord text-to-speech for Malaysian Malay and Manglish. Version 0.25.0 uses **Tiny-TTS XL INT8 locally on the CPU**, with the existing unofficial Google Translate TTS endpoint as a fallback. No generative AI API key, chat-answer feature, GPU or external Python installation is required by the Windows CLEAN package.

[Download latest release](https://github.com/Zudin987/Malay-TTS-Bot/releases/latest) · [Project website](https://zudin987.github.io/projects/malay-tts/)

## Install or upgrade

1. For an upgrade, stop the existing bot and back up `.env`, `data\guilds.json`, and any custom configuration/dictionaries. Keep your original installation as a backup.
2. Extract the new CLEAN ZIP into an empty `C:\Malay-TTS-Bot` folder. Do not extract over a running old build.
3. Restore `data\guilds.json` and create `.env` from `.env.example` using your previous Discord token, client ID, guild ID and optional FFmpeg path. Old AI API keys are no longer used; remove them from your local .env. Never share credentials.
4. Retain the new settings defaults; reapply your preferred volume, speaker, queue and dictionary settings. Saved aliases, per-user opt-outs and guild pronunciation overrides remain in guilds.json.
5. Enable Discord Message Content Intent. Invite the bot with the `bot` and `applications.commands` scopes, plus the appropriate voice/text permissions.
6. Run `setup-clean.cmd` as administrator. It installs Node dependencies, registers the protected SYSTEM task, tests local speech and redeploys the command list (including removal of the former chat-answer command).
7. Start the Malay TTS Bot task; join a voice channel and check `/status`.

The CLEAN ZIP bundles pinned Node, FFmpeg, Python, Tiny-TTS model, phonemizer and ONNX Runtime. An internet connection is still required for Discord and Google fallback. Model generation itself does not need the internet.

## Commands

`/join`, `/leave`, `/speaker`, `/changevoice`, `/name`, `/dictionary`, `/status`, `/restarttts`, `/ttsprivacy`, `/ttsoptout`.

New users receive a balanced assignment of the two native Malaysian voices; supported existing voices are retained and unsupported legacy voices map to native voices of the matching gender.

## Resource and privacy settings

- The model loads on first use, one shared worker, two CPU threads, and unloads after five idle minutes by default.
- `tinyTts.language`: `en-my` (default, Malay and Manglish) or `ms` (Malay).
- `tinyTts.timeoutMs`: local generation deadline; `tinyTts.idleUnloadMs`: idle unload delay.
- `tinyTts.googleFallback`: true by default; false prevents sending speech to Google.
- `/restarttts` reloads settings only when all queues and label work are idle.
- Eligible messages and speaker labels are synthesized locally first. Google receives text only if local synthesis is unavailable and fallback is enabled. Speaker labels have a bounded per-user local cache.
- Opting out stops current/queued user TTS and purges the per-user label cache; it cannot retract text previously transmitted.

[Technical reference](TECHNICAL_REFERENCE.md) · [Maintenance](MAINTENANCE.md) · [Release notes](RELEASE-NOTES.md) · [Third-party notices](THIRD-PARTY-NOTICES.md)
