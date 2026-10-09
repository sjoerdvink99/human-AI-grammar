// tool_3: interactive text visualization renderer.
//   process 2: [tool_3 translate] process_schema -> annotated_document_1
//   process 3: [human select] eraser crumbs (prompt_mark) -> [tool_3 extract] prompt -> [tool_3 translate] ghost text
//   process 4: [human select] tape / glue (revision_mark) -> [tool_3 extract] ai_output -> [tool_3 translate] exposed text
//   process 5: [human select] any mark (annotation_target) in annotate mode
import { Fragment, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import type { Mark, ProcessSchema } from '../../shared/types';
import { CrumbsGlyph, GlueGlyph } from './Marks';

/** the selection representations: prompt_mark, revision_mark, annotation_target */
export type MarkSelection =
  | { kind: 'prompt_mark'; traceId: string }
  | { kind: 'revision_mark'; traceId: string; mark: 'masking_tape' | 'residual_glue' };

const LABEL_TEXT: Record<string, string> = {
  generation: 'generated', paraphrase: 'paraphrased', polish: 'polished', expansion: 'expanded',
  summary: 'summarized', ideation: 'ideas', critique: 'feedback', other: 'other',
};

interface Props {
  schema: ProcessSchema;
  /** annotate = process 5: clicking a mark selects an annotation_target instead of revealing */
  mode: 'read' | 'annotate';
  onAnnotate?: (traceId: string) => void;
  /** rendered inline after the trace that is the current annotation target */
  annotationSlot?: { traceId: string; node: ReactNode };
}

export function AnnotatedDocument({ schema, mode, onAnnotate, annotationSlot }: Props) {
  const [selected, setSelected] = useState<MarkSelection | null>(null);

  // "temporarily displays": revealed text goes away with Escape or a click elsewhere
  useEffect(() => {
    const close = (e: KeyboardEvent | MouseEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as HTMLElement).closest('.mark, .ghost')) setSelected(null);
    };
    addEventListener('keydown', close);
    addEventListener('mousedown', close);
    return () => { removeEventListener('keydown', close); removeEventListener('mousedown', close); };
  }, []);
  useEffect(() => setSelected(null), [schema.role]);

  const marksOf = (traceId: string) => schema.traces[traceId]?.marks ?? [];
  const find = (traceId: string, type: Mark['type']) => marksOf(traceId).find((m) => m.type === type);

  const select = (sel: MarkSelection) => {
    if (mode === 'annotate') return onAnnotate?.(sel.traceId);
    setSelected((cur) => (cur && cur.traceId === sel.traceId && cur.kind === sel.kind && (cur.kind === 'prompt_mark' || (sel.kind === 'revision_mark' && cur.mark === sel.mark)) ? null : sel));
  };

  const tapeRevealable = (traceId: string) => {
    const t = schema.traces[traceId];
    return !!t && (t.earlierGenerations.length > 0 || !!t.originalOutput || t.passageVersions.length > 0);
  };

  // last segment of each trace: crumbs / glue / ghost text are placed after it
  const lastSegment = new Map<string, string>();
  schema.paragraphs.forEach((p) => p.segments.forEach((s, i) => s.traceId && lastSegment.set(s.traceId, `${p.index}:${i}`)));

  const markButtons = (traceId: string) => {
    const crumbs = find(traceId, 'eraser_crumbs');
    const glue = find(traceId, 'residual_glue');
    const label = schema.traces[traceId]?.feedbackLabel;
    const hasRationale = !!schema.traces[traceId]?.rationale;
    return (
      <span className="mark-cluster">
        {crumbs && (
          <button className="mark crumbs" title="Eraser crumbs — show the prompt behind this passage" onClick={() => select({ kind: 'prompt_mark', traceId })}>
            <CrumbsGlyph />
          </button>
        )}
        {glue && (
          <button className="mark glue" title="Residual glue — show discarded AI suggestions" onClick={() => select({ kind: 'revision_mark', traceId, mark: 'residual_glue' })}>
            <GlueGlyph count={schema.traces[traceId].discarded.length} />
          </button>
        )}
        {label && <span className="feedback-label" title="Kind of AI help (model_2)">{LABEL_TEXT[label]}</span>}
        {hasRationale && mode === 'annotate' && <span className="has-rationale" title="Has a rationale">✎</span>}
      </span>
    );
  };

  /** tool_3 extract + translate: the revealed content for the current selection */
  const ghost = (traceId: string) => {
    if (annotationSlot?.traceId === traceId) return annotationSlot.node;
    if (!selected || selected.traceId !== traceId) return null;
    const t = schema.traces[traceId];
    if (selected.kind === 'prompt_mark') {
      return (
        <span className="ghost ghost-prompt">
          <span className="ghost-tag">prompt</span>“{t.prompt}”
          {t.rationale && (
            <span className="ghost-rationale"><span className="ghost-tag">writer’s rationale</span>{t.rationale}</span>
          )}
        </span>
      );
    }
    if (selected.mark === 'residual_glue') {
      return (
        <span className="ghost ghost-discarded">
          {t.discarded.map((d, i) => (
            <span key={i} className="ghost-item"><span className="ghost-tag">discarded AI text</span>{d}</span>
          ))}
        </span>
      );
    }
    return (
      <span className="ghost ghost-earlier">
        {t.earlierGenerations.map((d, i) => (
          <span key={`g${i}`} className="ghost-item"><span className="ghost-tag">earlier AI generation {i + 1}</span>{d}</span>
        ))}
        {t.originalOutput && <span className="ghost-item"><span className="ghost-tag">AI text as first inserted</span>{t.originalOutput}</span>}
        {t.passageVersions.map((d, i) => (
          <span key={`v${i}`} className="ghost-item"><span className="ghost-tag">revision {i + 1}</span>{d}</span>
        ))}
      </span>
    );
  };

  const renderPassage = (text: string, traceId: string, key: string) => {
    const tape = find(traceId, 'masking_tape');
    const smudge = find(traceId, 'smudge');
    const clickable = mode === 'annotate' || tapeRevealable(traceId);
    const layers = tape?.layers ?? 1;
    const style: CSSProperties = {};
    if (layers > 1) {
      style.boxShadow = Array.from({ length: layers - 1 }, (_, i) => `${(i + 1) * 3}px ${-(i + 1) * 3}px 0 rgba(214, 192, 128, ${0.75 - i * 0.12})`).join(', ');
    }
    if (smudge?.intensity) {
      const k = smudge.intensity;
      style.textShadow = `0 0 ${2 + 5 * k}px rgba(70, 70, 70, ${0.25 + 0.5 * k})`;
      style.backgroundImage = `radial-gradient(ellipse at 40% 60%, rgba(90,90,90,${0.08 + 0.2 * k}), transparent 70%)`;
    }
    const isOpen = selected?.kind === 'revision_mark' && selected.traceId === traceId && selected.mark === 'masking_tape';
    return (
      <span
        key={key}
        className={`passage ${tape ? 'tape' : ''} ${clickable ? 'mark clickable' : ''} ${isOpen ? 'open' : ''}`}
        style={style}
        data-layers={layers}
        title={tape ? `AI-written passage${layers > 1 ? ` · ${layers} layers` : ''}${smudge ? ` · ${Math.round((smudge.intensity ?? 0) * 100)}% revised by the writer` : ''}` : undefined}
        onClick={clickable ? () => select({ kind: 'revision_mark', traceId, mark: 'masking_tape' }) : undefined}
      >
        {text}
      </span>
    );
  };

  return (
    <article className="annotated-document">
      <h1 className="doc-title">{schema.title}</h1>
      {schema.paragraphs.map((p) => {
        // marks of never-inserted AI output sit at a character offset: give each anchor to the segment
        // that contains it (plain text is split there; inside a passage they follow the passage)
        const nodes: ReactNode[] = [];
        const hosted = new Map<number, { offset: number; traceId: string }[]>();
        {
          let start = 0;
          const remaining = [...p.anchors].sort((a, b) => a.offset - b.offset);
          p.segments.forEach((s, i) => {
            const end = start + s.text.length;
            const last = i === p.segments.length - 1;
            const mine = remaining.filter((a) => a.offset <= end || last);
            remaining.splice(0, mine.length);
            hosted.set(i, mine.map((a) => ({ ...a, offset: Math.max(0, Math.min(a.offset - start, s.text.length)) })));
            start = end;
          });
        }
        const anchorMarks = (a: { traceId: string }) => (
          <Fragment key={`a${a.traceId}`}>{markButtons(a.traceId)}{ghost(a.traceId)}</Fragment>
        );
        p.segments.forEach((s, i) => {
          const anchors = hosted.get(i) ?? [];
          if (s.traceId) {
            nodes.push(renderPassage(s.text, s.traceId, `s${i}`));
            if (lastSegment.get(s.traceId) === `${p.index}:${i}`) {
              nodes.push(<Fragment key={`m${i}`}>{markButtons(s.traceId)}{ghost(s.traceId)}</Fragment>);
            }
            anchors.forEach((a) => nodes.push(anchorMarks(a)));
          } else {
            let pos = 0;
            for (const a of anchors) {
              nodes.push(<Fragment key={`b${i}-${a.traceId}`}>{s.text.slice(pos, a.offset)}</Fragment>);
              pos = a.offset;
              nodes.push(anchorMarks(a));
            }
            nodes.push(<Fragment key={`t${i}`}>{s.text.slice(pos)}</Fragment>);
          }
        });
        return <p key={p.index}>{nodes}</p>;
      })}
      {schema.margin.length > 0 && (
        <aside className="margin-traces">
          <h3>AI suggestions that could not be placed in the final text</h3>
          {schema.margin.map((id) => (
            <div key={id}>{markButtons(id)}{ghost(id)}</div>
          ))}
        </aside>
      )}
    </article>
  );
}
