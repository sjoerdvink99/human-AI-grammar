// The four coordinated views. Rendered from tool_2 output: r8, r10, r12, r16 (whole session) or r8_2 … r16_2 (selected window).
import type { SessionState } from '../../shared/types.ts';
import type { Derived } from '../../shared/tool2.ts';
import { sessionDuration } from '../../shared/tool2.ts';
import { MovementView } from './MovementView.tsx';
import { MapView } from './MapView.tsx';
import { NetworkView } from './NetworkView.tsx';
import { DialogueView } from './DialogueView.tsx';

export interface ViewProps {
  d: Derived;
  participants: string[];
  color: (p: string) => string;
  picked: string[];
  onPick: (p: string) => void;
}

export function ViewsGrid(props: ViewProps & { s: SessionState }) {
  const { s, ...v } = props;
  const domain = v.d.window ?? { start: 0, end: Math.max(1, sessionDuration(s)) };
  return (
    <div className="grid">
      <MovementView {...v} domain={domain} />
      <MapView {...v} floorPlan={s.floorPlan} />
      <NetworkView {...v} />
      <DialogueView {...v} hasSpeech={s.utterances.length > 0} />
    </div>
  );
}

export function Legend({ participants, color, picked, onPick }: Pick<ViewProps, 'participants' | 'color' | 'picked' | 'onPick'>) {
  return (
    <div className="legend">
      {participants.map((p) => (
        <button key={p} className={`chip ${picked.includes(p) ? 'on' : ''}`} style={{ borderColor: color(p) }} onClick={() => onPick(p)}>
          <i style={{ background: color(p) }} /> {p}
        </button>
      ))}
    </div>
  );
}
