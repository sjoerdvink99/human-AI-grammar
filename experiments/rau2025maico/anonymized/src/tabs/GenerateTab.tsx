// P1: r1 -> [human specify] r2 -> [model generate]~ r3_1 -> [tool modify] r3_2
// P6 (second half): r1_2 -> [human specify] r2_2 -> [model generate]~ r3_4
import { useEffect, useState } from 'react';
import type { Variant } from '../../shared/types.ts';
import { normalizeVariants } from '../../shared/normalize.ts';
import { tryParse } from '../../shared/js.ts';
import { generate } from '../api.ts';
import { Code } from '../components/Code.tsx';
import { type AppState, currentVariants } from '../state.ts';

interface Props {
  state: AppState;
  setState: React.Dispatch<React.SetStateAction<AppState>>;
}

export function GenerateTab({ state, setState }: Props) {
  const { seed, genRequest } = state;
  const [examplesText, setExamplesText] = useState(() => JSON.stringify(genRequest.examples));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [startedAt, setStartedAt] = useState(0);
  const isReseed = seed.origin !== 'user';
  const seedError = tryParse(seed.code).error;

  let examplesError: string | undefined;
  try {
    const ex = JSON.parse(examplesText);
    if (!Array.isArray(ex) || !ex.every(Array.isArray)) examplesError = 'must be a JSON list of argument lists, e.g. [["a"],["b"]]';
  } catch (e) {
    examplesError = (e as Error).message;
  }

  async function run() {
    setBusy(true);
    setError(undefined);
    setStartedAt(Date.now());
    const request = { ...genRequest, examples: JSON.parse(examplesText) };
    try {
      const { variants: raw, dropped } = await generate(seed.code, request);
      const round = state.rounds.length + 1;
      let variants: Variant[];
      let label: string;
      if (!isReseed) {
        // P1 [tool modify] r3_1 -> r3_2
        variants = normalizeVariants(raw, seed.code, round);
        label = `r3_2 · round ${round} (normalized)`;
      } else {
        // P6 ends with the model output r3_4 directly
        variants = raw.map((code, i) => ({ id: `r${round}.${i + 1}`, code, round, origin: 'model' as const }));
        label = `r3_4 · round ${round} (reseeded from ${(seed.origin as { fromRun: string }).fromRun})`;
      }
      setState((s) => ({
        ...s,
        genRequest: request,
        rounds: [...s.rounds, { round, seed, request, raw, dropped, process: isReseed ? 'P6' : 'P1' }],
        versions: [...s.versions, { label, variants }],
      }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const variants = currentVariants(state);
  const lastRound = state.rounds.at(-1);

  return (
    <div className="two-col">
      <section className="panel">
        <h2>
          Seed program <span className="id">{isReseed ? 'r1_2' : 'r1_1'}</span>
        </h2>
        {isReseed && (
          <p className="hint">
            Reseeded from run <b>{(seed.origin as { fromRun: string }).fromRun}</b>.{' '}
            <button className="link" onClick={() => setState((s) => ({ ...s, seed: { ...s.seed, origin: 'user' } }))}>
              treat as a fresh seed instead
            </button>
          </p>
        )}
        <textarea className="code-input" rows={12} value={seed.code} spellCheck={false} onChange={(e) => setState((s) => ({ ...s, seed: { ...s.seed, code: e.target.value } }))} />
        {seedError && <p className="err">Seed does not parse: {seedError}</p>}

        <h2>
          Generation request <span className="id">{isReseed ? 'r2_2' : 'r2_1'}</span>
        </h2>
        <label>
          Instruction
          <textarea rows={3} value={genRequest.instruction} onChange={(e) => setState((s) => ({ ...s, genRequest: { ...s.genRequest, instruction: e.target.value } }))} />
        </label>
        <label>
          Number of variants
          <input type="number" min={1} max={20} value={genRequest.count} onChange={(e) => setState((s) => ({ ...s, genRequest: { ...s.genRequest, count: Number(e.target.value) } }))} />
        </label>
        <label>
          Example inputs (JSON list of argument lists; used when running variants)
          <textarea className="code-input" rows={3} value={examplesText} spellCheck={false} onChange={(e) => setExamplesText(e.target.value)} />
        </label>
        {examplesError && <p className="err">{examplesError}</p>}
        <div className="row">
          <button className="primary" disabled={busy || !!seedError || !!examplesError} onClick={run}>
            {busy ? 'Generating…' : state.rounds.length ? 'Generate new round' : 'Generate variants'}
          </button>
          {busy && <Elapsed since={startedAt} />}
        </div>
        {error && <p className="err">Generation failed: {error}. You can try again.</p>}
      </section>

      <section className="panel">
        <h2>
          Variants <span className="id">r3 · {state.versions.at(-1)?.label ?? 'none yet'}</span>
        </h2>
        {lastRound && (
          <p className="hint">
            Round {lastRound.round} ({lastRound.process}): model returned {lastRound.raw.length + lastRound.dropped} items
            {lastRound.dropped ? `, ${lastRound.dropped} dropped as invalid JS` : ''}; {variants.length} kept
            {lastRound.process === 'P1' ? ' after normalization (fences stripped, duplicates removed, entry function checked)' : ''}.
          </p>
        )}
        {!variants.length && <p className="hint">Write a seed function, describe how variants should differ, and generate.</p>}
        <div className="cards">
          {variants.map((v) => (
            <div key={v.id} className={`card ${v.parseError ? 'bad' : ''}`}>
              <div className="card-h">
                <b>{v.id}</b> <span className="tag">{v.origin}</span>
                {v.parseError && <span className="err small">{v.parseError}</span>}
              </div>
              <Code code={v.code} maxHeight={220} />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function Elapsed({ since }: { since: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="hint">{Math.round((Date.now() - since) / 1000)} s — the model can take a minute</span>;
}
