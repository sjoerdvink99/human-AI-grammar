// Process 1 — Train heightfield generator.
// (modified_vae + training_images* + reference_heightfields*) → [model train] → vae_weights

import { useMemo, useRef, useState } from 'react';
import { api } from '../api';
import {
  MODIFIED_VAE,
  NEUTRAL_ADJUST,
  VaeWeights,
  decodeHeightfield,
  heightLoss,
  trainingLoss,
  trainingStats,
} from '../lib/decoder';
import type { ImageGray, TextureImage } from '../lib/image';
import { grayFromFile, grayToDataUrl, textureFromFile, textureToDataUrl } from '../lib/io';
import { TRAINING_KINDS, generatePair } from '../lib/samples';
import { GrayThumb, Status, TextureThumb, WeightsBars } from './common';

interface Pair {
  name: string;
  texture: TextureImage; // training_images
  height: ImageGray; // reference_heightfields
  include: boolean;
  builtIn: boolean;
}

export function TrainPanel({ weights, onWeights }: { weights: VaeWeights; onWeights: (w: VaeWeights) => void }) {
  const [pairs, setPairs] = useState<Pair[]>(() =>
    TRAINING_KINDS.map((k, i) => ({ name: k, ...generatePair(k, 11 + i), include: true, builtIn: true })),
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [probe, setProbe] = useState<number[] | undefined>();
  const texIn = useRef<HTMLInputElement>(null);
  const hIn = useRef<HTMLInputElement>(null);
  const [pendingTex, setPendingTex] = useState<TextureImage | null>(null);

  const active = pairs.filter((p) => p.include);
  const plain = useMemo(() => active.map((p) => ({ texture: p.texture.gray, height: p.height })), [pairs]);
  const preds = useMemo(
    () => pairs.map((p) => decodeHeightfield(p.texture.gray, weights, { ...NEUTRAL_ADJUST, smoothing: weights.smoothing })),
    [pairs, weights],
  );

  async function train() {
    if (!active.length) return setError('Select at least one training pair.');
    setError(null); setInfo(null);
    try {
      setBusy('Computing feature statistics…');
      await new Promise((r) => setTimeout(r, 10));
      const stats = trainingStats(plain);
      setProbe(stats.probeWeights);
      setBusy('Fine-tuning decoder with the model (this can take a minute)…');
      const res = await api.train(
        active.map((p) => ({ name: p.name, texture: textureToDataUrl(p.texture), height: grayToDataUrl(p.height) })),
        stats,
      );
      const before = trainingLoss(plain, weights);
      const loss = trainingLoss(plain, res.weights);
      const saved = await api.saveWeights({ ...res.weights, loss });
      onWeights(saved);
      setInfo(`Training MSE ${before.toFixed(4)} → ${loss.toFixed(4)}${res.costUsd ? ` · model cost $${res.costUsd.toFixed(3)}` : ''}`);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function reset() {
    onWeights(await api.resetWeights());
    setInfo('Weights reset to the untrained default.');
  }

  return (
    <div className="panel">
      <h2>Train heightfield generator</h2>
      <p className="hint">Fine-tunes the decoder on paired texture photos and reference heightfields. The resulting weights are used by every stylization.</p>

      <section>
        <h3>Decoder (modified VAE)</h3>
        <code className="formal">{MODIFIED_VAE.formula}</code>
        <p className="hint small">{MODIFIED_VAE.notes}</p>
      </section>

      <section>
        <h3>Training pairs <span className="muted">({active.length} selected)</span></h3>
        <div className="pairs">
          {pairs.map((p, i) => {
            const pred = preds[i];
            return (
              <div key={i} className={`pair ${p.include ? '' : 'off'}`}>
                <label className="pair-head">
                  <input type="checkbox" checked={p.include} onChange={() => setPairs(pairs.map((q, j) => (j === i ? { ...q, include: !q.include } : q)))} />
                  {p.name}
                  {!p.builtIn && <button className="link" onClick={() => setPairs(pairs.filter((_, j) => j !== i))}>remove</button>}
                </label>
                <div className="pair-imgs">
                  <TextureThumb tex={p.texture} size={64} title="training image" />
                  <GrayThumb img={p.height} size={64} title="reference heightfield" />
                  <GrayThumb img={pred} size={64} title="current decoder output" />
                </div>
                <div className="pair-loss muted">MSE {heightLoss(pred, p.height).toFixed(4)}</div>
              </div>
            );
          })}
        </div>
        <p className="hint small">Each pair: texture · reference heightfield · current decoder output.</p>
        <div className="row">
          <button onClick={() => texIn.current?.click()}>{pendingTex ? `Texture: ${pendingTex.name} — now pick its heightfield` : 'Add pair: texture photo…'}</button>
          {pendingTex && <button onClick={() => hIn.current?.click()}>…reference heightfield</button>}
        </div>
        <input ref={texIn} type="file" accept="image/*" hidden onChange={async (e) => {
          const f = e.target.files?.[0]; if (f) setPendingTex(await textureFromFile(f)); e.target.value = '';
        }} />
        <input ref={hIn} type="file" accept="image/*" hidden onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f && pendingTex) {
            const height = await grayFromFile(f);
            setPairs([...pairs, { name: pendingTex.name, texture: pendingTex, height, include: true, builtIn: false }]);
            setPendingTex(null);
          }
          e.target.value = '';
        }} />
      </section>

      <section>
        <h3>vae_weights</h3>
        <WeightsBars w={weights} compare={probe} />
        {probe && <p className="hint small">Ticks: least-squares linear probe given to the model as a hint.</p>}
        {weights.rationale && <p className="hint small">“{weights.rationale}”</p>}
      </section>

      <div className="row">
        <button className="primary" disabled={!!busy} onClick={train}>Fine-tune decoder</button>
        <button disabled={!!busy} onClick={reset}>Reset to default</button>
      </div>
      <Status busy={busy} error={error}>{info}</Status>
    </div>
  );
}
