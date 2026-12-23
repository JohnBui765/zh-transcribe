"""Makes ../speech-detector.json: the detector model's answers for practice.mp3, and the segments that
the real sherpa-onnx detector cuts from the same sound. The unit test gives the answers to our own
version of the rules (docs/js/engine/speech-detector.js), which must cut the same segments.

  pip install sherpa-onnx onnxruntime numpy        (and ffmpeg must be installed)
  python tests/fixtures/make/speech-detector.py
"""
import json
import subprocess
from pathlib import Path

import numpy as np
import onnxruntime
import sherpa_onnx

FIXTURES = Path(__file__).resolve().parent.parent
MODEL = str(FIXTURES.parent.parent / "docs" / "model" / "silero_vad.onnx")
WINDOW = 512
RATE = 16000


def read_recording(path):
    command = ["ffmpeg", "-v", "error", "-i", str(path), "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"]
    return np.frombuffer(subprocess.run(command, capture_output=True, check=True).stdout, np.float32)


# How likely is speech, for every window of 512 samples?
def probabilities(samples):
    model = onnxruntime.InferenceSession(MODEL, providers=["CPUExecutionProvider"])
    h = c = np.zeros((2, 1, 64), np.float32)
    answers = []
    for i in range(0, len(samples) - WINDOW + 1, WINDOW):
        answer, h, c = model.run(None, {"x": samples[None, i:i + WINDOW], "h": h, "c": c})
        answers.append(round(float(answer[0, 0]), 4))
    return answers


# The segments of the real detector, as [start, end] in samples. The settings are the app's own.
def real_segments(samples):
    config = sherpa_onnx.VadModelConfig()
    config.silero_vad.model = MODEL
    config.silero_vad.threshold = 0.25
    config.silero_vad.min_speech_duration = 0.1
    config.silero_vad.min_silence_duration = 0.4
    config.silero_vad.max_speech_duration = 25
    config.silero_vad.window_size = WINDOW
    config.sample_rate = RATE
    detector = sherpa_onnx.VoiceActivityDetector(config, buffer_size_in_seconds=120)
    for i in range(0, len(samples) - WINDOW + 1, WINDOW):
        detector.accept_waveform(samples[i:i + WINDOW])
    detector.flush()
    segments = []
    while not detector.empty():
        segments.append([detector.front.start, detector.front.start + len(detector.front.samples)])
        detector.pop()
    return segments


recording = read_recording(FIXTURES / "practice.mp3")
pause = np.zeros(RATE // 5, np.float32)       # 0.2 s: too short to end a segment in the normal way
without_pauses = np.concatenate([part for start, end in real_segments(recording) for part in (recording[start:end], pause)])

sounds = {
    "the whole recording": recording,
    "a recording that starts and stops in the middle of a sentence": recording[RATE:12 * RATE],
    "a sentence after a pause of 30 seconds": np.concatenate([np.zeros(30 * RATE, np.float32), recording[5 * RATE:9 * RATE]]),
    "40 seconds of speech without a real pause": without_pauses,
}
cases = []
for name, samples in sounds.items():
    cases.append({"name": name, "segments": real_segments(samples), "probabilities": probabilities(samples)})
    print(f"{name}: {len(samples) / RATE:.1f} s, segments", [[round(t / RATE, 2) for t in s] for s in cases[-1]["segments"]])
(FIXTURES / "speech-detector.json").write_text("[\n" + ",\n".join(json.dumps(case) for case in cases) + "\n]\n")
