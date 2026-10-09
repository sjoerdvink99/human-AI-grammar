import { useMemo, useState } from 'react';
import type { PolySample } from '../../shared/types.ts';
import { composePolyphonic, POLY_METRIC_LABELS, type PolyMetricKey } from '../../shared/polyphony.ts';
import { useStore } from '../store.ts';
import { collectionSignature, useAnalysis } from '../analysis.tsx';
import { categoricalScale, sequentialScale, type ColorScale } from '../colors.ts';
import { exportItems } from '../api.ts';
import { Overview } from './Overview.tsx';
import { DetailView, type DetailItem } from './DetailView.tsx';
import { ViewSettingsPanel, sizeScale } from './ViewSettingsPanel.tsx';
import { Legend } from './Legend.tsx';
import { SessionPicker } from './SessionPicker.tsx';

const COLOR_OPTIONS: [string, string][] = Object.entries(POLY_METRIC_LABELS);

/** Process 4: compose → metrics → similarities + shared-voice links → layout → overview → select → detail → mark → export */
export function PolyphonicView() {
  const { composeOptions, polyViewSettings: vs, polySelectedIds, polyMarkedIds, set } = useStore();
  const { mono, poly } = useAnalysis();
  const [msg, setMsg] = useState<string | null>(null);

  // [tool compose]
  const build = () => {
    const ps = composePolyphonic(mono.samples, composeOptions);
    set({ polySamples: ps, polySourceSignature: collectionSignature(mono.samples), polySelectedIds: [], polyMarkedIds: [] });
    setMsg(ps.length ? `Constructed ${ps.length} polyphonic snippets.` : 'No voice combinations without overlapping notes found' + (composeOptions.separateRegisters ? ' — try turning off strict register separation.' : '.'));
  };

  const byId = useMemo(() => new Map(poly.samples.map((p) => [p.id, p])), [poly.samples]);
  const { scale, colorOf, sizeOf } = useMemo(() => {
    const key = (vs.colorBy in POLY_METRIC_LABELS ? vs.colorBy : 'voices') as PolyMetricKey;
    const val = (p: PolySample) => poly.metrics.get(p.id)?.[key] ?? 0;
    const sc: ColorScale = key === 'voices' ? categoricalScale(poly.samples.map(val), 'Voices') : sequentialScale(poly.samples.map(val), POLY_METRIC_LABELS[key]);
    const sk = vs.sizeBy in POLY_METRIC_LABELS ? (vs.sizeBy as PolyMetricKey) : null;
    const sz = sk ? sizeScale(poly.samples.map((p) => poly.metrics.get(p.id)?.[sk] ?? 0)) : () => 1;
    return { scale: sc, colorOf: (p: PolySample) => sc.color(val(p)), sizeOf: (p: PolySample) => (sk ? sz(poly.metrics.get(p.id)?.[sk] ?? 0) : 1) };
  }, [vs, poly]);

  // [tool translate] polyphonic_overview
  const points = poly.samples.map((p) => {
    const m = poly.metrics.get(p.id)!;
    return {
      id: p.id,
      ...poly.layout.get(p.id)!,
      color: colorOf(p),
      size: sizeOf(p),
      glyph: { voices: p.voices, length: p.length, chroma: m.chroma },
      tooltip: `${p.id} · ${m.voices} voices: ${p.voiceIds.join(' + ')}\nconsonance ${(m.consonance * 100).toFixed(0)}% · parallels ${m.parallelPerfects}\nspacing ${m.meanSpacing.toFixed(1)} st · rhythmic independence ${(m.rhythmicIndependence * 100).toFixed(0)}%`,
    };
  });
  const selected = new Set(polySelectedIds.filter((id) => byId.has(id)));
  const marked = new Set(polyMarkedIds);
  const linkCount = poly.links.length;

  // [tool translate] polyphonic_detail_view
  const details: DetailItem[] = [...selected].map((id) => {
    const p = byId.get(id)!;
    const m = poly.metrics.get(id)!;
    return {
      id,
      title: `${id} · ${p.voiceIds.length} voices`,
      voices: p.voices,
      length: p.length,
      color: colorOf(p),
      facts: [
        ['voices', p.voiceIds.join(' + ')],
        ['consonance', `${(m.consonance * 100).toFixed(0)}%`],
        ['parallel 5/8', String(m.parallelPerfects)],
        ['spacing', `${m.meanSpacing.toFixed(1)} st`],
        ['independence', `${(m.rhythmicIndependence * 100).toFixed(0)}%`],
        ['shares voices with', String(poly.links.filter((l) => l.source === id || l.target === id).length)],
      ],
    };
  });
  const markedSamples = polyMarkedIds.map((id) => byId.get(id)).filter(Boolean) as PolySample[];

  const doExport = async () => {
    try {
      const files = await exportItems(
        markedSamples.map((p) => ({ id: p.id, kind: 'poly', voices: p.voices, length: p.length, meta: { voices: p.voiceIds.join('+') } })),
        `polyphonic-${Date.now()}.zip`,
      );
      setMsg(`Exported ${files.length} multi-track MIDI files.`);
    } catch (e) {
      setMsg(`Export failed: ${(e as Error).message}`);
    }
  };

  return (
    <div className="three-col">
      <aside className="panel side">
        <SessionPicker />
        <h2>Construct counterpoints</h2>
        <p className="muted small">Systematically stacks melodies that never sound the same pitch at the same time into multi-voice snippets.</p>
        <h3>Voices</h3>
        <div className="seg">
          {[2, 3, 4].map((n) => (
            <button
              key={n}
              className={composeOptions.voiceCounts.includes(n) ? 'on' : ''}
              onClick={() => {
                const vc = composeOptions.voiceCounts.includes(n) ? composeOptions.voiceCounts.filter((x) => x !== n) : [...composeOptions.voiceCounts, n].sort();
                if (vc.length) set({ composeOptions: { ...composeOptions, voiceCounts: vc } });
              }}
            >
              {n}
            </button>
          ))}
        </div>
        <label className="check">
          <input type="checkbox" checked={composeOptions.separateRegisters} onChange={(e) => set({ composeOptions: { ...composeOptions, separateRegisters: e.target.checked } })} />
          Strict: voices in separate registers (no crossing)
        </label>
        <h3>Max snippets: {composeOptions.maxSnippets}</h3>
        <input type="range" min={30} max={400} step={10} value={composeOptions.maxSnippets} onChange={(e) => set({ composeOptions: { ...composeOptions, maxSnippets: Number(e.target.value) } })} />
        <div className="row">
          <button className="primary" disabled={mono.samples.length < 2} onClick={build}>
            {poly.samples.length ? 'Rebuild' : 'Construct'} from {mono.samples.length} melodies
          </button>
        </div>
        {poly.stale && <p className="warn">The monophonic collection changed since these snippets were built.</p>}
        {msg && <p className="muted small">{msg}</p>}
        {poly.samples.length > 0 && (
          <>
            <h2>View settings</h2>
            <ViewSettingsPanel value={vs} onChange={(v) => set({ polyViewSettings: v })} colorOptions={COLOR_OPTIONS} sizeOptions={COLOR_OPTIONS} />
            <p className="muted small">{linkCount} shared-voice links. Hover or select a snippet to see the snippets that share a voice with it.</p>
          </>
        )}
      </aside>
      <main className="panel center">
        <div className="row">
          <h2>Polyphonic overview</h2>
          <span className="muted small">{poly.samples.length} snippets · voice-aware similarity (MDS)</span>
        </div>
        <Overview
          points={points}
          glyphType={vs.glyph}
          selected={selected}
          marked={marked}
          links={poly.links}
          onSelect={(ids, add) => set({ polySelectedIds: add ? [...new Set([...polySelectedIds, ...ids])] : ids })}
          legend={poly.samples.length ? <Legend scale={scale} /> : null}
        />
      </main>
      <aside className="panel side right">
        <DetailView
          items={details}
          marked={marked}
          onToggleMark={(id) => set({ polyMarkedIds: marked.has(id) ? polyMarkedIds.filter((x) => x !== id) : [...polyMarkedIds, id] })}
          onRemove={(id) => set({ polySelectedIds: polySelectedIds.filter((x) => x !== id) })}
        />
        <div className="marked-box">
          <strong>Marked snippets ({markedSamples.length})</strong>
          <div className="chips">
            {markedSamples.map((p) => (
              <span key={p.id} className="chip" onClick={() => set({ polySelectedIds: [p.id] })}>
                {p.id}
              </span>
            ))}
          </div>
          <button className="primary" disabled={!markedSamples.length} onClick={doExport}>
            Export marked as MIDI
          </button>
        </div>
      </aside>
    </div>
  );
}
