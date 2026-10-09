import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_SETTINGS, type ColorOption, type Colormap, type Curve, type CurveOrigin, type HistoryEntry, type Preference, type Settings } from './types';
import { renderColormap } from './lib/colormap';
import { newSeed, toolGenerate, toolIdeate, toolModify } from './lib/tool';
import { editsToPreferences, newId, optionToPreference } from './lib/adjust';
import { SettingsPanel } from './components/SettingsPanel';
import { HistoryPanel } from './components/HistoryPanel';
import { PreferenceShelf } from './components/PreferenceShelf';
import { WorkingColormap } from './components/WorkingColormap';
import { ControlPointEditor } from './components/ControlPointEditor';
import { IdeationGallery, type Candidate } from './components/IdeationGallery';
import { InspectPanel } from './components/InspectPanel';
import { ExportPanel } from './components/ExportPanel';

const STORAGE_KEY = 'system-x-state-v1';

interface Persisted {
  settings: Settings;
  preferences: Preference[];
  curve: Curve | null;
  origin: CurveOrigin;
  history: HistoryEntry[];
}

function load(): Persisted | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Persisted) : null;
  } catch {
    return null;
  }
}

/** Preservation weights for the [tool modify] steps. */
const PRESERVE = { refine: 0.35, adjust: 0.5, edit: 0.9 };

export default function App() {
  const saved = useMemo(load, []);
  // settings_1
  const [settings, setSettings] = useState<Settings>(saved?.settings ?? DEFAULT_SETTINGS);
  // preferences_n (the shelf)
  const [preferences, setPreferences] = useState<Preference[]>(saved?.preferences ?? []);
  // the working curve: pref_curve (P1/P2) or selected_curve (P3–P6)
  const [curve, setCurve] = useState<Curve | null>(saved?.curve ?? null);
  const [origin, setOrigin] = useState<CurveOrigin>(saved?.origin ?? 'pref_curve');
  // shelf contents the working curve was last optimised with (to show "changed" for P2)
  const [optimizedShelf, setOptimizedShelf] = useState<string>(JSON.stringify(saved?.preferences ?? []));
  // candidate_curves_1 + candidate_colormaps_1
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>(saved?.history ?? []);
  const [busy, setBusy] = useState<{ label: string; progress: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);

  // pref_colormap / selected_colormap: [tool translate] of the working curve
  const colormap: Colormap | null = useMemo(() => (curve ? renderColormap(curve) : null), [curve]);

  useEffect(() => {
    const data: Persisted = { settings, preferences, curve, origin, history: history.slice(0, 30) };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }, [settings, preferences, curve, origin, history]);

  const commit = useCallback((c: Curve, o: CurveOrigin, prefs: Preference[], label: string) => {
    setCurve(c);
    setOrigin(o);
    setPreferences(prefs);
    setOptimizedShelf(JSON.stringify(prefs));
    setHistory((h) => [{ id: newId(), label, origin: o, curve: c, colormap: renderColormap(c), preferences: prefs, at: Date.now() }, ...h].slice(0, 30));
  }, []);

  const runTool = useCallback(async <T,>(label: string, fn: (progress: (f: number) => void) => Promise<T>): Promise<T | null> => {
    if (busyRef.current) return null;
    busyRef.current = true;
    setError(null);
    setBusy({ label, progress: 0 });
    try {
      return await fn((p) => setBusy({ label, progress: p }));
    } catch (e) {
      setError(String(e));
      return null;
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }, []);

  // P1 [tool generate] → pref_curve_1 (translate happens in `colormap` memo)
  const generate = async () => {
    const prefs = preferences;
    const c = await runTool('Generating from preferences', (p) => toolGenerate({ settings, preferences: prefs, seed: newSeed() }, p));
    if (c) commit(c, 'pref_curve', prefs, prefs.length ? `Generated from ${prefs.length} preference(s)` : 'Generated (empty shelf)');
  };

  // P2 [tool modify]: re-optimise the previous colormap with the modified shelf
  const reoptimizeWithShelf = async () => {
    if (!curve) return;
    const prefs = preferences;
    const c = await runTool('Re-optimising with updated preferences', (p) =>
      toolModify({ settings, preferences: prefs, seed: newSeed(), previous: curve, preserveWeight: PRESERVE.refine }, p),
    );
    if (c) commit(c, origin, prefs, 'Re-optimised with shelf');
  };

  // P3 [tool generate] → candidate_curves_1*, [tool translate] → candidate_colormaps_1*
  const suggest = async () => {
    const curves = await runTool('Generating suggestions', (p) => toolIdeate({ settings, seed: newSeed() }, p));
    if (curves) setCandidates(curves.map((c) => ({ id: newId(), curve: c, colormap: renderColormap(c) })));
  };

  // P3 [human select] → selected_curve_1 + selected_colormap_1
  const selectCandidate = (cand: Candidate) => {
    commit(cand.curve, 'selected_curve', [], 'Selected suggestion');
  };

  // P4 [human select] chosen_color → [tool translate] preferences_3 → [tool modify] selected_curve_2
  const applyOption = async (option: ColorOption, t: number) => {
    if (!curve) return;
    const prefs = optionToPreference(option, t, preferences);
    setPreferences(prefs);
    const c = await runTool(`Applying ${option.label} at ${Math.round(t * 100)}%`, (p) =>
      toolModify({ settings, preferences: prefs, seed: newSeed(), previous: curve, preserveWeight: PRESERVE.adjust }, p),
    );
    if (c) commit(c, origin, prefs, `Adjusted ${option.label} at ${Math.round(t * 100)}%`);
  };

  // P5 [human modify] selected_curve_3 → [tool translate] preferences_4 → [tool modify] selected_curve_4
  const applyEdits = async (edited: Curve, editedIdx: number[]) => {
    if (!curve) return;
    const prefs = editsToPreferences(edited, editedIdx, preferences);
    setPreferences(prefs);
    const c = await runTool('Re-optimising after control-point edit', (p) =>
      toolModify({ settings, preferences: prefs, seed: newSeed(), previous: curve, start: edited, preserveWeight: PRESERVE.edit }, p),
    );
    if (c) commit(c, origin, prefs, `Edited control point${editedIdx.length > 1 ? 's' : ''} ${editedIdx.map((i) => i + 1).join(', ')}`);
  };

  const restore = (h: HistoryEntry) => {
    setCurve(h.curve);
    setOrigin(h.origin);
    setPreferences(h.preferences);
    setOptimizedShelf(JSON.stringify(h.preferences));
  };

  const shelfChanged = curve !== null && JSON.stringify(preferences) !== optimizedShelf;

  return (
    <div className="app">
      <header className="topbar">
        <h1>System X <span>continuous colormap designer</span></h1>
        {busy && (
          <div className="busy" role="status">
            <span className="spinner" /> {busy.label}… {Math.round(busy.progress * 100)}%
          </div>
        )}
        {error && <div className="error" role="alert">{error}</div>}
      </header>
      <aside className="sidebar">
        <SettingsPanel settings={settings} onChange={setSettings} />
        <HistoryPanel history={history} onRestore={restore} onClear={() => setHistory([])} />
      </aside>
      <main className="main">
        <section className="panel">
          <div className="panel-head">
            <h2>Preference shelf</h2>
            <div className="actions">
              <button className="primary" onClick={generate} disabled={!!busy}>Generate from preferences</button>
              <button onClick={reoptimizeWithShelf} disabled={!!busy || !curve || !shelfChanged} title="Re-optimise the current colormap using the edited shelf">
                Re-optimise with shelf{shelfChanged ? ' •' : ''}
              </button>
            </div>
          </div>
          <PreferenceShelf preferences={preferences} onChange={setPreferences} colormap={colormap} />
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Working colormap <small>{curve ? (origin === 'pref_curve' ? 'from preferences' : 'from suggestion') : ''}</small></h2>
          </div>
          {curve && colormap ? (
            <WorkingColormap curve={curve} colormap={colormap} busy={!!busy} onChoose={applyOption} />
          ) : (
            <p className="empty">Place colours on the shelf and press <b>Generate from preferences</b>, or get <b>suggestions</b> below.</p>
          )}
        </section>

        {curve && colormap && (
          <section className="panel">
            <div className="panel-head"><h2>Control points</h2><small>drag points in the a*b* plane or along L*; release to re-optimise</small></div>
            <ControlPointEditor curve={curve} colormap={colormap} busy={!!busy} onCommit={applyEdits} />
          </section>
        )}

        <section className="panel">
          <div className="panel-head">
            <h2>Suggestions</h2>
            <div className="actions">
              <button onClick={suggest} disabled={!!busy}>{candidates.length ? 'Suggest again' : `Suggest ${settings.suggestions} colormaps`}</button>
            </div>
          </div>
          <IdeationGallery candidates={candidates} onSelect={selectCandidate} disabled={!!busy} />
        </section>

        {curve && colormap && (
          <section className="panel">
            <div className="panel-head"><h2>Inspect</h2></div>
            <InspectPanel curve={curve} colormap={colormap} profile={settings.lightnessProfile} />
          </section>
        )}
        {curve && (
          <section className="panel">
            <div className="panel-head"><h2>Export</h2></div>
            <ExportPanel curve={curve} />
          </section>
        )}
      </main>
    </div>
  );
}
