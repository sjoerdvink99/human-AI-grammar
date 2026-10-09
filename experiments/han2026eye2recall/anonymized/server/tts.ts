// model_2 translate: language -> audio. Uses the macOS `say` synthesizer, converted to WAV.
// Swap synthesizeSpeech for another TTS provider if needed.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const run = promisify(execFile);
const VOICE = process.env.TTS_VOICE; // e.g. "Samantha"

export async function synthesizeSpeech(text: string): Promise<Buffer> {
  if (process.platform !== "darwin") throw new Error("server TTS needs macOS `say`");
  const dir = await mkdtemp(path.join(os.tmpdir(), "tts-"));
  try {
    const aiff = path.join(dir, "out.aiff");
    const wav = path.join(dir, "out.wav");
    const args = VOICE ? ["-v", VOICE, "-o", aiff, text] : ["-o", aiff, text];
    await run("say", args, { timeout: 60_000 });
    await run("afconvert", ["-f", "WAVE", "-d", "LEI16", aiff, wav], { timeout: 60_000 });
    return await readFile(wav);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
