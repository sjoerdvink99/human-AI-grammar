// Speech recognition with a local Whisper model (transformers.js).
// Used by [model_2 extract]~ (narration of the video, r3 → r6*) and by [tool_3 translate]
// (voice command → text). The Claude CLI cannot take audio input, so this is the one model
// step not served by callModel(); see NOTES.md.
import { ffmpeg } from "./ffmpeg.ts";
import type { SpeechSegment } from "./types.ts";

const ASR_MODEL = process.env.ASR_MODEL ?? "onnx-community/whisper-base.en";

type Asr = (audio: Float32Array, opts: Record<string, unknown>) => Promise<{ text: string; chunks?: { timestamp: [number, number | null]; text: string }[] }>;
let asrPromise: Promise<Asr> | null = null;

function getAsr(): Promise<Asr> {
  if (!asrPromise) {
    asrPromise = (async () => {
      const { pipeline } = await import("@huggingface/transformers");
      const p = await pipeline("automatic-speech-recognition", ASR_MODEL);
      return p as unknown as Asr;
    })();
    asrPromise.catch(() => (asrPromise = null));
  }
  return asrPromise;
}

/** Decode any audio/video file to 16 kHz mono float32 PCM. */
export async function decodePcm(file: string): Promise<Float32Array> {
  const { stdout, code, stderr } = await ffmpeg(["-hide_banner", "-loglevel", "error", "-i", file, "-vn", "-ac", "1", "-ar", "16000", "-f", "f32le", "-"]);
  if (code !== 0) throw new Error(`audio decode failed: ${stderr.slice(0, 300)}`);
  const copy = new Uint8Array(stdout.byteLength);
  copy.set(stdout);
  return new Float32Array(copy.buffer, 0, Math.floor(copy.byteLength / 4));
}

/** [model_2 extract]~ : r3 (audio track) → r6* (timestamped speech segments). */
export async function transcribeSpeech(audioPath: string, duration: number): Promise<SpeechSegment[]> {
  const pcm = await decodePcm(audioPath);
  if (pcm.length < 1600) return [];
  const asr = await getAsr();
  const out = await asr(pcm, { return_timestamps: true, chunk_length_s: 30, stride_length_s: 5 });
  return (out.chunks ?? [])
    .map((c) => ({
      start: c.timestamp[0] ?? 0,
      end: c.timestamp[1] ?? Math.min(duration, (c.timestamp[0] ?? 0) + 5),
      text: c.text.trim(),
    }))
    .filter((s) => s.text && !/^\[.*\]$|^\(.*\)$/.test(s.text));
}

/** [tool_3 translate]: instruction audio (voice command) → instruction language. */
export async function transcribeCommand(file: string): Promise<string> {
  const pcm = await decodePcm(file);
  if (pcm.length < 1600) return "";
  const asr = await getAsr();
  const out = await asr(pcm, { chunk_length_s: 30 });
  return out.text.replace(/\[.*?\]|\(.*?\)/g, "").trim();
}

/** Load the model in the background so the first voice command is not slow. */
export function warmUpAsr(): void {
  getAsr().then(
    () => console.log(`[asr] ${ASR_MODEL} ready`),
    (e) => console.warn("[asr] warm-up failed:", e.message),
  );
}
