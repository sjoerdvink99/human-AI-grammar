// `voice_request`: records the user's spoken design request and decodes it to 16 kHz mono PCM for model_2.
let recorder: MediaRecorder | null = null;
let chunks: Blob[] = [];
let stream: MediaStream | null = null;

export function isRecording() {
  return recorder?.state === 'recording';
}

export async function startRecording() {
  stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  chunks = [];
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.start();
}

/** Stop and return the recording as 16 kHz mono Float32 samples. */
export async function stopRecording(): Promise<Float32Array> {
  const r = recorder;
  if (!r) throw new Error('not recording');
  const done = new Promise<void>((res) => (r.onstop = () => res()));
  r.stop();
  await done;
  stream?.getTracks().forEach((t) => t.stop());
  recorder = null;
  const blob = new Blob(chunks, { type: r.mimeType });
  const ctx = new AudioContext({ sampleRate: 16000 }); // decodeAudioData resamples to the context rate
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  await ctx.close();
  if (buf.numberOfChannels === 1) return buf.getChannelData(0).slice();
  const out = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) out[i] += d[i] / buf.numberOfChannels;
  }
  return out;
}
