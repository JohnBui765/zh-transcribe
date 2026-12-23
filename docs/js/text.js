// Small helpers that turn the transcript into text. No page, no sound: easy to test.

// 83.4 → "1:23". From one hour on: "1:02:03".
export function clock(seconds) {
  const whole = Math.floor(seconds);
  const s = String(whole % 60).padStart(2, '0');
  const m = Math.floor(whole / 60) % 60;
  const h = Math.floor(whole / 3600);
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export function transcriptText(lines, { includeTimes = false } = {}) {
  return lines
    .filter((line) => line.text.trim())      // a line you emptied is a line you deleted
    .map((line) => (includeTimes ? `[${clock(line.start)}] ${line.text.trim()}` : line.text.trim()))
    .join('\n');
}

// "模拟测练.mp3" → "模拟测练.txt"
export function textFileName(audioName) {
  return `${audioName.replace(/\.[^.]+$/, '') || 'transcript'}.txt`;
}

// Windows programs like \r\n line ends. The invisible \uFEFF mark at the start tells older ones, such as
// Word 2016 and Windows PowerShell, that the file is UTF-8, so the Chinese doesn't turn into rubbish.
export function textFile(text) {
  return new Blob(['\uFEFF', text.replaceAll('\n', '\r\n'), '\r\n'], { type: 'text/plain;charset=utf-8' });
}
