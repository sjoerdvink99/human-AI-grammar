// The single model entry point on the client. Every model step in the design goes through callModel().
//  - model_1 decompose  → local DSP stand-in (the Claude Code CLI cannot take audio input)
//  - model_2 extract    → backend /api/model → Claude Code CLI (default), local Viterbi tracker as fallback
import type { PitchFrame, StereoAudio, Track, ProgressFn } from '../types';
import { separateCentre } from '../dsp/separate';
import { type CandidateFrame, trackPitch } from '../dsp/pitch';

export type PitchProvider = 'claude' | 'local';

const store = typeof localStorage !== 'undefined' ? localStorage : null;
let pitchProvider: PitchProvider = (store?.getItem('pitchProvider') as PitchProvider) || 'claude';
export const getPitchProvider = () => pitchProvider;
export function setPitchProvider(p: PitchProvider) {
  pitchProvider = p;
  store?.setItem('pitchProvider', p);
}

interface ModelOps {
  decompose: { input: { audio: StereoAudio; onProgress?: ProgressFn }; output: { voice: Track; instrument: Track } };
  extractPitch: { input: { frames: CandidateFrame[] }; output: { pitch: PitchFrame[]; provider: string } };
}

async function remote<T>(op: string, input: unknown): Promise<T> {
  const res = await fetch('/api/model', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ op, input }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || `model call failed (${res.status})`);
  return body.output as T;
}

export async function callModel<K extends keyof ModelOps>(op: K, input: ModelOps[K]['input']): Promise<ModelOps[K]['output']> {
  if (op === 'decompose') {
    const i = input as ModelOps['decompose']['input'];
    return (await separateCentre(i.audio, i.onProgress)) as ModelOps[K]['output'];
  }
  if (op === 'extractPitch') {
    const { frames } = input as ModelOps['extractPitch']['input'];
    if (pitchProvider === 'claude' && frames.some((f) => f.c.length > 0)) {
      try {
        const out = await remote<{ f0: number[] }>('extractPitch', {
          frames: frames.map((f) => ({ t: f.t, db: f.db, c: f.c })),
        });
        if (out.f0.length !== frames.length) throw new Error('length mismatch');
        const pitch = frames.map((f, i) => {
          const hz = out.f0[i];
          const cand = f.c.find((c) => c[0] === hz);
          return { t: f.t, f0: hz, conf: cand ? cand[1] : 0 };
        });
        return { pitch, provider: 'claude' } as ModelOps[K]['output'];
      } catch (err) {
        console.warn('Claude pitch extraction failed, falling back to local tracker', err);
        return { pitch: trackPitch(frames), provider: 'local (fallback)' } as ModelOps[K]['output'];
      }
    }
    return { pitch: trackPitch(frames), provider: 'local' } as ModelOps[K]['output'];
  }
  throw new Error(`unknown model op ${op}`);
}
