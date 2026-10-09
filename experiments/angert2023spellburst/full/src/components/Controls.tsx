/**
 * Processes 4–7: semantic_controls and global_controls (sliders). Slider changes are
 * semantic/global_parameter_values; tool_1 modify rewrites the declaration in the code.
 */
import { useEffect, useRef, useState } from 'react';
import { defaultRange, extractGlobals, setGlobalValue, type GlobalVar } from '../globals.ts';
import type { SemanticMapping } from '../types.ts';

interface Props {
  code: string;
  semanticMap?: SemanticMapping[];
  onCodeChange: (code: string) => void;
}

function Slider(props: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  const [local, setLocal] = useState(props.value);
  useEffect(() => setLocal(props.value), [props.value]);
  // Commit to the code shortly after the last movement so the iframe isn't reloaded on every pixel.
  useEffect(() => {
    if (local === props.value) return;
    const t = setTimeout(() => props.onChange(local), 120);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [local]);
  const digits = props.step >= 1 ? 0 : props.step >= 0.1 ? 1 : props.step >= 0.01 ? 2 : 3;
  return (
    <label className="slider" title={props.hint}>
      <span className="slider-label">{props.label}</span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={local}
        onChange={(e) => setLocal(Number(e.target.value))}
      />
      <span className="slider-value">{local.toFixed(digits)}</span>
    </label>
  );
}

export function Controls({ code, semanticMap, onCodeChange }: Props) {
  // Process 6: tool_1 extract → global_variables
  const globals = extractGlobals(code);
  const byName = new Map(globals.map((g) => [g.name, g]));
  const semantic = (semanticMap ?? []).filter((m) => byName.has(m.variable));
  const semanticVars = new Set(semantic.map((m) => m.variable));
  const others = globals.filter((g) => !semanticVars.has(g.name));

  // Ranges are fixed the first time a variable is seen so they don't move while dragging.
  // (The parent keys this component by sketch id, which resets the ranges per sketch.)
  const ranges = useRef(new Map<string, ReturnType<typeof defaultRange>>());
  const rangeOf = (g: GlobalVar) => {
    if (!ranges.current.has(g.name)) ranges.current.set(g.name, defaultRange(g));
    return ranges.current.get(g.name)!;
  };

  const set = (name: string, v: number) => onCodeChange(setGlobalValue(code, name, v));

  return (
    <>
      {semantic.length > 0 && (
        <section>
          <h4>Semantic sliders</h4>
          <p className="muted small">Each slider controls a phrase from the prompt.</p>
          {semantic.map((m) => {
            const g = byName.get(m.variable) as GlobalVar;
            const step = g.isInt ? 1 : (m.max - m.min) / 200;
            return (
              <Slider
                key={m.variable}
                label={`“${m.phrase}”`}
                hint={`${m.variable}: ${m.description}`}
                value={g.value}
                min={Math.min(m.min, g.value)}
                max={Math.max(m.max, g.value)}
                step={step}
                onChange={(v) => set(m.variable, v)}
              />
            );
          })}
        </section>
      )}
      <section>
        <h4>Global variables</h4>
        {others.length === 0 && (
          <p className="muted small">No top-level numeric globals (e.g. <code>let speed = 2;</code>) in this sketch.</p>
        )}
        {others.map((g) => {
          const r = rangeOf(g);
          return (
            <Slider
              key={g.name}
              label={g.name}
              hint={g.comment}
              value={g.value}
              min={Math.min(r.min, g.value)}
              max={Math.max(r.max, g.value)}
              step={r.step}
              onChange={(v) => set(g.name, v)}
            />
          );
        })}
      </section>
    </>
  );
}
