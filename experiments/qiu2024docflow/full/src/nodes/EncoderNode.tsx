// process 1: embedding_settings_1 → [model_1 translate] → document_embeddings_1
import type { NodeProps } from '@xyflow/react';
import { useEffect } from 'react';
import { EMBEDDING_NETWORKS } from '../../shared/types';
import { runEncoder } from '../actions';
import { NodeShell } from '../components/NodeShell';
import { titleField } from '../pipeline';
import { useStore } from '../store';
import type { EncoderSettings, PNode } from '../types';
import { useIO } from './hooks';

const NETWORK_INFO: Record<string, string> = {
  haiku: 'BioDual-fast (Claude Haiku concepts + hashed vectors)',
  sonnet: 'BioDual-large (Claude Sonnet concepts + hashed vectors)',
};

export function EncoderNode({ id, data }: NodeProps<PNode>) {
  const { g, input, output } = useIO(id);
  const update = useStore((s) => s.updateSettings);
  const updateData = useStore((s) => s.updateData);
  const s = data.settings as EncoderSettings;
  const corpus = g.corpus;

  // sensible default text fields: title + abstract-like columns
  useEffect(() => {
    if (corpus && !s.textFields.length) {
      const guess = corpus.columns.filter((c) => /title|abstract|text|body|summary/i.test(c));
      update(id, { textFields: guess.length ? guess : [titleField(corpus)] });
    }
  }, [corpus, id, s.textFields.length, update]);

  const change = (patch: Partial<EncoderSettings>) => {
    update(id, patch);
    updateData(id, { embeddingId: undefined }); // settings changed: embeddings must be recomputed
  };
  const toggle = (c: string) => change({ textFields: s.textFields.includes(c) ? s.textFields.filter((x) => x !== c) : [...s.textFields, c] });

  return (
    <NodeShell id={id} type="encoder" label={data.label} run={data.run} input output outputCount={output?.ids.length ?? null} width={320}>
      <label className="field nodrag">Embedding network
        <select value={s.network} onChange={(e) => change({ network: e.target.value as EncoderSettings['network'] })}>
          {EMBEDDING_NETWORKS.map((n) => <option key={n} value={n}>{NETWORK_INFO[n]}</option>)}
        </select>
      </label>
      <div className="field">Document text fields
        <div className="chips nodrag">
          {(corpus?.columns ?? []).map((c) => (
            <label key={c} className={`chip toggle ${s.textFields.includes(c) ? 'on' : ''}`}>
              <input type="checkbox" checked={s.textFields.includes(c)} onChange={() => toggle(c)} hidden />{c}
            </label>
          ))}
          {!corpus && <span className="muted">load a corpus first</span>}
        </div>
      </div>
      <div className="row nodrag">
        <button className="btn" disabled={!input || data.run.status === 'running'} onClick={() => runEncoder(id).catch(() => {})}>
          {data.embeddingId ? 'Re-encode' : 'Encode documents'}
        </button>
        {data.embeddingId && <span className="ok">✓ {input?.ids.length} documents embedded</span>}
        {!input && <span className="muted">connect a Corpus</span>}
      </div>
    </NodeShell>
  );
}
