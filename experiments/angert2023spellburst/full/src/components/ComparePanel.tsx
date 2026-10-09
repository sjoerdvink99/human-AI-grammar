/**
 * Process 12: shows comparison_summary next to the compared sketches.
 * Process 13: reuse the summary to formulate a modification prompt for a chosen target sketch.
 */
import { useState } from 'react';
import type { ComparisonSummary, SketchNode } from '../types.ts';

export interface Comparison {
  sketchIds: string[];
  titles: string[];
  status: 'loading' | 'done' | 'failed';
  summary?: ComparisonSummary;
  error?: string;
}

interface Props {
  comparison: Comparison;
  sketches: Record<string, SketchNode>;
  onApply: (targetId: string, prompt: string) => void;
  onRetry: () => void;
  onClose: () => void;
}

export function ComparePanel({ comparison, sketches, onApply, onRetry, onClose }: Props) {
  const alive = comparison.sketchIds.filter((id) => sketches[id]);
  const [target, setTarget] = useState(alive[0] ?? '');
  const [prompt, setPrompt] = useState('');
  const use = (text: string) => setPrompt((p) => (p ? `${p}\n${text}` : text));

  return (
    <div className="compare-panel">
      <header>
        <strong>Compare:</strong> {comparison.titles.map((t) => `“${t}”`).join(' vs ')}
        <button className="icon" onClick={onClose} title="Close">
          ✕
        </button>
      </header>
      {comparison.status === 'loading' && (
        <div className="muted">
          <span className="spinner small" /> Comparing source code…
        </div>
      )}
      {comparison.status === 'failed' && (
        <div className="error-text">
          {comparison.error} <button onClick={onRetry}>Retry</button>
        </div>
      )}
      {comparison.summary && (
        <>
          {(['semantic', 'visual', 'code'] as const).map((k) => (
            <div key={k} className="compare-section">
              <div className="compare-head">
                <h4>{k === 'semantic' ? 'Semantic' : k === 'visual' ? 'Visual properties' : 'Code'}</h4>
                <button className="small" onClick={() => use(comparison.summary![k])} title="Add to prompt below">
                  use ↓
                </button>
              </div>
              <p>{comparison.summary![k]}</p>
            </div>
          ))}
          <div className="compare-reuse">
            <h4>Modify using the comparison</h4>
            <div className="target-choice">
              Target:
              {alive.map((id) => (
                <label key={id}>
                  <input type="radio" checked={target === id} onChange={() => setTarget(id)} />{' '}
                  {sketches[id].title}
                </label>
              ))}
            </div>
            <textarea
              rows={4}
              value={prompt}
              placeholder="Use the text above to write a modification, e.g. “Give it the warm orange palette that the other sketch uses.”"
              onChange={(e) => setPrompt(e.target.value)}
            />
            <button
              className="primary"
              disabled={!prompt.trim() || !sketches[target]}
              onClick={() => {
                onApply(target, prompt.trim());
                setPrompt('');
              }}
            >
              Generate modified sketch
            </button>
          </div>
        </>
      )}
    </div>
  );
}
