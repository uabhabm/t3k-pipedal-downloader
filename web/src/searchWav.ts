const SAMPLE_RATE = 48_000;
export const MIN_SECONDS = 2;
export const MAX_SECONDS = 60;

function encodeWav24(samples: Float32Array): Blob {
  const dataBytes = samples.length * 3;
  const view = new DataView(new ArrayBuffer(44 + dataBytes));
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 3, true);
  view.setUint16(32, 3, true);
  view.setUint16(34, 24, true);
  text(36, 'data');
  view.setUint32(40, dataBytes, true);
  for (let i = 0, offset = 44; i < samples.length; i++, offset += 3) {
    const value = Math.round(Math.max(-1, Math.min(1, samples[i])) * 8_388_607);
    view.setUint8(offset, value & 0xff);
    view.setUint8(offset + 1, (value >> 8) & 0xff);
    view.setUint8(offset + 2, (value >> 16) & 0xff);
  }
  return new Blob([view.buffer], { type: 'audio/wav' });
}

/**
 * Converts any audio file the browser can decode into what TONE3000's search by audio accepts:
 * a mono, 48 kHz, 24-bit WAV of 2 to 60 seconds. Longer recordings are cut at 60 seconds.
 */
export async function toSearchWav(data: ArrayBuffer): Promise<{ wav: Blob; seconds: number; trimmed: boolean }> {
  // An OfflineAudioContext decodes straight to its own sample rate.
  const audio = await new OfflineAudioContext(1, 1, SAMPLE_RATE).decodeAudioData(data);
  const length = Math.min(audio.length, MAX_SECONDS * SAMPLE_RATE);
  if (length < MIN_SECONDS * SAMPLE_RATE) {
    throw new Error(`The recording is ${audio.duration.toFixed(1)} s long; search by sound needs at least ${MIN_SECONDS} s.`);
  }
  const mono = new Float32Array(length);
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const channel = audio.getChannelData(c);
    for (let i = 0; i < length; i++) mono[i] += channel[i] / audio.numberOfChannels;
  }
  return { wav: encodeWav24(mono), seconds: length / SAMPLE_RATE, trimmed: audio.length > length };
}
