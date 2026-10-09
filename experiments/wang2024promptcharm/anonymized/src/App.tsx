import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import { extractAttention, renderHeatmaps } from './lib/attention';
import { composeRecord, expandHistory } from './lib/compose';
import { applyKeyword, splitKeywords, type WeightedKeyword } from './lib/prompt';
import type { HistoryRecord, ModifierRow, Region } from './types';
import { PromptPanel } from './components/PromptPanel';
import { WeightPanel } from './components/WeightPanel';
import { ModifierPanel } from './components/ModifierPanel';
import { GalleryPanel } from './components/GalleryPanel';
import { ImageView } from './components/ImageView';
import { AttentionPanel } from './components/AttentionPanel';
import { HistoryPanel } from './components/HistoryPanel';

const STORE = 'prompt-workbench-v1';

interface Saved {
  rawPrompt: string;
  draft: string;
  history: HistoryRecord[];
  currentId?: string;
}

function load(): Saved {
  try {
    return { rawPrompt: '', draft: '', history: [], ...JSON.parse(localStorage.getItem(STORE) ?? '{}') };
  } catch {
    return { rawPrompt: '', draft: '', history: [] };
  }
}

type Tab = 'modifiers' | 'database' | 'weights';

export default function App() {
  const saved = useMemo(load, []);
  const [rawPrompt, setRawPrompt] = useState(saved.rawPrompt); // r1
  const [draft, setDraft] = useState(saved.draft); // editor content; becomes r2_2 on regenerate
  const [history, setHistory] = useState<HistoryRecord[]>(saved.history); // r8*
  const [currentId, setCurrentId] = useState<string | undefined>(saved.currentId);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('modifiers');
  const [exploreTarget, setExploreTarget] = useState<string | null>(null); // r12
  const [modifiers, setModifiers] = useState<{ table: ModifierRow[]; top: ModifierRow[] } | null>(null); // r10, r11*
  const [overlay, setOverlay] = useState<string | null>(null); // r32

  const historyRef = useRef(history);
  historyRef.current = history;
  /** tool_1 compose + tool_1 expand: add a round to r8* and make it current. */
  function commit(fields: Omit<HistoryRecord, 'id' | 'version' | 'createdAt'>) {
    const rec = composeRecord(fields, historyRef.current);
    historyRef.current = expandHistory(historyRef.current, rec);
    setHistory(historyRef.current);
    setCurrentId(rec.id);
  }

  const current = history.find((r) => r.id === currentId) ?? history[history.length - 1];

  useEffect(() => {
    localStorage.setItem(STORE, JSON.stringify({ rawPrompt, draft, history, currentId } satisfies Saved));
  }, [rawPrompt, draft, history, currentId]);

  // Process 2 runs on load: tool_2 extract (r9* -> r10) and tool_1 select (r10 -> r11*).
  useEffect(() => {
    api.modifiers().then(setModifiers, (e) => setError(`Could not load modifiers: ${e.message}`));
  }, []);

  useEffect(() => setOverlay(null), [currentId]);

  async function guard(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  /** model_2 generate~ -> tool_3 extract -> tool_1 translate -> tool_1 compose / expand. */
  async function runRound(keywords: WeightedKeyword[], origin: HistoryRecord['origin'], seed: number | undefined, extra: Partial<HistoryRecord> = {}) {
    setBusy('Generating image (model_2)…');
    const out = await api.generate(keywords, seed);
    setBusy('Extracting attention maps (tool_3)…');
    const { maps, alignment } = await extractAttention(out.svg, keywords.length);
    const heatmaps = renderHeatmaps(maps);
    const prompt = keywords.map((k) => k.text).join(', ');
    commit({ origin, prompt, keywords, svg: out.svg, seed: out.seed, attention: maps, alignment, heatmaps, parentId: current?.id, ...extra });
    setDraft(prompt);
  }

  // Process 1: r1 -> [model_1 modify] -> r2 -> [model_2 generate] -> ...
  const start = () =>
    guard('Refining prompt (model_1)…', async () => {
      const { prompt } = await api.refine(rawPrompt);
      setDraft(prompt);
      await runRound(splitKeywords(prompt).map((text) => ({ text, weight: 1 })), 'generate', undefined, { rawPrompt, parentId: undefined });
    });

  // Process 5: [human modify] r2 -> r2_2, then regenerate.
  const regenerate = (keepSeed: boolean) =>
    guard('Regenerating…', async () => {
      const prev = new Map((current?.keywords ?? []).map((k) => [k.text.toLowerCase(), k.weight]));
      const keys = splitKeywords(draft).map((text) => ({ text, weight: prev.get(text.toLowerCase()) ?? 1 }));
      if (!keys.length) throw new Error('The prompt is empty.');
      await runRound(keys, 'regenerate', keepSeed ? current?.seed : undefined);
    });

  // Process 7: r33* + r34 -> [model_2 generate] ...
  const reweight = (selected: string[], weight: number) =>
    guard('Generating with weights…', async () => {
      if (!current) return;
      const keys = current.keywords.map((k) => (selected.includes(k.text) ? { ...k, weight } : k));
      await runRound(keys, 'reweight', current.seed);
    });

  // Process 8: r40 + r41 -> [model_3 modify] -> r3_2 -> [tool_1 expand]
  const editRegion = (region: Region, instruction: string) =>
    guard('Editing region (model_3)…', async () => {
      if (!current) return;
      const { svg } = await api.edit(current.svg, current.keywords.map((k) => k.text), region, instruction);
      const { id: _id, version: _v, createdAt: _c, ...rest } = current;
      commit({ ...rest, origin: 'region-edit', svg, parentId: current.id, attentionStale: true, note: instruction, rawPrompt: undefined });
    });

  // tool_1 modify (processes 3 & 4): write chosen keywords into the prompt draft.
  const addKeyword = (keyword: string, target?: string) => setDraft((d) => applyKeyword(d, keyword, target));

  return (
    <div className="app">
      <header>
        <h1>Prompt Workbench</h1>
        <span className="status">
          {busy && <><span className="spinner" /> {busy}</>}
          {error && <span className="error">⚠ {error} <button className="link" onClick={() => setError(null)}>dismiss</button></span>}
        </span>
      </header>
      <main>
        <section className="left">
          <PromptPanel
            rawPrompt={rawPrompt}
            setRawPrompt={setRawPrompt}
            onStart={start}
            draft={draft}
            setDraft={setDraft}
            current={current}
            onRegenerate={regenerate}
            onExplore={(k) => {
              setExploreTarget(k);
              setTab('modifiers');
            }}
            busy={!!busy}
          />
          <nav className="tabs">
            {(['modifiers', 'database', 'weights'] as Tab[]).map((t) => (
              <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
                {t === 'modifiers' ? 'Modifiers' : t === 'database' ? 'Prompt database' : 'Keyword weights'}
              </button>
            ))}
          </nav>
          <div className="tab-body">
            {tab === 'modifiers' && (
              <ModifierPanel modifiers={modifiers} target={exploreTarget} setTarget={setExploreTarget} draft={draft} onApply={addKeyword} />
            )}
            {tab === 'database' && <GalleryPanel onApply={(ks) => ks.forEach((k) => addKeyword(k))} />}
            {tab === 'weights' && <WeightPanel current={current} onGenerate={reweight} busy={!!busy} />}
          </div>
        </section>
        <section className="center">
          <ImageView current={current} overlay={overlay} onEdit={editRegion} busy={!!busy} />
          {current && <AttentionPanel current={current} onOverlay={setOverlay} />}
        </section>
        <section className="right">
          <HistoryPanel history={history} currentId={current?.id} onSelect={setCurrentId} onClear={() => { setHistory([]); setCurrentId(undefined); }} />
        </section>
      </main>
    </div>
  );
}
