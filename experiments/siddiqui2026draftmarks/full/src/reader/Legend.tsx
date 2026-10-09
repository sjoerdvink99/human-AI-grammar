import type { ProcessSchema, ReaderRole } from '../../shared/types';
import { CrumbsGlyph, GlueGlyph } from './Marks';

export function SummaryBar({ schema }: { schema: ProcessSchema }) {
  const { aiShare, tracesShown, discarded, labelCounts } = schema.summary;
  return (
    <section className="summary">
      <h3>This document</h3>
      <div className="share-bar" title={`${Math.round(aiShare * 100)}% of the characters come from AI output`}>
        <div style={{ width: `${Math.round(aiShare * 100)}%` }} />
      </div>
      <p><strong>{Math.round(aiShare * 100)}%</strong> of the text is AI-written (incl. revised AI text)</p>
      <p>{tracesShown} AI interaction{tracesShown === 1 ? '' : 's'} shown{discarded ? ` · ${discarded} discarded suggestion${discarded === 1 ? '' : 's'}` : ''}</p>
      {Object.keys(labelCounts).length > 0 && (
        <ul className="label-counts">
          {Object.entries(labelCounts).map(([l, n]) => (
            <li key={l}><span className="feedback-label">{l}</span> × {n}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Legend({ role }: { role: ReaderRole }) {
  return (
    <section className="legend">
      <h3>How to read the marks</h3>
      <dl>
        <dt><span className="passage tape">tape</span></dt>
        <dd>Masking tape: text the AI wrote.{role !== 'general_reader' && ' Stacked layers mean it was regenerated or revised; click to see earlier versions.'}</dd>
        {role !== 'general_reader' && (
          <>
            <dt><span className="passage tape" style={{ textShadow: '0 0 4px rgba(70,70,70,.6)' }}>smudge</span></dt>
            <dd>Smudge: the writer reworked the AI text; darker means more changed.</dd>
          </>
        )}
        <dt><CrumbsGlyph /></dt>
        <dd>Eraser crumbs: click to see the prompt the writer gave the AI.</dd>
        {role === 'teacher' && (
          <>
            <dt><GlueGlyph count={1} /></dt>
            <dd>Residual glue: AI text that was discarded or later removed; click to see it.</dd>
          </>
        )}
        {role !== 'general_reader' && (
          <>
            <dt><span className="feedback-label">label</span></dt>
            <dd>Kind of AI help, classified by a language model.</dd>
          </>
        )}
        <dt><span className="ghost-rationale inline-demo">blue</span></dt>
        <dd>Blue ghost text: the writer’s explanation of a decision.</dd>
      </dl>
      <p className="muted small">Revealed text disappears on Esc or a click elsewhere.</p>
    </section>
  );
}
