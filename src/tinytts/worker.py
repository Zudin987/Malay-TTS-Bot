"""CPU-only Tiny-TTS XL INT8 worker. JSON lines in, bounded PCM out.
NumPy harmonic source/overlap-add follows Tiny-TTS's Apache-2.0 model.py.
No network, torch, audio files or credentials are needed by this process.
"""
import base64
import json
import os
import pathlib
import sys
import textwrap

ROOT = pathlib.Path(sys.argv[1]).resolve()
sys.path.insert(0, str(ROOT))
os.environ["TINYTTS_LEX"] = str(ROOT / "lexicon")
os.environ["TINYTTS_MS_CORPUS"] = "2"
os.environ["TINYTTS_MS_LEARNED"] = "1"
import numpy as np
import onnxruntime as ort
from tinytts.text import phonemize_batch

SR, HOP, FFT, VOC_HOP = 24000, 256, 1024, 64
WINDOW = np.hanning(FFT + 1)[:-1].astype(np.float32)
MAX_SAMPLES = SR * 45


def source_spectrum(f0):
    pitch = f0[0]
    t = len(pitch)
    voiced = pitch > 1
    indices = np.arange(t)
    previous = np.maximum.accumulate(np.where(voiced, indices, -1))
    following = np.minimum.accumulate(np.where(voiced, indices, t)[::-1])[::-1]
    held = pitch[np.where(previous >= 0, previous, np.minimum(following, t - 1))]
    x = np.arange((t - 1) * HOP) / HOP
    up = np.interp(x, indices, held)
    gate = np.interp(x, indices, voiced.astype(float))
    theta = np.remainder(2 * np.pi * np.cumsum(up / SR), 2 * np.pi)
    k = np.maximum(1, np.ceil(0.5 * SR / np.maximum(up, 20)) - 1)
    den = np.sin(theta / 2)
    pulse = np.where(abs(den) < 1e-4, k, np.sin((k + .5) * theta) / np.maximum(2 * den, 1e-8) - .5)
    source = (pulse * gate / 256).astype(np.float32)
    frames = np.lib.stride_tricks.sliding_window_view(np.pad(source, FFT // 2, mode="reflect"), FFT)[::VOC_HOP]
    spec = np.fft.rfft(frames * WINDOW, axis=-1).T[None]
    return spec.real.astype(np.float32), spec.imag.astype(np.float32)


def reconstruct(real, imag):
    frames = np.fft.irfft((real + 1j * imag)[0].T, n=FFT, axis=-1).astype(np.float32)
    size = (len(frames) - 1) * VOC_HOP + FFT
    out = np.zeros(size, np.float32)
    weight = np.zeros(size, np.float32)
    for i, frame in enumerate(frames):
        pos = i * VOC_HOP
        out[pos:pos + FFT] += frame * WINDOW
        weight[pos:pos + FFT] += WINDOW ** 2
    return (out / np.maximum(weight, 1e-8))[FFT // 2:-FFT // 2]


class Engine:
    def __init__(self):
        self.meta = json.loads((ROOT / "xl/pytorch/meta.json").read_text(encoding="utf-8"))
        self.sid = {s: i for i, s in enumerate(self.meta["symbols"])}
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 2
        opts.inter_op_num_threads = 1
        opts.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
        opts.enable_cpu_mem_arena = False
        opts.enable_mem_pattern = False
        opts.add_session_config_entry("session.intra_op.allow_spinning", "0")
        self.am = ort.InferenceSession(str(ROOT / "xl/onnx/am.int8.onnx"), sess_options=opts, providers=["CPUExecutionProvider"])
        self.voc = ort.InferenceSession(str(ROOT / "xl/onnx/voc.int8.onnx"), sess_options=opts, providers=["CPUExecutionProvider"])
        self.rng = np.random.default_rng(42)

    def speak(self, text, voice, lang):
        if not isinstance(text, str) or not text.strip() or len(text) > 3000:
            raise ValueError("Invalid speech length")
        if voice not in ("malay_male", "malay_female", "Charon", "Orus", "Despina") or lang not in ("ms", "en-my"):
            raise ValueError("Invalid speech voice/language")
        chunks = textwrap.wrap(text, width=125, break_long_words=True, break_on_hyphens=False)
        parts, samples = [], 0
        for chunk in chunks:
            phon = phonemize_batch([chunk], lang)[0]
            ids = [self.sid[p] for p in phon if p in self.sid]
            if not ids:
                continue
            if len(ids) > 512:
                raise ValueError("Too many phonemes")
            ph = np.array([ids], np.int64)
            mel, f0 = self.am.run(None, {
                "phonemes": ph, "speaker": np.array([self.meta["speakers"].index(voice)], np.int64),
                "language": np.array([self.meta["langs"].index(lang)], np.int64),
                "style": np.zeros((1, 65), np.float32),
                "noise": self.rng.standard_normal((1, len(ids), 3), dtype=np.float32),
            })
            t = mel.shape[-1]
            if t < 4 or t * HOP + samples > MAX_SAMPLES or not np.isfinite(mel).all() or not np.isfinite(f0).all():
                raise ValueError("Invalid or oversized acoustic output")
            re, im = source_spectrum(f0)
            re, im = self.voc.run(None, {"mel": mel, "f0": f0, "src_re": re, "src_im": im})
            wav = reconstruct(re, im)
            if not np.isfinite(wav).all() or np.max(np.abs(wav)) < .0001:
                raise ValueError("Invalid or silent audio")
            if parts:
                parts.append(np.zeros(SR // 15, np.float32))
                samples += SR // 15
            parts.append(wav)
            samples += len(wav)
        if not parts or samples > MAX_SAMPLES:
            raise ValueError("Empty or oversized speech")
        return (np.clip(np.concatenate(parts), -1, 1) * 32767).astype("<i2").tobytes()


def main():
    engine = Engine()
    print(json.dumps({"ready": True}), flush=True)
    for line in sys.stdin:
        req = None
        try:
            req = json.loads(line)
            pcm = engine.speak(req["text"], req["voice"], req["lang"])
            result = {"id": req["id"], "pcm": base64.b64encode(pcm).decode("ascii")}
        except Exception as exc:
            # Never echo a user's speech or runtime paths.
            result = {"id": req.get("id") if isinstance(req, dict) else None, "error": type(exc).__name__}
        print(json.dumps(result, separators=(",", ":")), flush=True)


if __name__ == "__main__":
    if "--self-test" in sys.argv[2:]:
        # Fixed, non-private inputs allow detailed Python diagnostics in doctor/CI.
        engine = Engine()
        for phrase in ("Selamat pagi semua.", "Jom join party, boss dah spawn."):
            pcm = engine.speak(phrase, "malay_female", "en-my")
            if len(pcm) < 4800:
                raise RuntimeError("Local speech probe returned too little audio")
        print("Tiny-TTS local self-test passed", flush=True)
    else:
        main()
