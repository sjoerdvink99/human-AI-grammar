import { describe, expect, it } from 'vitest';
import { extractCodeCooccurrences, extractPriorityBehaviours, extractSpeakingInteractions, videoExcerptFor } from '../server/analytics.ts';
import { DEFAULT_LAYOUT } from '../server/defaults.ts';
import type { PositionRow, Utterance } from '../server/types.ts';

const rows: PositionRow[] = [];
for (let t = 0; t < 10; t += 0.5) {
  rows.push({ t, student: 'a', x: 2, y: 5, orientation: 0 }); // in bed1, facing +x
  rows.push({ t, student: 'b', x: t < 5 ? 3.5 : 9, y: 5, orientation: 180 }); // bed1 then bed2
}

describe('tool_2 analytics', () => {
  it('priority behaviours split individual vs together', () => {
    const p = extractPriorityBehaviours(rows, DEFAULT_LAYOUT);
    expect(p.find((r) => r.task === 'primary' && r.mode === 'together')!.seconds).toBe(5);
    expect(p.find((r) => r.task === 'primary' && r.mode === 'individual')!.seconds).toBe(5);
    expect(p.find((r) => r.task === 'secondary' && r.mode === 'individual')!.seconds).toBe(5);
  });
  it('speaking interactions need proximity and facing', () => {
    const inter = extractSpeakingInteractions(rows, [{ student: 'a', start: 0, end: 10 }]);
    expect(inter).toEqual([{ from: 'a', to: 'b', seconds: 5 }]);
  });
  it('code co-occurrence counts pairs per window', () => {
    const u: Utterance[] = [
      { id: '1', student: 'a', start: 1, end: 2, text: '', code: 'task_allocation' },
      { id: '2', student: 'b', start: 3, end: 4, text: '', code: 'acknowledgement' },
      { id: '3', student: 'a', start: 40, end: 41, text: '', code: 'escalation' },
    ];
    const { counts, cooccurrences } = extractCodeCooccurrences(u);
    expect(counts.task_allocation).toBe(1);
    expect(cooccurrences).toEqual([{ a: 'task_allocation', b: 'acknowledgement', count: 1 }]);
  });
  it('video excerpt is 20 s, centred on an action and clamped', () => {
    expect(videoExcerptFor({ kind: 'action', start: 90, end: 110, label: '' }, 300)).toEqual({ start: 90, end: 110 });
    expect(videoExcerptFor({ kind: 'phase', start: 290, end: 300, label: '' }, 300)).toEqual({ start: 280, end: 300 });
  });
});
