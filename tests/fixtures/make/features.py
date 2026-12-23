"""Makes ../features.json: what the speech model should receive for a short test sound.

The numbers come from kaldi-native-fbank, a well-known C++ library, and from a stacking function
written a different way than ours. If our JavaScript gives the same numbers, both are very likely right.

  pip install kaldi-native-fbank numpy
  python tests/fixtures/make/features.py
"""
import json
import math
from pathlib import Path

import kaldi_native_fbank as knf
import numpy as np

FIXTURES = Path(__file__).resolve().parent.parent
MODEL = FIXTURES.parent.parent / "docs" / "model"


# The test sound: two tones and a little noise, then silence. tests/unit/features.test.js makes the same
# one. Whole numbers only, so both languages get exactly the same samples.
def test_sound():
    seed, samples = 1, []
    for i in range(1620):
        seed = (seed * 75 + 74) % 65537
        low = 6000 * math.sin(2 * math.pi * 220 * i / 16000)
        high = 2500 * math.sin(2 * math.pi * 3100 * i / 16000)
        samples.append(0 if i >= 1000 else math.floor(low + high + seed % 401 + 0.5))
    return samples


def mel_frames(samples):
    options = knf.FbankOptions()
    options.frame_opts.samp_freq = 16000
    options.frame_opts.frame_length_ms = 25
    options.frame_opts.frame_shift_ms = 10
    options.frame_opts.window_type = "hamming"
    options.frame_opts.dither = 0
    options.frame_opts.snip_edges = True
    options.mel_opts.num_bins = 80
    options.mel_opts.low_freq = 20
    options.mel_opts.high_freq = 8000
    options.energy_floor = 0
    options.use_energy = False
    fbank = knf.OnlineFbank(options)
    fbank.accept_waveform(16000, [float(s) for s in samples])     # already on the 16-bit scale
    fbank.input_finished()
    return np.stack([fbank.get_frame(i) for i in range(fbank.num_frames_ready)])


# Follows apply_lfr() in FunASR, the model's own training code: really add the repeated frames, then cut.
def stack(frames, shift, scale):
    rows = math.ceil(len(frames) / 6)
    padded = np.concatenate([np.repeat(frames[:1], 3, axis=0), frames])
    missing = (rows - 1) * 6 + 7 - len(padded)
    if missing > 0:
        padded = np.concatenate([padded, np.repeat(padded[-1:], missing, axis=0)])
    return np.stack([(padded[r * 6:r * 6 + 7].reshape(-1) + shift) * scale for r in range(rows)])


averages = json.loads((MODEL / "sensevoice.json").read_text())
mel = mel_frames(test_sound())
stacked = stack(mel, np.array(averages["shift"]), np.array(averages["scale"]))


def lines(table):
    return "[\n" + ",\n".join(json.dumps([round(float(x), 4) for x in row]) for row in table) + "\n]"


(FIXTURES / "features.json").write_text('{"mel": %s,\n"stacked": %s}\n' % (lines(mel), lines(stacked)))
print(f"{len(mel)} frames of {mel.shape[1]}, {len(stacked)} rows of {stacked.shape[1]}")
