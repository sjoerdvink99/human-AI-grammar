// The primary selected node: its chart, the instruction box (P2/P3/P4/P11), widgets (P5), literal tweaks (P6/P7),
// direct code editing (P9), regenerate (P14) and delete (P15).
import { useEffect, useMemo, useState } from 'react';
import { useSession } from '../store';
import { svgDataUri } from '../lib/execute';
import { effectiveCode, graphContext, parentsOf, sourceCode } from '../lib/effective';
import { extractLiterals, toHexColor } from '../lib/literals';
import { defaultValues, placeholdersIn } from '../lib/widgets';
import { parseSpec } from '../lib/spec';
import { api } from '../api';
import { CodeEditor } from './CodeEditor';
import { ORIGIN_LABEL } from './GraphView';
import type { ChartNode, Literal } from '../lib/types';

type Tab = 'ai' | 'widgets' | 'tweak' | 'code' | 'history';

function shorten(s: string, n = 48) {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

export function Inspector({ node }: { node: ChartNode }) {
  const { state, dispatch } = useSession();
  const [tab, setTab] = useState<Tab>(node.widgets ? 'widgets' : 'ai');
  useEffect(() => setTab(node.widgets ? 'widgets' : 'ai'), [node.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const parents = parentsOf(state.graph, node.id);
  const tabs: [Tab, string][] = [
    ['ai', 'Ask AI'],
    ...(node.widgets ? ([['widgets', 'Widgets']] as [Tab, string][]) : []),
    ['tweak', 'Tweak values'],
    ['code', 'Code'],
    ...(node.history?.length ? ([['history', `Versions (${node.history.length + 1})`]] as [Tab, string][]) : []),
  ];

  return (
    <div className="panel inspector">
      <div className="inspector-head">
        <div>
          <span className="gnode-id">{node.id}</span> <span className={`badge origin-${node.origin}`}>{ORIGIN_LABEL[node.origin]}</span>
          <input className="label-input" value={node.label} onChange={(e) => dispatch({ type: 'updateNode', id: node.id, patch: { label: e.target.value } })} />
        </div>
        <NodeActions node={node} parents={parents} />
      </div>
      {node.instruction && (
        <div className="provenance">
          <b>{parents.length ? `From ${parents.join(' + ')}` : 'Instruction'}:</b> {node.instruction}
        </div>
      )}
      {!node.instruction && parents.length > 0 && <div className="provenance"><b>From {parents.join(' + ')}</b>{node.combineOp ? ` (${node.combineOp})` : ''}</div>}
      <div className="chart-large">
        {node.svg && <img src={svgDataUri(node.svg)} alt={node.label} />}
        {node.error && <div className="error-box">{node.error}</div>}
      </div>
      <div className="tabs">
        {tabs.map(([t, l]) => (
          <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{l}</button>
        ))}
      </div>
      <div className="tab-body">
        {tab === 'ai' && <InstructionBox key={node.id} node={node} />}
        {tab === 'widgets' && node.widgets && <WidgetPanel node={node} />}
        {tab === 'tweak' && <TweakPanel node={node} />}
        {tab === 'code' && <CodePanel key={node.id} node={node} />}
        {tab === 'history' && <HistoryPanel node={node} />}
      </div>
    </div>
  );
}

/** P14 (regenerate) and P15 (delete). */
function NodeActions({ node, parents }: { node: ChartNode; parents: string[] }) {
  const { getNode, dispatch, runJob, updateAndRun } = useSession();
  const canRegenerate = !!node.instruction && parents.length === 1 && ['modify', 'extract', 'compare-followup'].includes(node.origin);

  const regenerate = () =>
    runJob(`Regenerate ${node.id}`, async () => {
      // [tool_1 extract]: parent code (r1) + the node's instruction (r5)
      const parent = getNode(parents[0]);
      if (!parent || !node.instruction) throw new Error('Parent or instruction missing');
      // [tool_1 compose] r48 + [model modify]~ → r7_2
      const { code } = await api.modify(effectiveCode(parent), node.instruction);
      const current = getNode(node.id);
      if (!current) return;
      // [tool_2 execute] + [tool_1 modify] graph: replace this node's content, keep the earlier version
      const history = [...(current.history ?? []), { code: current.code, svg: current.svg, at: Date.now() }];
      await updateAndRun(node.id, { code, history, literalOverrides: {} });
    });

  return (
    <div className="row">
      {canRegenerate && <button onClick={regenerate} title="Ask the model again with the same instruction on the parent chart">↻ Regenerate</button>}
      <button
        className="danger"
        onClick={() => {
          if (confirm(`Delete ${node.id}? Charts that only descend from it are deleted too.`)) dispatch({ type: 'deleteNode', id: node.id });
        }}
      >
        Delete
      </button>
    </div>
  );
}

/** r5 instruction field. P2 (edit with AI), P3 (suggest), P4 (make widgets), P11 (extract part). */
function InstructionBox({ node }: { node: ChartNode }) {
  const { state, addChart, runJob } = useSession();
  const [instruction, setInstruction] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestError, setSuggestError] = useState<string>();
  const code = effectiveCode(node);
  const text = instruction.trim();

  const editWithAI = () => {
    const instr = text;
    runJob(`AI edit of ${node.id}: ${shorten(instr, 40)}`, async () => {
      const { code: newCode } = await api.modify(code, instr); // r6 → [model modify]~ → r7
      await addChart({ label: shorten(instr), origin: 'modify', instruction: instr, code: newCode }, [node.id]); // execute + compose
    });
    setSuggestions([]);
  };

  const extractPart = () => {
    const instr = text;
    runJob(`AI extract from ${node.id}: ${shorten(instr, 40)}`, async () => {
      const { code: newCode } = await api.extract(code, instr); // r34 → [model extract]~ → r35
      await addChart({ label: `Extract: ${shorten(instr, 38)}`, origin: 'extract', instruction: instr, code: newCode }, [node.id]);
    });
  };

  const makeWidgets = () => {
    const instr = text;
    runJob(`Widgets for ${node.id}${instr ? `: ${shorten(instr, 34)}` : ''}`, async () => {
      // [model generate]~ r12, [tool_1 compose] r13, [model generate]~ r14
      const { widgets, template } = await api.widgets(code, instr, graphContext(state.graph));
      // [tool_2 execute] r15, [tool_1 translate] r16 (WidgetPanel), [tool_1 compose] r3_3
      await addChart(
        { label: `Widgets: ${widgets.map((w) => w.label).join(', ')}`.slice(0, 60), origin: 'widgets', instruction: instr || undefined, code: template, template, widgets, widgetValues: defaultValues(widgets) },
        [node.id],
      );
    });
  };

  const suggest = async () => {
    setSuggesting(true);
    setSuggestError(undefined);
    try {
      const r = await api.suggest(code, instruction); // r9 → [model generate]~ → r10*
      setSuggestions(r.suggestions);
    } catch (e) {
      setSuggestError((e as Error).message);
    } finally {
      setSuggesting(false);
    }
  };

  return (
    <div className="instruction-box">
      <textarea
        placeholder={`Describe a change to ${node.id}, e.g. "color by cylinders and add a trend line"`}
        value={instruction}
        rows={3}
        onChange={(e) => setInstruction(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && text) editWithAI();
        }}
      />
      <div className="row wrap">
        <button className="primary" disabled={!text} onClick={editWithAI} title="Model modifies the chart; the result is added as a child (⌘/Ctrl+Enter)">✦ Edit with AI</button>
        <button disabled={!text} onClick={extractPart} title="Model pulls out a part of this chart (a subset, a layer, a detail) as a new chart">⇲ Extract part</button>
        <button onClick={makeWidgets} title="Model designs widgets (optionally for what you describe) and a parameterised version of this chart">🎚 Make widgets</button>
        <button onClick={suggest} disabled={suggesting} title="Model proposes clearer or alternative instructions">{suggesting ? 'Thinking…' : '💡 Suggest instructions'}</button>
      </div>
      {suggestError && <div className="error-box">{suggestError}</div>}
      {suggestions.length > 0 && (
        <div className="suggestions">
          <div className="hint">Pick a suggestion to use it as your instruction (you can still edit it):</div>
          {suggestions.map((s, i) => (
            <button
              key={i}
              className="suggestion"
              onClick={() => {
                // [human select] r11 → [tool_1 compose] r5_2
                setInstruction(s);
                setSuggestions([]);
              }}
            >
              {s}
            </button>
          ))}
          <div className="row">
            <button onClick={suggest} disabled={suggesting}>↻ More suggestions</button>
            <button onClick={() => setSuggestions([])}>Dismiss</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** r16: widgets rendered from r12. Changing one is `[human specify]` r17 → `[tool_1 modify]` → `[tool_2 execute]`. */
function WidgetPanel({ node }: { node: ChartNode }) {
  const { updateAndRun } = useSession();
  const values = node.widgetValues ?? {};
  const set = (name: string, v: string | number | boolean) => updateAndRun(node.id, { widgetValues: { ...values, [name]: v } });
  return (
    <div className="widget-panel">
      {node.widgets!.map((w) => {
        const v = values[w.name] ?? w.default;
        return (
          <label key={w.name} className="widget" title={w.description}>
            <span className="widget-label">{w.label}</span>
            {w.kind === 'slider' && (
              <span className="row">
                <input type="range" min={w.min} max={w.max} step={w.step} value={Number(v)} onChange={(e) => set(w.name, Number(e.target.value))} />
                <span className="value">{String(v)}</span>
              </span>
            )}
            {w.kind === 'select' && (
              <select value={String(v)} onChange={(e) => set(w.name, w.options!.find((o) => String(o) === e.target.value) ?? e.target.value)}>
                {w.options!.map((o) => (
                  <option key={String(o)} value={String(o)}>{String(o)}</option>
                ))}
              </select>
            )}
            {w.kind === 'color' && <input type="color" value={toHexColor(String(v))} onChange={(e) => set(w.name, e.target.value)} />}
            {w.kind === 'checkbox' && <input type="checkbox" checked={Boolean(v)} onChange={(e) => set(w.name, e.target.checked)} />}
            {w.kind === 'text' && <input value={String(v)} onChange={(e) => set(w.name, e.target.value)} />}
            {w.description && <span className="hint">{w.description}</span>}
          </label>
        );
      })}
      <button onClick={() => updateAndRun(node.id, { widgetValues: defaultValues(node.widgets!) })}>Reset widgets</button>
    </div>
  );
}

/** P6: [tool_1 extract] literals (r18) → [tool_1 translate] controls (r19). P7: edit → modify code → execute. */
function TweakPanel({ node }: { node: ChartNode }) {
  const { updateAndRun } = useSession();
  const [filter, setFilter] = useState('');
  const literals = useMemo(() => {
    try {
      return extractLiterals(sourceCode(node)).filter((l) => !(typeof l.value === 'string' && /\{\{/.test(l.value)));
    } catch {
      return [] as Literal[];
    }
  }, [node.code, node.template]); // eslint-disable-line react-hooks/exhaustive-deps
  const overrides = node.literalOverrides ?? {};
  const set = (key: string, v: string | number | boolean) => updateAndRun(node.id, { literalOverrides: { ...overrides, [key]: v } });
  const shown = literals.filter((l) => l.key.toLowerCase().includes(filter.toLowerCase()));

  if (!literals.length) return <div className="hint">No editable values found in this chart's code.</div>;
  return (
    <div className="tweak-panel">
      <div className="row">
        <input placeholder="Filter values…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        {Object.keys(overrides).length > 0 && <button onClick={() => updateAndRun(node.id, { literalOverrides: {} })}>Reset {Object.keys(overrides).length} tweak(s)</button>}
      </div>
      <table>
        <tbody>
          {shown.map((l) => {
            const v = overrides[l.key] ?? l.value;
            const changed = l.key in overrides && overrides[l.key] !== l.value;
            return (
              <tr key={l.key} className={changed ? 'changed' : ''}>
                <td className="tweak-key" title={l.key}>{l.key}</td>
                <td>
                  {l.type === 'number' && <NumberTweak value={Number(v)} original={Number(l.value)} onChange={(x) => set(l.key, x)} />}
                  {l.type === 'boolean' && <input type="checkbox" checked={Boolean(v)} onChange={(e) => set(l.key, e.target.checked)} />}
                  {l.type === 'color' && (
                    <span className="row">
                      <input type="color" value={toHexColor(String(v))} onChange={(e) => set(l.key, e.target.value)} />
                      <span className="value">{String(v)}</span>
                    </span>
                  )}
                  {l.type === 'enum' && (
                    <select value={String(v)} onChange={(e) => set(l.key, e.target.value)}>
                      {l.options!.map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </select>
                  )}
                  {l.type === 'string' && <input value={String(v)} onChange={(e) => set(l.key, e.target.value)} />}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function NumberTweak({ value, original, onChange }: { value: number; original: number; onChange: (v: number) => void }) {
  const isInt = Number.isInteger(original);
  const span = Math.max(Math.abs(original) * 2, isInt ? 10 : 1);
  const min = original >= 0 ? 0 : original - span;
  const max = original >= 0 ? (original <= 1 && !isInt ? 1 : original + span) : original + span;
  return (
    <span className="row">
      <input type="range" min={min} max={max} step={isInt ? 1 : (max - min) / 100} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <input className="num" type="number" value={value} onChange={(e) => e.target.value !== '' && onChange(Number(e.target.value))} />
    </span>
  );
}

/** P9: [human modify] the code directly → [tool_2 execute]. */
function CodePanel({ node }: { node: ChartNode }) {
  const { updateAndRun } = useSession();
  const src = sourceCode(node);
  const [draft, setDraft] = useState(src);
  const [error, setError] = useState<string>();
  const [showExecuted, setShowExecuted] = useState(false);
  useEffect(() => setDraft(src), [src]);
  const hasTweaks = Object.keys(node.literalOverrides ?? {}).length > 0;

  const run = () => {
    try {
      parseSpec(draft);
      if (node.template) {
        const missing = (node.widgets ?? []).filter((w) => !placeholdersIn(draft).includes(w.name));
        if (missing.length) throw new Error(`Template no longer uses widget(s): ${missing.map((w) => w.name).join(', ')}`);
      }
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    setError(undefined);
    updateAndRun(node.id, node.template ? { template: draft, code: draft, literalOverrides: {} } : { code: draft, literalOverrides: {} });
  };

  return (
    <div className="code-panel">
      {node.template && <div className="hint">This is the parameterised template; <code>{'"{{name}}"'}</code> placeholders are filled from the widgets.</div>}
      {hasTweaks && <div className="hint">This chart has value tweaks applied on top of this code. Running edited code clears them.</div>}
      <CodeEditor value={draft} onChange={setDraft} height="300px" />
      {error && <div className="error-box">{error}</div>}
      <div className="row">
        <button className="primary" disabled={draft === src && !hasTweaks} onClick={run}>▶ Run</button>
        <button disabled={draft === src} onClick={() => setDraft(src)}>Revert edits</button>
        <label className="inline">
          <input type="checkbox" checked={showExecuted} onChange={(e) => setShowExecuted(e.target.checked)} /> show executed code
        </label>
      </div>
      {showExecuted && <CodeEditor value={safeEffective(node)} readOnly height="220px" />}
    </div>
  );
}

function safeEffective(node: ChartNode) {
  try {
    return effectiveCode(node);
  } catch (e) {
    return `// ${(e as Error).message}`;
  }
}

/** Earlier versions kept by P14 regenerate. */
function HistoryPanel({ node }: { node: ChartNode }) {
  const { updateAndRun } = useSession();
  const history = node.history ?? [];
  return (
    <div className="history">
      <div className="hint">Earlier generations of this chart. Restoring swaps it with the current version.</div>
      <div className="history-grid">
        <figure className="current">
          {node.svg && <img src={svgDataUri(node.svg)} alt="current" />}
          <figcaption>current</figcaption>
        </figure>
        {history.map((h, i) => (
          <figure key={h.at}>
            {h.svg && <img src={svgDataUri(h.svg)} alt={`version ${i + 1}`} />}
            <figcaption>
              v{i + 1}{' '}
              <button
                onClick={() => {
                  const rest = history.filter((_, j) => j !== i);
                  updateAndRun(node.id, { code: h.code, literalOverrides: {}, history: [...rest, { code: node.code, svg: node.svg, at: Date.now() }] });
                }}
              >
                Restore
              </button>
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}
