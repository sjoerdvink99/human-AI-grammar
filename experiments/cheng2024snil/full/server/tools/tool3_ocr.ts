// tool_3 extract — optical character recognition of the game clock on highlight clips.
// (video_clips) -> (clip_times)*
import { createWorker, type Worker } from 'tesseract.js';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import type { ClipTime, VideoClip } from '../../shared/types.ts';
import { SCOREBUG } from './clipRenderer.ts';
import { CLIP_DIR } from './tool1_nbaClient.ts';

const require = createRequire(import.meta.url);
let workerP: Promise<Worker> | null = null;

function getWorker() {
  if (!workerP) {
    // bundled English model, no network needed
    const langPath = path.join(path.dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int');
    workerP = createWorker('eng', 1, { langPath, gzip: true, cachePath: path.resolve('data/.tesseract-cache') }).then(async (w) => {
      await w.setParameters({ tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789: ' });
      return w;
    });
  }
  return workerP;
}

const clockRe = /(Q[1-4]|OT\d?)\s*([0-9]{1,2})[:.]([0-9]{2})/i;

export function parseScorebug(raw: string): Omit<ClipTime, 'clipId' | 'confidence' | 'rawText'> {
  const text = raw.replace(/[|]/g, ' ').replace(/O(?=\d)/g, '0').replace(/Q[lIi|!]/g, 'Q1').replace(/\s+/g, ' ').trim();
  const m = clockRe.exec(text);
  const nums = text.replace(clockRe, ' ').match(/\b\d{1,3}\b/g) ?? [];
  if (!m) return { period: null, clock: null, elapsed: null, scoreA: nums[0] ? +nums[0] : null, scoreB: nums[1] ? +nums[1] : null };
  const pTok = m[1].toUpperCase();
  const period = pTok.startsWith('Q') ? +pTok.slice(1) : 4 + (+(pTok.slice(2) || '1'));
  const mm = +m[2], ss = +m[3];
  const clock = `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  const len = period <= 4 ? 720 : 300;
  const base = period <= 4 ? (period - 1) * 720 : 2880 + (period - 5) * 300;
  return { period, clock, elapsed: base + len - (mm * 60 + ss), scoreA: nums[0] ? +nums[0] : null, scoreB: nums[1] ? +nums[1] : null };
}

export async function readClipTimes(gameId: string, clips: VideoClip[]): Promise<ClipTime[]> {
  const worker = await getWorker();
  const out: ClipTime[] = [];
  for (const c of clips) {
    const file = path.join(CLIP_DIR, gameId, `${c.clipId}.png`);
    if (!fs.existsSync(file)) {
      out.push({ clipId: c.clipId, rawText: '', period: null, clock: null, elapsed: null, scoreA: null, scoreB: null, confidence: 0 });
      continue;
    }
    const { data } = await worker.recognize(file, { rectangle: SCOREBUG });
    out.push({ clipId: c.clipId, rawText: data.text.trim(), confidence: data.confidence, ...parseScorebug(data.text) });
  }
  return out;
}
