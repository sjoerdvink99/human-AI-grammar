import { useEffect, useState } from "react";
import type { TrainingPair, VaeWeights } from "../../shared/types.ts";
import { HEIGHTFIELD_SIZE } from "../../shared/types.ts";
import { api } from "../lib/api.ts";
import { fileToDataUrl, loadImage, luminanceGrid } from "../lib/image.ts";
import { WeightBars } from "./common.tsx";

interface PairRef { name: string; texture: string; height: string }

/**
 * Process 1:
 * (modified_vae_1: artifact formal) + (training_images_1: artifact visual)* + (reference_heightfields_1: artifact visual)*
 * -> [model train] -> (vae_weights_1: artifact numeric)
 */
export function TrainPanel({ weights, onTrained }: { weights: VaeWeights | null; onTrained: (w: VaeWeights) => void }) {
  const [modifiedVae, setModifiedVae] = useState("");
  const [pairs, setPairs] = useState<PairRef[]>([]);
  const [epochs, setEpochs] = useState(2);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newTex, setNewTex] = useState<string | null>(null);
  const [newHeight, setNewHeight] = useState<string | null>(null);
  const [newName, setNewName] = useState("");

  useEffect(() => {
    api.modifiedVae().then((r) => setModifiedVae(r.spec));
    api.trainingSet().then((r) => setPairs(r.pairs));
  }, []);

  const train = async () => {
    setBusy(true); setError(null);
    try {
      const data: TrainingPair[] = await Promise.all(pairs.map(async (p) => ({
        name: p.name,
        texture: luminanceGrid(await loadImage(p.texture), HEIGHTFIELD_SIZE),
        height: luminanceGrid(await loadImage(p.height), HEIGHTFIELD_SIZE),
      })));
      const { weights } = await api.train(modifiedVae, data, epochs);
      onTrained(weights);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="panel-grid">
      <section className="card">
        <h3>Modified VAE <small>modified_vae · formal</small></h3>
        <textarea className="code" spellCheck={false} value={modifiedVae} onChange={(e) => setModifiedVae(e.target.value)} rows={18} />
      </section>
      <section className="card">
        <h3>Training pairs <small>training_images* + reference_heightfields*</small></h3>
        <div className="pairs">
          {pairs.map((p) => (
            <div className="pair" key={p.name}>
              <img src={p.texture} alt="" title="training image" />
              <span className="arrow">→</span>
              <img src={p.height} alt="" title="reference heightfield" />
              <span className="pname">{p.name}</span>
              <button className="link" onClick={() => setPairs(pairs.filter((q) => q !== p))} title="remove">✕</button>
            </div>
          ))}
        </div>
        <div className="add-pair">
          <input placeholder="name" value={newName} onChange={(e) => setNewName(e.target.value)} />
          <label className="filebtn">texture image<input type="file" accept="image/*" hidden onChange={async (e) => e.target.files?.[0] && setNewTex(await fileToDataUrl(e.target.files[0]))} /></label>
          {newTex && <img src={newTex} alt="" />}
          <label className="filebtn">heightfield<input type="file" accept="image/*" hidden onChange={async (e) => e.target.files?.[0] && setNewHeight(await fileToDataUrl(e.target.files[0]))} /></label>
          {newHeight && <img src={newHeight} alt="" />}
          <button disabled={!newTex || !newHeight} onClick={() => { setPairs([...pairs, { name: newName || `pair ${pairs.length + 1}`, texture: newTex!, height: newHeight! }]); setNewTex(null); setNewHeight(null); setNewName(""); }}>Add pair</button>
        </div>
      </section>
      <section className="card span2">
        <h3>Train <small>[model train] → vae_weights</small></h3>
        <div className="row">
          <label>Epochs <select value={epochs} onChange={(e) => setEpochs(Number(e.target.value))}>{[1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}</select></label>
          <button className="primary" disabled={busy || !pairs.length} onClick={train}>{busy ? <><span className="spinner" /> Training… (one model call per epoch)</> : weights ? "Retrain" : "Train"}</button>
          {error && <span className="error">{error}</span>}
        </div>
        {weights ? <WeightBars weights={weights} /> : <p className="muted">No trained weights yet. Train once before stylizing.</p>}
      </section>
    </div>
  );
}
