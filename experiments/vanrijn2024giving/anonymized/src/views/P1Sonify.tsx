// Process 1: r1+r2+r3 -[tool_1 translate]-> r4 -[model translate]~-> r5 -[tool_1 modify]-> r6
//            -[human select]-> r7 -[tool_2 compose]-> r1+r2+r3 (loop)
import { useState } from 'react';
import type { Features, Item, RawAudio, Sound, SoundSelection } from '../../shared/types.ts';
import { FEATURE_KEYS } from '../../shared/types.ts';
import { api } from '../api.ts';
import type { ViewProps } from '../App.tsx';
import { Bar, ErrorLine, Step, useAsync } from '../components.tsx';
import { extractImageFeatures } from '../tools/tool1_translate.ts';

type Status = { phase: 'translating' | 'processing' } | { phase: 'error'; msg: string };

export function P1Sonify({ db, setDb }: ViewProps) {
  const measure = useAsync();
  const compose = useAsync();
  const [status, setStatus] = useState<Record<string, Status | undefined>>({});
  // r7 — pending human selections, keyed by soundId
  const [pending, setPending] = useState<Record<string, SoundSelection>>({});

  const featuresOf = (id: string) => db.features.find((f) => f.itemId === id);
  const decisionOf = (s: Sound) =>
    pending[s.id]?.decision ?? db.selections.find((x) => x.soundId === s.id)?.decision;

  // tool_1 translate (browser canvas)
  const runMeasure = (items: Item[]) =>
    measure.run(async () => {
      const feats: Features[] = [];
      for (const it of items) feats.push(await extractImageFeatures(it.id, it.image));
      const all = await api.post<Features[]>('/api/features', { features: feats });
      setDb((d) => ({ ...d, features: all }));
    });

  // [model translate]~ then tool_1 modify, one item at a time
  const sonify = async (item: Item) => {
    setStatus((s) => ({ ...s, [item.id]: { phase: 'translating' } }));
    try {
      const raw = await api.post<RawAudio>('/api/sonify', { itemId: item.id });
      setDb((d) => ({ ...d, rawAudio: [...d.rawAudio, raw] }));
      setStatus((s) => ({ ...s, [item.id]: { phase: 'processing' } }));
      const sound = await api.post<Sound>('/api/process-audio', { rawId: raw.id });
      setDb((d) => ({ ...d, sounds: [...d.sounds, sound] }));
      setStatus((s) => ({ ...s, [item.id]: undefined }));
    } catch (e) {
      setStatus((s) => ({ ...s, [item.id]: { phase: 'error', msg: e instanceof Error ? e.message : String(e) } }));
    }
  };
  const sonifyMany = async (items: Item[]) => {
    const queue = [...items];
    const worker = async () => {
      for (let it = queue.shift(); it; it = queue.shift()) await sonify(it);
    };
    await Promise.all([worker(), worker()]);
  };

  const runCompose = () =>
    compose.run(async () => {
      const r = await api.post<{ items: Item[]; selections: SoundSelection[] }>('/api/compose', {
        selections: Object.values(pending),
      });
      setDb((d) => ({ ...d, items: r.items, selections: r.selections }));
      setPending({});
    });

  const measured = db.items.filter((i) => featuresOf(i.id));
  const unsonified = measured.filter((i) => !db.sounds.some((s) => s.itemId === i.id));
  const pendingCount = Object.keys(pending).length;

  return (
    <div>
      <AddItemForm onAdded={(it) => setDb((d) => ({ ...d, items: [...d.items, it] }))} />
      <div className="toolbar">
        <Step id="r1+r2+r3 → r4" actor="tool_1 translate" title="Measure images">
          <button disabled={measure.busy} onClick={() => runMeasure(db.items.filter((i) => !featuresOf(i.id)))}>
            {measure.busy ? 'Measuring…' : `Measure ${db.items.filter((i) => !featuresOf(i.id)).length} new`}
          </button>
          <button className="ghost" disabled={measure.busy} onClick={() => runMeasure(db.items)}>Re-measure all</button>
          <ErrorLine error={measure.error} />
        </Step>
        <Step id="→ r5 → r6" actor="model translate~" title="Sonify (model) and finish audio (tool_1 modify)">
          <button disabled={unsonified.length === 0} onClick={() => sonifyMany(unsonified)}>
            Sonify {unsonified.length} without sound
          </button>
        </Step>
        <Step id="r7 → r1+r2+r3" actor="tool_2 compose" title="Attach kept sounds to the collection">
          <button disabled={pendingCount === 0 || compose.busy} onClick={runCompose}>
            Compose {pendingCount} decision{pendingCount === 1 ? '' : 's'}
          </button>
          <ErrorLine error={compose.error} />
        </Step>
      </div>

      <div className="cards">
        {db.items.map((it) => {
          const f = featuresOf(it.id);
          const st = status[it.id];
          const sounds = db.sounds.filter((s) => s.itemId === it.id);
          return (
            <article key={it.id} className="card">
              <img src={it.image} alt={it.record.title} />
              <h4>{it.record.title}</h4>
              <p className="meta">
                {[it.record.creator, it.record.year, it.record.medium, it.record.style].filter(Boolean).join(' · ')}
              </p>
              <p className="caption">{it.caption}</p>
              {it.record.keywords.length > 0 && <p className="kw">{it.record.keywords.join(', ')}</p>}
              {f ? (
                <div className="features" aria-label="r4 image measurements">
                  {FEATURE_KEYS.map((k) => (
                    <Bar key={k} label={k} value={f[k]} />
                  ))}
                </div>
              ) : (
                <p className="muted">Not measured yet (r4).</p>
              )}
              <div className="row">
                <button disabled={!f || !!(st && st.phase !== 'error')} onClick={() => sonify(it)}>
                  {sounds.length ? 'Generate another' : 'Sonify'}
                </button>
                {st && st.phase !== 'error' && (
                  <span className="spinner">{st.phase === 'translating' ? 'Model composing…' : 'Processing audio…'}</span>
                )}
                <span className="badge">{it.soundIds.length} attached</span>
              </div>
              {st?.phase === 'error' && <p className="error">{st.msg}</p>}
              {sounds.map((s) => {
                const raw = db.rawAudio.find((r) => r.id === s.rawId);
                const dec = decisionOf(s);
                const isPending = !!pending[s.id];
                return (
                  <div key={s.id} className={'candidate ' + (dec ?? '')}>
                    <div className="cand-head">
                      <b>{s.title}</b>
                      {raw && (
                        <small>
                          {raw.score.tempo} bpm · {raw.score.key} {raw.score.scale} · {raw.score.lead}/{raw.score.bass}/
                          {raw.score.chord}
                        </small>
                      )}
                    </div>
                    {raw?.score.rationale && <p className="rationale">{raw.score.rationale}</p>}
                    <label className="player">
                      <span>finished (r6)</span>
                      <audio controls src={s.file} preload="none" />
                    </label>
                    {raw && (
                      <details>
                        <summary>raw model rendering (r5)</summary>
                        <audio controls src={raw.file} preload="none" />
                      </details>
                    )}
                    <div className="row" role="group" aria-label="human select (r7)">
                      {(['keep', 'discard'] as const).map((d) => (
                        <button
                          key={d}
                          className={dec === d ? 'on' : 'ghost'}
                          onClick={() =>
                            setPending((p) => ({ ...p, [s.id]: { itemId: it.id, soundId: s.id, decision: d } }))
                          }
                        >
                          {d}
                        </button>
                      ))}
                      {isPending && <small className="muted">pending compose</small>}
                      {it.soundIds.includes(s.id) && <span className="badge ok">attached</span>}
                    </div>
                  </div>
                );
              })}
            </article>
          );
        })}
      </div>
    </div>
  );
}

function AddItemForm({ onAdded }: { onAdded: (it: Item) => void }) {
  const a = useAsync();
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button className="ghost add" onClick={() => setOpen(true)}>
        + Add item to collection
      </button>
    );
  return (
    <form
      className="add-form"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        const rec = {
          title: fd.get('title'),
          creator: fd.get('creator'),
          year: fd.get('year'),
          medium: fd.get('medium'),
          style: fd.get('style'),
          keywords: String(fd.get('keywords') || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        };
        const body = new FormData();
        body.append('image', fd.get('image') as File);
        body.append('caption', String(fd.get('caption') || ''));
        body.append('record', JSON.stringify(rec));
        a.run(async () => {
          onAdded(await api.post<Item>('/api/items', body));
          form.reset();
          setOpen(false);
        });
      }}
    >
      <label>Image (r1)<input name="image" type="file" accept="image/*" required /></label>
      <label className="wide">Caption (r2)<textarea name="caption" rows={2} /></label>
      <fieldset>
        <legend>Record (r3)</legend>
        <input name="title" placeholder="title" required />
        <input name="creator" placeholder="creator" />
        <input name="year" placeholder="year" type="number" />
        <input name="medium" placeholder="medium" />
        <input name="style" placeholder="style" />
        <input name="keywords" placeholder="keywords, comma separated" />
      </fieldset>
      <div className="row">
        <button disabled={a.busy}>Add</button>
        <button type="button" className="ghost" onClick={() => setOpen(false)}>Cancel</button>
      </div>
      <ErrorLine error={a.error} />
    </form>
  );
}
