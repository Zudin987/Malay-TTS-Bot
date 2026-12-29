# v0.25.0 — Local TTS overhaul

- Replace the previous cloud AI speech and text generation integrations with Tiny-TTS XL INT8 CPU speech and optional Google fallback.
- Remove the chat-answer slash command; redeploy commands when upgrading.
- Local Malay/Manglish phonemizer, existing guild dictionaries, native Malaysian voices and migration of saved voice selections.
- One shared worker, two CPU threads, deadline, five-minute idle unload; bounded PCM output and no GPU requirement.
- Keep Discord voice, queue controls, per-user privacy, speaker-label cache, and protected Windows scheduled task.
- Bundle checksum-pinned portable Python, ONNX Runtime and model files alongside existing Node/FFmpeg runtimes.
- Pin ws 8.23.0 and retain the immutable CI action pins.

See the README for clean-upgrade instructions. No user credentials, voice cache or state are included in release ZIPs. Publishing requires all CI gates.
