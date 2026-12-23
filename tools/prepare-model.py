"""Makes the files in docs/model/ from the official downloads. Needed only if the model ever changes.

1. Download and unpack (from the "asr-models" release of github.com/k2-fsa/sherpa-onnx):
     sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17.tar.bz2
     silero_vad.onnx
2. pip install onnxruntime
3. python tools/prepare-model.py UNPACKED_FOLDER silero_vad.onnx

It writes:
  sensevoice-small.int8.onnx.001 ...   the speech model, cut into parts of 24 MiB. The model itself is unchanged.
  sensevoice.json                      560 averages and scales that the model carries inside it
  tokens.txt                           the text for each answer number, one per line
  silero_vad.onnx                      the speech detector, unchanged
  model.json                           the list of all these files, with sizes and SHA-256 fingerprints

If you change the model, also change MODEL_CACHE in docs/js/config.js, so the app downloads it again.
"""
import hashlib
import json
import sys
from pathlib import Path

import onnxruntime

PART_SIZE = 24 * 1024 * 1024
OUT = Path(__file__).resolve().parent.parent / "docs" / "model"
source, detector = Path(sys.argv[1]), Path(sys.argv[2])
files = []


def describe(name, data):
    return {"name": name, "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def write(name, data):
    (OUT / name).write_bytes(data)
    return describe(name, data)


OUT.mkdir(parents=True, exist_ok=True)
for old in OUT.glob("*.onnx*"):
    old.unlink()

# The averages travel inside the model file as text. The browser engine can't read that text, so copy it out.
inside = onnxruntime.InferenceSession(str(source / "model.int8.onnx")).get_modelmeta().custom_metadata_map
numbers = {name: [float(x) for x in inside[key].split(",")] for name, key in (("shift", "neg_mean"), ("scale", "inv_stddev"))}
files.append(write("sensevoice.json", json.dumps(numbers).encode()))

# tokens.txt has lines like "你 9892". Keep the text, in the order of the numbers.
lines = (source / "tokens.txt").read_text(encoding="utf-8").rstrip("\n").split("\n")
tokens = [line.rsplit(" ", 1) for line in lines]
assert [int(number) for _, number in tokens] == list(range(int(inside["vocab_size"])))
files.append(write("tokens.txt", "\n".join(text for text, _ in tokens).encode()))

files.append(write("silero_vad.onnx", detector.read_bytes()))

name, model = "sensevoice-small.int8.onnx", (source / "model.int8.onnx").read_bytes()
parts = [write(f"{name}.{i + 1:03}", model[at:at + PART_SIZE]) for i, at in enumerate(range(0, len(model), PART_SIZE))]
files.append({**describe(name, model), "parts": parts})

(OUT / "model.json").write_text(json.dumps({"files": files}, indent=1) + "\n", encoding="utf-8")
print(f"{len(parts)} parts, {sum(f['size'] for f in files) / 1e6:.1f} MB in total")
