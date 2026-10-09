// P12 output (comparison_summary) and P13: select a compared sketch as target, specify a modification.
import { useState } from 'react';
import type { History } from '../types';
import { getNode, nodeRendering } from '../history';
import PromptInput from './PromptInput';
import { nodeCode } from '../history';

export interface ComparisonState {
  ids: string[];
  summary: string | null;
  loading: boolean;
  error: string | null;
}

interface Props {
  history: History;
  comparison: ComparisonState;
  onClose: () => void;
  onModify: (targetId: string, prompt: string) => void;
}

export default function ComparisonPanel({ history, comparison, onClose, onModify }: Props) {
  const [targetId, setTargetId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('');
  const target = targetId ? getNode(history, targetId) : undefined;
  return (
    <div className="comparison-panel">
      <div className="panel-head">
        <h3>Comparison</h3>
        <button className="link" onClick={onClose}>
          ✕ close
        </button>
      </div>
      <div className="compare-sketches">
        {comparison.ids.map((id, i) => {
          const n = getNode(history, id);
          if (!n) return null;
          const r = nodeRendering(n);
          return (
            <button
              key={id}
              className={`compare-item ${targetId === id ? 'selected' : ''}`}
              onClick={() => setTargetId(targetId === id ? null : id)}
              title="Select as the sketch to modify"
            >
              <span className="compare-letter">Sketch {String.fromCharCode(65 + i)}</span>
              {r.image ? <img src={r.image} alt="" /> : <div className="thumb-empty">—</div>}
              <span className="small">{n.title}</span>
            </button>
          );
        })}
      </div>
      <div className="summary">
        {comparison.loading && (
          <div className="muted">
            <span className="spinner" /> Comparing sketches…
          </div>
        )}
        {comparison.error && <div className="error-box">{comparison.error}</div>}
        {comparison.summary && <div className="summary-text">{comparison.summary}</div>}
      </div>
      {comparison.summary && (
        <div className="compare-modify">
          {target ? (
            <>
              <div className="small">
                Modify <b>{target.title}</b> based on what you learned:
              </div>
              <PromptInput
                value={prompt}
                onChange={setPrompt}
                code={nodeCode(target)}
                placeholder="e.g. use the colour palette of Sketch B"
                onSubmit={() => prompt.trim() && onModify(target.id, prompt.trim())}
              />
              <button className="primary" disabled={!prompt.trim()} onClick={() => onModify(target.id, prompt.trim())}>
                Modify Sketch {String.fromCharCode(65 + comparison.ids.indexOf(target.id))}
              </button>
            </>
          ) : (
            <div className="small muted">Select one of the compared sketches above to modify it.</div>
          )}
        </div>
      )}
    </div>
  );
}
