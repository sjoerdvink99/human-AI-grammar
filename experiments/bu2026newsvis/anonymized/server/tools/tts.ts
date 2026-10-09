// tool_4 translate: narration text → speech audio (r26) and timing records (r27).
// Uses macOS `say`; falls back to a silent clip of estimated length elsewhere.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import type { AudioClip, Timing } from "../../shared/types.js";

const run = promisify(execFile);
export const AUDIO_DIR = join(process.cwd(), "data", "audio");
const GAP = 0.4;

export function wavDuration(buf: Buffer): number {
  // Walk RIFF chunks to find fmt (byte rate) and data (size).
  let pos = 12, byteRate = 0, dataSize = 0;
  while (pos + 8 <= buf.length) {
    const id = buf.toString("ascii", pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    if (id === "fmt ") byteRate = buf.readUInt32LE(pos + 16);
    if (id === "data") { dataSize = Math.min(size, buf.length - pos - 8); break; }
    pos += 8 + size + (size % 2);
  }
  return byteRate ? dataSize / byteRate : 0;
}

export function silentWav(seconds: number, rate = 22050): Buffer {
  const samples = Math.round(seconds * rate);
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + samples * 2, 4); buf.write("WAVE", 8);
  buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write("data", 36); buf.writeUInt32LE(samples * 2, 40);
  return buf;
}

async function synthesize(text: string): Promise<{ file: string; duration: number }> {
  mkdirSync(AUDIO_DIR, { recursive: true });
  const name = createHash("sha1").update(text).digest("hex").slice(0, 16) + ".wav";
  const file = join(AUDIO_DIR, name);
  if (!existsSync(file)) {
    try {
      await run("say", ["-o", file, "--data-format=LEI16@22050", text]);
    } catch {
      writeFileSync(file, silentWav(Math.max(1.5, text.split(/\s+/).length / 2.6)));
    }
  }
  return { file: name, duration: wavDuration(readFileSync(file)) };
}

/** r25 (text of each bound segment) → r26 + r27 */
export async function tool4Translate(segments: { index: number; text: string }[]): Promise<{ audio: AudioClip[]; timings: Timing[] }> {
  const audio: AudioClip[] = [];
  const timings: Timing[] = [];
  let t = 0;
  for (const s of segments) {
    const { file, duration } = await synthesize(s.text);
    audio.push({ index: s.index, url: `/audio/${file}` });
    timings.push({ index: s.index, start: +t.toFixed(3), duration: +(duration + GAP).toFixed(3) });
    t += duration + GAP;
  }
  return { audio, timings };
}
