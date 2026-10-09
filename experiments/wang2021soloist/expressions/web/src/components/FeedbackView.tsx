import { useEffect, useState } from 'react';
import type { Feedback } from '../types';
import { PianoRoll } from './PianoRoll';
import { playTrack } from '../audio/player';

const KIND_LABEL = { sharp: 'too high', flat: 'too low', missed: 'missing / unvoiced', extra: 'extra singing' } as const;

/**
 * P4 tool_2 compose → feedback_1: target vs performed pitch with error intervals, plus playback of the recording.
 * P5 human modify: self-assessment of the score (score_1 → score_2).
 */
export function FeedbackView({ feedback, width, onSelfScore, onPlayWithBacking }: {
  feedback: Feedback;
  width: number;
  onSelfScore: (score: number | undefined) => void;
  onPlayWithBacking: () => void;
}) {
  const { attempt, region, target, detected, recording, offset } = feedback;
  const [self, setSelf] = useState<number>(attempt.selfScore ?? attempt.score);
  useEffect(() => setSelf(attempt.selfScore ?? attempt.score), [attempt.id, attempt.selfScore, attempt.score]);
  const dur = region.end - region.start;
  const shifted = detected.map((p) => ({ ...p, t: p.t - offset }));
  const performed = attempt.performed.map((n) => ({ ...n, start: n.start - offset, end: n.end - offset }));
  const scoreClass = (s: number) => (s >= 80 ? 'good' : s >= 50 ? 'ok' : 'bad');
  return (
    <div className="feedback">
      <div className="score-row">
        <div className={`score ${scoreClass(attempt.score)}`}>
          <span>{attempt.score}</span><small>pitch score</small>
        </div>
        {attempt.selfScore !== undefined && (
          <div className={`score ${scoreClass(attempt.selfScore)}`}>
            <span>{attempt.selfScore}</span><small>your score</small>
          </div>
        )}
        <div className="score-actions">
          <button onClick={() => playTrack(recording, 0)}>▶ My recording</button>
          <button onClick={onPlayWithBacking}>▶ Mine + backing</button>
          <div className="muted small">pitch via {attempt.pitchProvider} · aligned {offset >= 0 ? '+' : ''}{(offset * 1000).toFixed(0)} ms</div>
        </div>
      </div>
      <PianoRoll t0={0} t1={dur} notes={target} pitch={shifted} performed={performed} errors={attempt.errors} width={width} height={200} octaveAlign />
      <div className="legend small">
        <span><i style={{ background: '#5b6b7f' }} />target</span>
        <span><i style={{ background: '#e0601a' }} />your pitch</span>
        <span><i style={{ background: 'rgba(214,69,65,.5)' }} />too high</span>
        <span><i style={{ background: 'rgba(52,120,220,.5)' }} />too low</span>
        <span><i style={{ background: 'rgba(120,120,120,.5)' }} />missed</span>
      </div>
      {attempt.errors.length > 0 && (
        <ul className="errors">
          {attempt.errors.slice(0, 8).map((e, i) => (
            <li key={i}>
              <b>{e.start.toFixed(1)}–{e.end.toFixed(1)} s</b> {KIND_LABEL[e.kind]}
              {e.cents ? ` (${e.cents > 0 ? '+' : ''}${e.cents} cents)` : ''}
            </li>
          ))}
          {attempt.errors.length > 8 && <li className="muted">…and {attempt.errors.length - 8} more</li>}
        </ul>
      )}
      <div className="self-assess">
        <label>
          Self-assessment: <b>{self}</b>
          <input type="range" min={0} max={100} value={self} onChange={(e) => setSelf(Number(e.target.value))} />
        </label>
        <button onClick={() => onSelfScore(self)}>Apply my score</button>
        {attempt.selfScore !== undefined && <button className="link" onClick={() => onSelfScore(undefined)}>reset</button>}
      </div>
    </div>
  );
}
