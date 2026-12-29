# Technical reference

Discord eligibility and opt-out → deterministic pronunciation/acronym/mention preprocessing → per-guild queue → shared local CPU Tiny-TTS worker → 24 kHz mono PCM → existing FFmpeg filters/Opus → Discord voice. If the local worker cannot generate PCM, the optional Google fallback returns buffered MP3 through the same playback pipeline.

Tiny-TTS uses the pinned upstream Malay/Manglish grapheme-to-phoneme code, XL INT8 acoustic and vocoder graphs, and NumPy harmonic-source STFT/inverse overlap-add. Python is isolated inside the CLEAN package and is not installed globally. It has no API credentials and does not access the network. The Node host manages worker ownership, cancellation, response limits and idle shutdown. User-provided markup is not interpreted as model control tags.

The model revision and wheel hashes are fixed in `scripts/tiny-runtime-sources.json`. The release builder preserves licenses and validates the package manifest; Windows CI exercises actual local synthesis. The model weights are approximately 71 MB; actual process RAM and generation latency depend on hardware and message length. `/status` reports Node RSS separately from worker state, not total system RAM.

The old provider and chat-answer integration were removed in 0.25.0. Older release notes and Git history are historical only.
