// Process 1 steps 3–6 (association_settings → candidates → associations → association)
// and Process 2 (explore alternative associations).
import { useState } from 'react';
import { downstreamOf, useStore } from '../state.ts';
import { post } from '../api.ts';
import type { Association, AssociationSettings } from '../types.ts';
import { Busy, ErrorBox, Section, Toggle, useTask } from '../components/ui.tsx';

const CATEGORIES = ['animals', 'people', 'fantasy creatures', 'food', 'vehicles', 'plants', 'buildings', 'objects'];

function AssocCard({
  a,
  selected,
  dim,
  onClick,
}: {
  a: Association;
  selected?: boolean;
  dim?: boolean;
  onClick?: () => void;
}) {
  return (
    <button className={`card assoc ${selected ? 'selected' : ''} ${dim ? 'dim' : ''}`} onClick={onClick} disabled={!onClick}>
      <div className="assoc-title">
        <strong>{a.subject}</strong>
        {a.fit !== undefined && (
          <span className="fit" title="shape fit judged by the model">
            <span className="fitbar" style={{ width: `${Math.round(a.fit * 100)}%` }} />
          </span>
        )}
      </div>
      <div className="muted small">object = {a.component}</div>
      {a.rationale && <div className="small">{a.rationale}</div>}
    </button>
  );
}

export function AssociationStep({ next }: { next: () => void }) {
  const { s, patch } = useStore();
  const t = useTask();
  const t2 = useTask();
  const [showRejected, setShowRejected] = useState(false);
  const set = (p: Partial<AssociationSettings>) => patch({ association_settings: { ...s.association_settings, ...p } });

  // [model_2 generate]~ → [model_2 select]
  const generate = () =>
    t.run('Imagining what this shape could become…', async () => {
      const r = await post<{ association_candidates: Association[]; associations: Association[] }>(
        '/api/associations/generate',
        { found_object: s.found_object, association_settings: s.association_settings },
      );
      patch({ association_candidates: r.association_candidates, associations: r.associations });
    });

  // [human select] association
  const choose = (a: Association) => {
    if (s.association && a.subject === s.association.subject && a.component === s.association.component) return;
    patch({
      ...downstreamOf.association(),
      association: a,
      association_history: [...s.association_history, a],
      association_variants_1: [],
      association_variants_2: [],
    });
  };

  // Process 2: [human specify] → [model_2 generate]~ → [model_2 select]
  const explore = () =>
    t2.run('Finding related ideas…', async () => {
      const r = await post<{ association_variants_1: Association[]; association_variants_2: Association[] }>(
        '/api/associations/variants',
        {
          found_object: s.found_object,
          association: s.association,
          association_settings: s.association_settings,
          association_variant_settings: s.association_variant_settings,
        },
      );
      patch({ association_variants_1: r.association_variants_1, association_variants_2: r.association_variants_2 });
    });

  const rejected = s.association_candidates.filter(
    (c) => !s.associations.some((a) => a.subject === c.subject && a.component === c.component),
  );
  const isSel = (a: Association) => s.association?.subject === a.subject && s.association?.component === a.component;
  const variantsRejected = s.association_variants_1.filter(
    (c) => !s.association_variants_2.some((a) => a.subject === c.subject && a.component === c.component),
  );

  return (
    <div className="step">
      <div className="two-col wide-left">
        <Section title="Your creative preferences">
          <div className="field">
            <label>Categories</label>
            <div className="chips">
              {CATEGORIES.map((c) => (
                <button
                  key={c}
                  className={`chip ${s.association_settings.categories.includes(c) ? 'on' : ''}`}
                  onClick={() =>
                    set({
                      categories: s.association_settings.categories.includes(c)
                        ? s.association_settings.categories.filter((x) => x !== c)
                        : [...s.association_settings.categories, c],
                    })
                  }
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label>The object becomes…</label>
            <Toggle
              options={['whole', 'part', 'either'] as const}
              value={s.association_settings.interpretation}
              onChange={(v) => set({ interpretation: v })}
            />
          </div>
          <div className="field">
            <label>Things you like (optional)</label>
            <input
              type="text"
              placeholder="e.g. space, the ocean, my cat"
              value={s.association_settings.interests}
              onChange={(e) => set({ interests: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Number of ideas: {s.association_settings.count}</label>
            <input type="range" min={4} max={12} value={s.association_settings.count} onChange={(e) => set({ count: Number(e.target.value) })} />
          </div>
          <button className="primary" onClick={generate} disabled={!!t.busy}>
            {s.associations.length ? 'Generate new ideas' : 'Generate ideas'}
          </button>
          <Busy label={t.busy} />
          <ErrorBox error={t.error} onRetry={generate} />
        </Section>

        <Section
          title="What could it become?"
          aside={
            rejected.length > 0 && (
              <label className="small muted">
                <input type="checkbox" checked={showRejected} onChange={(e) => setShowRejected(e.target.checked)} /> show{' '}
                {rejected.length} filtered out
              </label>
            )
          }
        >
          {!s.associations.length && <p className="muted">Ideas appear here. The model proposes subject–component pairs, then keeps the ones whose shape fits.</p>}
          <div className="grid cards">
            {s.associations.map((a, i) => (
              <AssocCard key={i} a={a} selected={isSel(a)} onClick={() => choose(a)} />
            ))}
            {showRejected && rejected.map((a, i) => <AssocCard key={`r${i}`} a={a} dim />)}
          </div>
        </Section>
      </div>

      {s.association && (
        <Section title={`Related ideas for “${s.association.subject}”`}>
          <div className="row">
            <Toggle
              options={['subject', 'component'] as const}
              value={s.association_variant_settings.vary}
              onChange={(v) => patch({ association_variant_settings: { ...s.association_variant_settings, vary: v } })}
            />
            <span className="muted small">
              {s.association_variant_settings.vary === 'subject'
                ? `other subjects where the object is still “${s.association.component}”`
                : `other parts of a ${s.association.subject} the object could be`}
            </span>
            <button onClick={explore} disabled={!!t2.busy}>
              Explore
            </button>
          </div>
          <Busy label={t2.busy} />
          <ErrorBox error={t2.error} onRetry={explore} />
          <div className="grid cards">
            {s.association_variants_2.map((a, i) => (
              <AssocCard key={i} a={a} selected={isSel(a)} onClick={() => choose(a)} />
            ))}
            {variantsRejected.map((a, i) => (
              <AssocCard key={`vr${i}`} a={a} dim />
            ))}
          </div>
          {s.association_history.length > 1 && (
            <p className="muted small">Earlier picks: {s.association_history.slice(0, -1).map((a) => a.subject).join(' → ')}</p>
          )}
        </Section>
      )}

      <div className="row end">
        <button className="primary" disabled={!s.association} onClick={next}>
          Describe the scene →
        </button>
      </div>
    </div>
  );
}
