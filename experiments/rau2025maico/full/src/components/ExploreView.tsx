import { useMemo, useState } from 'react';
import { MODEL_LABELS, type MonoSample } from '../../shared/types.ts';
import { METRIC_LABELS } from '../../shared/metrics.ts';
import { useStore } from '../store.ts';
import { useAnalysis } from '../analysis.tsx';
import { monoEncoding, MONO_COLOR_OPTIONS, sampleTooltip } from '../encoding.ts';
import { exportItems } from '../api.ts';
import { Overview } from './Overview.tsx';
import { DetailView, type DetailItem } from './DetailView.tsx';
import { ViewSettingsPanel } from './ViewSettingsPanel.tsx';
import { AdjustPanel } from './AdjustPanel.tsx';
import { Legend } from './Legend.tsx';
import { SessionPicker } from './SessionPicker.tsx';

/** Process 2 (+ process 5 panel): explore, select, inspect, mark and export monophonic samples. */
export function ExploreView() {
  const { viewSettings, selectedIds, markedIds, set } = useStore();
  const { mono } = useAnalysis();
  const [exporting, setExporting] = useState<string | null>(null);
  const enc = useMemo(() => monoEncoding(mono, viewSettings), [mono, viewSettings]);
  const byId = useMemo(() => new Map(mono.samples.map((s) => [s.id, s])), [mono.samples]);

  // [tool translate] overview
  const points = mono.samples.map((s) => ({
    id: s.id,
    ...mono.layout.get(s.id)!,
    color: enc.colorOf(s),
    size: enc.sizeOf(s),
    glyph: { voices: [s.notes], length: s.length, chroma: mono.metrics.get(s.id)?.chroma ?? [] },
    tooltip: sampleTooltip(s, mono),
  }));
  const selected = new Set(selectedIds.filter((id) => byId.has(id)));
  const marked = new Set(markedIds);

  // [tool translate] detail_view
  const details: DetailItem[] = [...selected].map((id) => toDetail(byId.get(id)!, mono, enc.colorOf));
  const markedSamples = markedIds.map((id) => byId.get(id)).filter(Boolean) as MonoSample[];

  const doExport = async () => {
    setExporting('Exporting…');
    try {
      const files = await exportItems(
        markedSamples.map((s) => ({ id: s.id, kind: 'mono', voices: [s.notes], length: s.length, meta: { model: s.model, temperature: s.temperature, session: s.session } })),
        `motifs-${Date.now()}.zip`,
      );
      setExporting(`Exported ${files.length} MIDI files (see Exports tab).`);
    } catch (e) {
      setExporting(`Export failed: ${(e as Error).message}`);
    }
  };

  return (
    <div className="three-col">
      <aside className="panel side">
        <SessionPicker />
        <h2>View settings</h2>
        <ViewSettingsPanel value={viewSettings} onChange={(v) => set({ viewSettings: v })} colorOptions={MONO_COLOR_OPTIONS(!!mono.clusterLabels)} sizeOptions={Object.entries(METRIC_LABELS)} />
        <details className="adjust">
          <summary>
            <h2>Adjust generated samples</h2>
          </summary>
          <AdjustPanel />
        </details>
      </aside>
      <main className="panel center">
        <div className="row">
          <h2>Overview</h2>
          <span className="muted small">{mono.samples.length} samples · positioned by melodic similarity (MDS)</span>
        </div>
        <Overview
          points={points}
          glyphType={viewSettings.glyph}
          selected={selected}
          marked={marked}
          onSelect={(ids, add) => set({ selectedIds: add ? [...new Set([...selectedIds, ...ids])] : ids })}
          legend={mono.samples.length ? <Legend scale={enc.scale} format={enc.format} /> : null}
        />
      </main>
      <aside className="panel side right">
        <DetailView
          items={details}
          marked={marked}
          showGhostLabel="primer"
          onToggleMark={(id) => set({ markedIds: marked.has(id) ? markedIds.filter((x) => x !== id) : [...markedIds, id] })}
          onRemove={(id) => set({ selectedIds: selectedIds.filter((x) => x !== id) })}
        />
        <div className="marked-box">
          <strong>Marked motifs ({markedSamples.length})</strong>
          <div className="chips">
            {markedSamples.map((s) => (
              <span key={s.id} className="chip" onClick={() => set({ selectedIds: [s.id] })}>
                {s.id}
                <button className="link" onClick={(e) => (e.stopPropagation(), set({ markedIds: markedIds.filter((x) => x !== s.id) }))}>
                  ×
                </button>
              </span>
            ))}
          </div>
          <div className="row">
            <button className="primary" disabled={!markedSamples.length} onClick={doExport}>
              Export marked as MIDI
            </button>
            {selected.size > 0 && <button onClick={() => set({ markedIds: [...new Set([...markedIds, ...selected])] })}>Mark all selected</button>}
          </div>
          {exporting && <p className="muted small">{exporting}</p>}
        </div>
      </aside>
    </div>
  );
}

export function toDetail(s: MonoSample, mono: ReturnType<typeof useAnalysis>['mono'], colorOf?: (s: MonoSample) => string): DetailItem {
  const m = mono.metrics.get(s.id);
  return {
    id: s.id,
    title: `${s.id} · ${MODEL_LABELS[s.model]} · T=${s.temperature}`,
    voices: [s.notes],
    length: s.length,
    ghost: mono.primers.get(s.session)?.notes,
    color: colorOf?.(s),
    facts: m
      ? [
          ['key', m.key],
          ['density', m.density.toFixed(2)],
          ['range', `${m.pitchRange} st`],
          ['steps', `${(m.stepRatio * 100).toFixed(0)}%`],
          ['primer sim', m.primerSimilarity.toFixed(2)],
          ...(s.movedNotes ? ([['moved', String(s.movedNotes)]] as [string, string][]) : []),
          ...(mono.clusterLabels ? ([['cluster', String((mono.clusterLabels.get(s.id) ?? 0) + 1)]] as [string, string][]) : []),
        ]
      : [],
  };
}
