import { useMemo, useRef, useState } from 'react';
import type { AppState, Essay } from '../../shared/types';
import { splitSentences } from '../../shared/similarity';
import { criterionColor } from '../api';
import EvidenceMap from './EvidenceMap';

interface Props {
  state: AppState;
  essay: Essay;
  activeConsiderationId: string | null;
  onSelectConsideration: (id: string | null) => void;
  onSetBaseline: () => void;
  benchmarking: boolean;
  onAddSnippet: (text: string) => void;
  essaySnippets: string[];
}

/** process 2: [tool_1 translate] → highlighted_essay_1 + evidence_map_1 */
export default function EssayView(p: Props) {
  const { state, essay, activeConsiderationId } = p;
  const ref = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<{ text: string; x: number; y: number } | null>(null);
  const [focusSentence, setFocusSentence] = useState<number | null>(null);

  const spans = state.evidenceSpans.filter((s) => s.essayId === essay.id);
  const active = state.considerations.find((c) => c.id === activeConsiderationId) ?? null;
  const isBaseline = state.baselineEssayId === essay.id;

  // paragraphs → sentence indices (same splitter as the server)
  const paragraphs = useMemo(() => {
    let i = 0;
    return essay.text
      .split(/\n\s*\n/)
      .map((para) => splitSentences(para).map(() => i++))
      .filter((p) => p.length);
  }, [essay]);

  const onMouseUp = (e: React.MouseEvent) => {
    const sel = window.getSelection();
    const text = sel?.toString().trim() ?? '';
    if (text.length > 3 && ref.current?.contains(sel!.anchorNode)) {
      const box = ref.current.getBoundingClientRect();
      setPending({ text, x: e.clientX - box.left, y: e.clientY - box.top + ref.current.scrollTop });
    } else setPending(null);
  };

  const scrollTo = (i: number) => {
    setFocusSentence(i);
    ref.current?.querySelector(`[data-s="${i}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => setFocusSentence(null), 1500);
  };

  return (
    <div className="essay-view">
      <div className="essay-head">
        <div>
          <h2>{essay.title}</h2>
          <span className="muted">{essay.student}</span>
        </div>
        <div className="row">
          {isBaseline ? (
            <span className="pill baseline">This is the baseline</span>
          ) : (
            <button onClick={p.onSetBaseline} disabled={p.benchmarking}>
              Set as baseline
            </button>
          )}
        </div>
      </div>

      <EvidenceMap
        state={state}
        essay={essay}
        activeConsiderationId={activeConsiderationId}
        onSelectConsideration={p.onSelectConsideration}
        onJump={scrollTo}
      />

      <div className="active-q">
        {active ? (
          <>
            <span className="dot" style={{ background: criterionColor(state, active.criterionId) }} />
            <strong>{active.question}</strong>{' '}
            <span className="muted">· {spans.filter((s) => s.considerationId === active.id).length} sentences</span>
            <button className="link" onClick={() => p.onSelectConsideration(null)}>
              show all evidence
            </button>
          </>
        ) : (
          <span className="muted small">
            Showing all evidence (tinted by criterion). Select a guiding question in the Rubric panel or the map above to focus on it. Select
            text to add it as a feedback excerpt.
          </span>
        )}
      </div>

      <div className="essay-text" ref={ref} onMouseUp={onMouseUp}>
        {paragraphs.map((idxs, pi) => (
          <p key={pi}>
            {idxs.map((i) => {
              const sentSpans = spans.filter((s) => s.sentenceIndex === i);
              const hit = active ? sentSpans.find((s) => s.considerationId === active.id) : undefined;
              const anyCrit = sentSpans[0] && state.considerations.find((c) => c.id === sentSpans[0].considerationId)?.criterionId;
              const color = hit ? criterionColor(state, active!.criterionId) : anyCrit ? criterionColor(state, anyCrit) : undefined;
              const cls = ['sent', hit ? 'hit' : '', !active && sentSpans.length ? 'tint' : '', focusSentence === i ? 'focus' : '', p.essaySnippets.some((x) => essay.sentences[i].includes(x) || x.includes(essay.sentences[i])) ? 'snipped' : '']
                .filter(Boolean)
                .join(' ');
              const tip = sentSpans
                .map((s) => `${state.considerations.find((c) => c.id === s.considerationId)?.question}\n→ ${s.rationale}`)
                .join('\n\n');
              return (
                <span
                  key={i}
                  data-s={i}
                  className={cls}
                  title={tip || undefined}
                  style={color ? ({ '--c': color } as React.CSSProperties) : undefined}
                >
                  {essay.sentences[i]}{' '}
                </span>
              );
            })}
          </p>
        ))}
        {pending && (
          <button
            className="floating"
            style={{ left: pending.x, top: pending.y + 8 }}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={() => {
              p.onAddSnippet(pending.text);
              setPending(null);
              window.getSelection()?.removeAllRanges();
            }}
          >
            + Add excerpt to feedback
          </button>
        )}
      </div>
    </div>
  );
}
