import { useRef, useState } from 'react';
import type { Attempt, Feedback, Note, Region, Track, Tutorial } from '../types';
import { Player, audioCtx } from '../audio/player';
import { Recorder } from '../audio/recorder';
import { selectTargetNotes, evaluatePerformance } from '../pipeline/evaluate';
import { extractPitchSpan } from '../pipeline/extract';
import { pitchToNotes } from '../pipeline/notes';
import { PianoRoll } from './PianoRoll';
import { FeedbackView } from './FeedbackView';
import { effectiveScore } from '../pipeline/stages';

type Phase = 'idle' | 'listening' | 'recording' | 'analysing';
const LEAD_IN = 1.0;

/** P4: select region → target notes → reference playback → sing → record → detect → notes → evaluate → feedback. */
export function PracticePanel({ tutorial, region, player, attempts, feedback, width, playhead, onFeedback, onSelfScore }: {
  tutorial: Tutorial;
  region: Region;
  player: Player;
  attempts: Attempt[];
  feedback: Feedback | null;
  width: number;
  playhead: number;
  onFeedback: (f: Feedback) => void;
  onSelfScore: (attemptId: string, score: number | undefined) => void;
}) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [guide, setGuide] = useState(0.25);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<Recorder | null>(null);
  // tool_1 select: target_notes_1
  const target: Note[] = selectTargetNotes(region, tutorial.notes);
  const dur = region.end - region.start;

  // tool_2 execute: reference_playback_1
  const listen = async () => {
    setError(null);
    player.setMix({ voice: 1, instrument: 0.7 });
    player.onEnd = () => setPhase('idle');
    setPhase('listening');
    await player.play(region.start, region.end);
  };

  const stopAll = () => {
    player.stop();
    if (phase === 'recording') finish();
    else setPhase('idle');
  };

  // human generate + tool_2 execute: performance_audio_1 → recording_1
  const sing = async () => {
    setError(null);
    try {
      recorder.current = new Recorder();
      await recorder.current.open();
    } catch {
      setError('Microphone access was denied or is unavailable.');
      return;
    }
    player.setMix({ voice: guide, instrument: 0.8 });
    player.onEnd = () => finish();
    setPhase('recording');
    const from = Math.max(0, region.start - LEAD_IN);
    const when = await player.play(from, region.end + 0.3);
    recorder.current.start(when);
  };

  const finish = async () => {
    const rec = recorder.current;
    if (!rec) return;
    recorder.current = null;
    const raw = rec.stop();
    rec.close();
    player.stop();
    setPhase('analysing');
    try {
      const lead = Math.min(LEAD_IN, region.start);
      // crop so t=0 is the region start
      const skip = Math.round(lead * raw.sampleRate);
      const recording: Track = { samples: raw.samples.slice(skip), sampleRate: raw.sampleRate };
      // model_2 extract: recording_1 → detected_pitches_1 (times relative to region start)
      const { pitch: detected, provider } = await extractPitchSpan(recording, 0, recording.samples.length / recording.sampleRate, 0);
      // tool_1 translate: detected_pitches_1 → performed_notes_1
      const performed = pitchToNotes(detected, { quantize: false, minDur: 0.08 });
      // tool_1 evaluate: score_1 + error_intervals_1
      const { score, errors, offset } = evaluatePerformance(target, performed);
      const attempt: Attempt = {
        id: `a-${Date.now()}`,
        regionId: region.id,
        at: Date.now(),
        score,
        errors,
        performed,
        pitchProvider: provider,
      };
      // tool_2 compose: feedback_1
      onFeedback({ attempt, region, target, detected, recording, offset });
    } catch (e) {
      setError(String((e as Error).message || e));
    } finally {
      setPhase('idle');
    }
  };

  const playWithBacking = async () => {
    if (!feedback) return;
    player.setMix({ voice: 0, instrument: 0.7 });
    const c = audioCtx();
    const when = await player.play(Math.max(0, feedback.region.start - feedback.offset), feedback.region.end + 0.3);
    const s = c.createBufferSource();
    const b = c.createBuffer(1, feedback.recording.samples.length, feedback.recording.sampleRate);
    b.copyToChannel(feedback.recording.samples as Float32Array<ArrayBuffer>, 0);
    s.buffer = b;
    s.connect(c.destination);
    s.start(when);
  };

  const mine = attempts.filter((a) => a.regionId === region.id).sort((a, b) => a.at - b.at);
  const fbForRegion = feedback && feedback.region.id === region.id ? feedback : null;

  return (
    <div className="practice">
      <h3>{region.name} <span className="muted">{dur.toFixed(1)} s · {target.length} notes</span></h3>
      <PianoRoll t0={0} t1={dur} notes={target} width={width} height={130}
        playhead={playhead >= region.start && playhead <= region.end ? playhead - region.start : null} />
      <div className="row controls">
        <button onClick={listen} disabled={phase !== 'idle'}>🔊 Listen</button>
        <button className="primary" onClick={sing} disabled={phase !== 'idle' || target.length === 0}>🎤 Sing</button>
        <button onClick={stopAll} disabled={phase === 'idle' || phase === 'analysing'}>■ Stop</button>
        <label className="guide">Guide voice
          <input type="range" min={0} max={1} step={0.05} value={guide} onChange={(e) => setGuide(Number(e.target.value))} />
        </label>
      </div>
      {target.length === 0 && <p className="muted">This region has no reference notes to practise against.</p>}
      <p className="muted small">
        {phase === 'listening' && 'Playing the reference…'}
        {phase === 'recording' && `Recording — sing along after the ${LEAD_IN.toFixed(0)} s lead-in. Headphones recommended.`}
        {phase === 'analysing' && 'Analysing your pitch…'}
        {phase === 'idle' && 'Listen first, then press Sing. Use headphones so the backing track is not recorded.'}
      </p>
      {error && <p className="error">{error}</p>}
      {mine.length > 0 && (
        <div className="history">
          Attempts:{' '}
          {mine.map((a) => (
            <span key={a.id} className="chip" title={new Date(a.at).toLocaleTimeString()}>
              {effectiveScore(a)}{a.selfScore !== undefined ? '*' : ''}
            </span>
          ))}
        </div>
      )}
      {fbForRegion && (
        <FeedbackView
          feedback={fbForRegion}
          width={width}
          onSelfScore={(s) => onSelfScore(fbForRegion.attempt.id, s)}
          onPlayWithBacking={playWithBacking}
        />
      )}
    </div>
  );
}
