// Opens an audio file and makes two copies of the sound:
//   samples  16,000 numbers a second, one channel: what the speech model listens to
//   sound    good quality, one channel: what you hear when you click a line
const { SAMPLE_RATE } = self.ZH;
const HEARING_RATE = 44100;

// Longer recordings use the first copy for both. That halves the wait and the memory, and speech stays clear.
const LONG_SECONDS = 20 * 60;

export async function openAudio(file) {
  const bytes = await file.arrayBuffer();
  // decodeAudioData takes its input away ("detaches" it), so the first call gets a copy.
  const forModel = mixToOne(await decode(bytes.slice(0), SAMPLE_RATE));
  const duration = forModel.duration;
  const sound = duration > LONG_SECONDS ? forModel : mixToOne(await decode(bytes, HEARING_RATE));
  return { samples: forModel.getChannelData(0), sound, duration };
}

// The browser converts to the sample rate of the context it decodes in, with a proper filter.
// (Playing a buffer into a context with a different rate converts too, but roughly, and the harsh
// leftovers would confuse the speech model.)
function decode(bytes, sampleRate) {
  return new OfflineAudioContext(1, 1, sampleRate).decodeAudioData(bytes);
}

// Stereo to mono: the average of the channels.
function mixToOne(buffer) {
  if (buffer.numberOfChannels === 1) return buffer;
  const { length, sampleRate, numberOfChannels } = buffer;
  const mixed = new AudioBuffer({ length, sampleRate, numberOfChannels: 1 });
  const out = mixed.getChannelData(0);
  for (let c = 0; c < numberOfChannels; c++) {
    const channel = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) out[i] += channel[i] / numberOfChannels;
  }
  return mixed;
}
