# Turns one audio file into text, entirely on this PC (faster-whisper; the model file lives in the user's
# HuggingFace cache after the first run). Used by src/voice.js for the owner's own voice notes. Nothing is uploaded.
# Usage: python tools/transcribe.py <audio file> [model]      (model: tiny/base/small, default base)
import sys

from faster_whisper import WhisperModel

audio = sys.argv[1]
name = sys.argv[2] if len(sys.argv) > 2 else "base"
model = WhisperModel(name, device="cpu", compute_type="int8")
segments, info = model.transcribe(audio, vad_filter=True)
text = " ".join(s.text.strip() for s in segments).strip()
print(text)
