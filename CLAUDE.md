# ZH Transcribe: Chinese recordings to text, offline, in the browser

A desktop PWA for one learner of Chinese (HSK 1). He drops in a listening track, gets one line per phrase, clicks a line to hear it, corrects it, and copies or saves the text. Everything runs in the browser: no server, no API, no other website. Read this file before changing anything.

## 1. Working rules

- **Commits and pushes to this repository are allowed.** The owner said so on 23 December 2026. It covers this repository only: never commit or push to any other repository of his. Don't force-push.
- **Never ask for access to his computer.** You see this repository and nothing else. He tests on Windows 11 with Chrome or Edge (Ryzen 5 5500, 6 cores, 16 GB RAM, Radeon RX 6500 XT) and reports back.
- He is learning to program and reads the code. Plain HTML, CSS and JavaScript modules: **no framework, no bundler, no build step.** Comments say *why*. Files stay small and are named for what they do.
- Finish a piece of work with a short assessment in the chat: what changed, how it was tested (with numbers), what is still open.
- **Never commit textbook material**: no recordings, no transcripts, not even in tests or comments. Single words as examples are fine. `tests/fixtures/practice.mp3` is our own recording with a synthetic voice, so it is safe. If he sends textbook recordings for a test, keep them in `local-tests/`, which git ignores.

## 2. Hosting: rules that must not break

- GitHub Pages publishes **only `docs/`**, at `https://johnbui765.github.io/zh-transcribe/`. **The repository is public**, so anyone can read every file and the whole history, not only the page. Nothing private may ever be put in it. On GitHub's free plan it has to stay public: making it private takes the page offline.
- **All his PWAs share the origin `johnbui765.github.io`**, and with it one Cache Storage and one localStorage:
  - manifest `"id": "/zh-transcribe/"`, never `"./"` or `"/"`;
  - every cache name starts with `zh-transcribe-`, and the service worker deletes only caches with that prefix;
  - every localStorage key starts with `zh-transcribe:`.
- Nothing is loaded from another origin at runtime.
- After any change in `docs/`, run `node tools/update-sw.mjs`. It writes the file list and a new version into `docs/sw.js`. Without it, installed apps keep the old files. A unit test checks this.
- `MODEL_CACHE` in `docs/js/config.js` changes only when the model files change. Changing it makes him download 240 MB again.
- Every file stays at 24 MiB or less, so that he can still replace files through GitHub's website (limit 25 MiB).
- Keep all licence files, the credits in the footer, `docs/licences.html` and `README.md`. The model's licence requires naming its source, author and model name.

## 3. How it works

```
file ─ audio.js ─► 16 kHz mono samples ─► worker.js (a Web Worker)
                                            speech-detector.js   Silero VAD's answers → segments
                                            clips.js             join short segments, add margins
                                            features.js          sound → 560 numbers per 60 ms
                                            sensevoice.js        SenseVoice-small → characters
     └─ 44.1 kHz mono sound ─► player.js  ◄─ click ─ transcript.js, strip.js ◄─ lines ─┘
```

| File in `docs/js/` | Job |
|---|---|
| `app.js` | Connects everything; one section per stage of the app |
| `model-store.js` | Downloads the model parts, checks SHA-256, stores them, reads them back |
| `strip.js` | The canvas on top: download progress, then sound wave, progress and map in one |
| `transcript.js` | The editable lines |
| `text.js`, `settings.js`, `config.js` | Text output; saved choices; names and paths shared with the worker and the service worker |

**Threads.** ONNX Runtime uses several processor cores only if the page is "cross-origin isolated", which needs two HTTP headers that GitHub Pages can't send. `sw.js` adds them to every file it stores. A page gets them only when it loads through the service worker, so the very first visit reloads itself once (`prepareOffline` in `app.js`). Without the headers the app still works, with one thread. The app uses one thread per real core, four at most. More threads than free cores are slower: on a 2-core machine the 8-minute mock test took 40 s with two threads, 101 s with four and 185 s with six.

## 4. Decisions, with the evidence

**Model: SenseVoice-small, int8** (`sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17`), language fixed to Chinese. Compared on 23 December 2026 on identical clips. "Mock test" and "drill" are two real textbook recordings (477 and 91 characters); "clear sentences" is 240 synthetic clips (2,680 characters). Numbers are wrong characters.

| Model | Size | Mock test | Drill | Clear sentences | Time against SenseVoice |
|---|---|---|---|---|---|
| **SenseVoice-small** | 240 MB | **2** | **3** | 35 | 1× |
| FireRedASR2-AED | 1,180 MB | 2 | 3 | 21 | about 4× |
| X-ASR zh-en | 175 MB | 0 to 4 | 5 to 8 | 20 | about 0.6× |
| Fun-ASR-Nano | 990 MB | 2 | 6 | 24 | about 4× |
| Qwen3-ASR 0.6B | 950 MB | 1 | 8 | 19 | about 4× |
| Paraformer-large (without margins) | 225 MB | 5 | 7 | not run | about 0.7× |

- FireRedASR2 ties it on the real recordings, but at five times the download.
- X-ASR is the one to watch. It is smaller, faster and Apache-licensed, but unsteady on single syllables: moving the clip edges by 0.1 s changes its result, and it writes "NAR" for 那儿. SenseVoice gives the same score at all four margins tried (0.1 to 0.4 s).
- The graphics card isn't needed.

**Other choices that were measured. Don't undo them without measuring again:**

- **Detector threshold 0.25** (the usual value is 0.5). At 0.5, lone numbers such as 二 are missed. Minimum speech 0.1 s, minimum silence 0.4 s.
- **Clips under 0.8 s are joined to the next one** if it starts within 3 s. Alone, 十 was heard as 局. The pause becomes a space in the line.
- **Margins: 0.1 s before and 0.2 s after each clip.** Without them the drill had 5 or 6 errors instead of 3.
- **Frame stacking as in FunASR** (first frame repeated 3 times, last row filled up). sherpa-onnx leaves this out.
- **Punctuation mode off.** It turned 十 into "1" and mixed 9 with 九.
- **`decodeAudioData` at 16 kHz** does the resampling. Playing a buffer through an `OfflineAudioContext` with another rate resamples roughly and hurts recognition.
- **Playback through Web Audio**, not an `<audio>` element, which can land in the wrong place inside an MP3.
- The model's own confidence is no help in finding mistakes: it is sure of the wrong ones too.

**Known limits:** soft 儿 endings and homophones without context. Every model wrote 加油 for 加油儿 in every run. 唱歌儿 and 再 came out right only now and then, from FireRedASR2 and Paraformer-large.

## 5. Testing

- `npm test`: unit tests in plain Node, a few seconds, nothing to install.
- `npm install`, then `npm run test:app`: the whole app in real Chrome with `practice.mp3`, including the first download and offline use.
- `node tools/serve.mjs`: try it by hand at http://localhost:8080/zh-transcribe/.
- After changing anything in `docs/js/engine/`, the character errors in `test:app` must not go up. If he sends the two textbook recordings again, the scores to match are 2 of 477 and 3 of 91.

## 6. Easy to get wrong

- `decodeAudioData` empties the buffer it is given. Pass a copy if you need the bytes again.
- While a Chinese keyboard is composing, Enter and Esc belong to the keyboard: check `event.isComposing`.
- The answers of a stopped job still arrive. They carry a job number; ignore the old ones.
- `sw.js` adds its headers when it **stores** a file, never while handing it out. During an update the browser stops the old service worker. A file it was still passing on never arrived, and the app hung on "Starting the speech model".
- `licences.html`, the icons and the licence texts are part of the offline file list too.
- `tools/prepare-model.py` rebuilds `docs/model/` from the official downloads. The model inside is unchanged, only cut into parts.

## 7. Not built, on purpose

Phones and Safari, other languages, a choice of models, punctuation, pinyin, speaker names, subtitles (SRT), whole folders, "Open with" from Explorer. Ask the owner before adding any of them.
