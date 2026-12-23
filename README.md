# ZH Transcribe

Address: **https://johnbui765.github.io/zh-transcribe/**

Turns Chinese recordings into text on your own computer. Drop in a listening track and you get one line per phrase, with its time. Click a time to hear that line again, correct the text if needed, then copy it or save it as a .txt file.

Made for Chrome and Edge on a desktop computer. After one 240 MB download it works with no internet, and your recordings never leave your computer.

## Using it

1. Open the address in **Chrome** or **Edge** and click **Download the model**. You do this once. If the connection drops, the download carries on where it stopped.
2. Click **Install app** at the top right. The app then opens in its own window and gets a Start-menu entry.
3. Drop a recording anywhere on the window, or click **Choose a file**. Mp3, m4a, wav, ogg and flac all work.

| To do this | Press or click |
|---|---|
| Hear a line | its time, or its place in the sound wave |
| Next or previous line | ↓ or ↑ |
| Hear the line again | Space |
| Correct the line | F2, or click the text |
| Hear the line while correcting it | Ctrl+Enter |
| Finish correcting | Enter |
| Undo the correction | Esc |
| Stop the sound | Esc |

An emptied line is left out when you copy or save.

**Settings** has two choices. Move **Speech detector** to the right if words are missing, and to the left if noises turn into text. **Join short clips** keeps a lone number such as 二 on the same line as the word after it. **Transcribe again** uses the new settings on the open recording.

## How accurate it is

Measured on two textbook recordings: a mock listening test (8 minutes, 477 characters) had 2 wrong characters, and a pronunciation drill (2 minutes, 91 characters) had 3.

The mistakes are mostly of two kinds, and no other model I tested avoids them reliably:

- **Soft 儿 endings.** 加油儿 is written as 加油, and 唱歌儿 as 唱歌.
- **Words that sound the same,** when nothing around them helps: 再 is written as 在.

So trust your ear over the text in pronunciation drills. That is what clicking a line is for.

## Put it online (GitHub Pages)

Only the `docs/` folder is published. In the repository, open **Settings → Pages** and choose **Deploy from a branch → main → /docs**. Publishing from a private repository needs a paid GitHub plan. The published page is open to anyone who has the link, whatever the repository's setting.

Don't rename the repository: the name is part of the web address and of the app's identity.

## Files

| Path | What it is |
|---|---|
| `docs/index.html`, `docs/css/`, `docs/js/` | The page |
| `docs/js/engine/` | The engine: finds speech, prepares the sound, runs the model |
| `docs/model/` | The speech model, in ten parts, and the speech detector |
| `docs/vendor/onnxruntime-web/` | Microsoft's ONNX Runtime, which runs the models in the browser |
| `docs/sw.js` | Keeps the app available offline |
| `tests/` | Automatic tests |
| `tools/` | Small helpers: a local web server, the offline file list, the icon, the model parts |
| `CLAUDE.md` | Rules and background for Claude Code |

To try it on your own computer, install [Node.js](https://nodejs.org), run `node tools/serve.mjs` in this folder and open the address it prints.

After changing anything in `docs/`, run `node tools/update-sw.mjs`. Without it, an installed app keeps the old files. Then run `npm test`.

## Credits

- **SenseVoice-small**, the speech model, by Alibaba Group ([FunAudioLLM](https://github.com/FunAudioLLM/SenseVoice)), converted to ONNX by [k2-fsa](https://github.com/k2-fsa/sherpa-onnx). FunASR Model Open Source License Agreement 1.1.
- **Silero VAD**, the speech detector, by the [Silero Team](https://github.com/snakers4/silero-vad). MIT licence. The rules around it follow sherpa-onnx by k2-fsa, Apache License 2.0.
- **ONNX Runtime Web**, by [Microsoft](https://github.com/microsoft/onnxruntime). MIT licence.
- **LXGW WenKai**, the font behind the character in the icon, by [LXGW](https://github.com/lxgw/LxgwWenKai). SIL Open Font License 1.1.

Everything else © 2026 JohnBui765, all rights reserved. See [LICENSE](LICENSE).
