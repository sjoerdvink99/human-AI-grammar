// P5: r3_2 -> [human specify] r30 -> [tool modify] r3_3
import { useMemo, useState } from 'react';
import type { EditSpec } from '../../shared/types.ts';
import { applyEdit } from '../../shared/bulkEdit.ts';
import { diffLines } from '../../shared/diff.ts';
import { Code } from '../components/Code.tsx';
import { type AppState, currentVariants } from '../state.ts';

interface Props {
  state: AppState;
  setState: React.Dispatch<React.SetStateAction<AppState>>;
}

export function EditTab({ state, setState }: Props) {
  const variants = currentVariants(state);
  const [spec, setSpec] = useState<EditSpec>({ find: '', replace: '', regex: false, scope: 'all' }); // r30
  const [picked, setPicked] = useState<string[]>([]);

  const preview = useMemo(() => {
    try {
      return { ...applyEdit(variants, spec, picked) };
    } catch (e) {
      return { error: (e as Error).message, variants, changed: [] as string[] };
    }
  }, [variants, spec, picked]);

  return (
    <div className="two-col">
      <section className="panel">
        <h2>
          Bulk edit <span className="id">r30</span>
        </h2>
        <label>
          Find
          <input className="mono" value={spec.find} onChange={(e) => setSpec({ ...spec, find: e.target.value })} placeholder="e.g. toLowerCase()" />
        </label>
        <label>
          Replace with
          <input className="mono" value={spec.replace} onChange={(e) => setSpec({ ...spec, replace: e.target.value })} placeholder="e.g. toLocaleLowerCase()" />
        </label>
        <div className="row controls">
          <label className="inline">
            <input type="checkbox" checked={spec.regex} onChange={(e) => setSpec({ ...spec, regex: e.target.checked })} /> regular expression
          </label>
          <label>
            apply to
            <select value={spec.scope} onChange={(e) => setSpec({ ...spec, scope: e.target.value as EditSpec['scope'] })}>
              <option value="all">all variants</option>
              <option value="picked">checked variants only</option>
            </select>
          </label>
        </div>
        {spec.scope === 'picked' && (
          <div className="chips">
            {variants.map((v) => (
              <label key={v.id} className="inline tag">
                <input type="checkbox" checked={picked.includes(v.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, v.id] : picked.filter((p) => p !== v.id))} /> {v.id}
              </label>
            ))}
          </div>
        )}
        {'error' in preview && preview.error && <p className="err">{preview.error}</p>}
        <div className="row">
          <button
            className="primary"
            disabled={!preview.changed.length}
            onClick={() =>
              setState((s) => ({ ...s, versions: [...s.versions, { label: `r3_3 · edit "${spec.find}" → "${spec.replace}" (${preview.changed.length} changed)`, variants: preview.variants }] }))
            }
          >
            Apply to {preview.changed.length} variant{preview.changed.length === 1 ? '' : 's'}
          </button>
        </div>

        <h2>Versions of the collection</h2>
        <ol className="versions">
          {state.versions.map((v, i) => (
            <li key={i} className={i === state.versions.length - 1 ? 'current' : ''}>
              {v.label} ({v.variants.length})
              {i < state.versions.length - 1 && (
                <button className="link" onClick={() => setState((s) => ({ ...s, versions: [...s.versions, { label: `restored: ${v.label}`, variants: v.variants }] }))}>
                  restore
                </button>
              )}
            </li>
          ))}
        </ol>
      </section>
      <section className="panel">
        <h2>Preview</h2>
        {!spec.find && <p className="hint">Type a search string to preview the change across all variants.</p>}
        <div className="cards">
          {preview.variants
            .filter((v) => preview.changed.includes(v.id))
            .map((v) => {
              const before = variants.find((x) => x.id === v.id)!;
              const d = diffLines(before.code, v.code);
              return (
                <div key={v.id} className={`card ${v.parseError ? 'bad' : ''}`}>
                  <div className="card-h">
                    <b>{v.id}</b> {v.parseError && <span className="err small">will not parse: {v.parseError}</span>}
                  </div>
                  <Code code={d.map((x) => x.text).join('\n')} marks={d.map((x) => (x.kind === 'same' ? undefined : x.kind))} maxHeight={240} />
                </div>
              );
            })}
        </div>
      </section>
    </div>
  );
}
