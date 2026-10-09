// Timeline of recorded segments: scene_motion + motion_sentence. Process 8 (edit text) and process 10 (delete → regenerate).
import { useEffect, useState } from 'react';
import { topActions } from '../../shared/actions.ts';
import { FPS, Segment, Setting, Story } from '../../shared/types.ts';

interface Props {
  story: Story;
  setting: Setting;
  currentSeg: number | null;
  busy: Record<string, string>;
  onSelect: (i: number) => void;
  onEdit: (i: number, text: string) => void;
  onDeleteSentence: (i: number) => void;
  onRegenerate: (i: number) => void;
}

function SentenceBox({ seg, onCommit }: { seg: Segment; onCommit: (t: string) => void }) {
  const [text, setText] = useState(seg.sentence);
  useEffect(() => setText(seg.sentence), [seg.sentence]);
  return (
    <textarea
      className="sentence"
      rows={3}
      value={text}
      placeholder="(no sentence)"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== seg.sentence && onCommit(text)}
    />
  );
}

export function Timeline({ story, setting, currentSeg, busy, onSelect, onEdit, onDeleteSentence, onRegenerate }: Props) {
  if (story.segments.length === 0)
    return <div className="timeline empty">The timeline is empty. Drag a character on the stage, or write a sentence first.</div>;
  return (
    <div className="timeline">
      {story.segments.map((seg, i) => {
        const step = busy[seg.id];
        const secs = seg.motion.A.length / FPS;
        const act = seg.action ? topActions(seg.action, 1)[0] : null;
        return (
          <div
            key={seg.id}
            className={`segment ${currentSeg === i ? 'current' : ''}`}
            style={{ flexBasis: `${Math.max(190, secs * 55)}px` }}
          >
            <div className="segment-head" onClick={() => onSelect(i)} title="Jump to this segment">
              <span className="seg-index">#{i + 1}</span>
              <span className="seg-meta">
                {secs.toFixed(1)}s · {seg.source === 'motion-first' ? 'motion→text' : 'text→motion'}
                {act && seg.active && ` · ${setting.characters[seg.active].name} ${act.name}`}
              </span>
            </div>
            {step ? (
              <div className="seg-busy"><span className="spinner" /> {step}</div>
            ) : seg.sentence ? (
              <>
                <SentenceBox seg={seg} onCommit={(t) => onEdit(i, t)} />
                <div className="seg-actions">
                  <button className="small ghost" onClick={() => onDeleteSentence(i)} title="process 10: delete sentence">✕ Delete sentence</button>
                  {seg.sentenceHistory.length > 0 && <span className="muted">{seg.sentenceHistory.length} earlier version(s)</span>}
                </div>
              </>
            ) : (
              <div className="seg-empty">
                <SentenceBox seg={seg} onCommit={(t) => onEdit(i, t)} />
                <button className="small" onClick={() => onRegenerate(i)} title="process 10: [model_1 extract] … [model_6 generate]~">↻ Regenerate sentence</button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
