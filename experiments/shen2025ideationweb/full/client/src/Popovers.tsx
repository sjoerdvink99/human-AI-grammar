import { useState } from 'react';
import type { Idea, OFBS } from '../../shared/types.ts';
import { IdeaForm } from './IdeaForm.tsx';

type Pt = { x: number; y: number };

function Shell({ screen, title, onClose, children }: { screen: Pt; title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="popover" style={{ left: Math.max(8, screen.x - 10), top: Math.max(8, screen.y - 10) }}>
      <div className="popover-head">
        <strong>{title}</strong>
        <button className="icon" onClick={onClose} aria-label="Close">×</button>
      </div>
      {children}
    </div>
  );
}

function ModeToggle<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="toggle" role="radiogroup">
      {options.map(([v, label]) => (
        <button key={v} role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{label}</button>
      ))}
    </div>
  );
}

/**
 * Processes 2 and 3: double-click on empty canvas.
 * 'ai'    -> new_creation_request ([human specify]) then model generation
 * 'human' -> human_creation_mode ([human specify]) then the four-field form ([human generate])
 */
export function CreatePopover({ screen, onClose, onAI, onHuman }: {
  screen: Pt;
  onClose: () => void;
  onAI: () => void;
  onHuman: (idea: OFBS) => void;
}) {
  const [mode, setMode] = useState<'ai' | 'human'>('ai');
  return (
    <Shell screen={screen} title="New independent idea" onClose={onClose}>
      <ModeToggle value={mode} onChange={setMode} options={[['ai', 'AI creation'], ['human', 'Human creation']]} />
      {mode === 'ai' ? (
        <div className="popover-body">
          <p className="muted">The model generates one new idea for the design task, unconnected to existing ideas.</p>
          <button className="primary" autoFocus onClick={onAI}>Generate idea</button>
        </div>
      ) : (
        <IdeaForm submitLabel="Add idea" onSubmit={onHuman} />
      )}
    </Shell>
  );
}

/**
 * Processes 4 and 5: after selecting a source idea (double-click) and dragging away from it.
 * 'ai'    -> target_distance ([human specify]) then analogy generation
 * 'human' -> human_reasoning_mode ([human specify]) then the four-field form ([human generate])
 */
export function ExtendPopover({ screen, source, distance, onClose, onAI, onHuman }: {
  screen: Pt;
  source: Idea;
  distance: number;
  onClose: () => void;
  onAI: (targetDistance: number) => void;
  onHuman: (idea: OFBS) => void;
}) {
  const [mode, setMode] = useState<'ai' | 'human'>('ai');
  const [d, setD] = useState(distance);
  return (
    <Shell screen={screen} title={`Extend #${source.order}: ${source.object.slice(0, 40)}${source.object.length > 40 ? '…' : ''}`} onClose={onClose}>
      <ModeToggle value={mode} onChange={setMode} options={[['ai', 'AI analogy'], ['human', 'Human reasoning']]} />
      {mode === 'ai' ? (
        <div className="popover-body">
          <label className="distance">
            <span>Analogical distance <b>{d.toFixed(2)}</b></span>
            <input type="range" min={0} max={1} step={0.01} value={d} onChange={(e) => setD(Number(e.target.value))} />
            <span className="scale"><span>near</span><span>far</span></span>
          </label>
          <button className="primary" autoFocus onClick={() => onAI(d)}>Generate analogy</button>
        </div>
      ) : (
        <>
          <p className="muted small">Write a related idea. Its analogical distance to the source will be computed from text embeddings.</p>
          <IdeaForm submitLabel="Add derived idea" onSubmit={onHuman} />
        </>
      )}
    </Shell>
  );
}
