// Chain execution view: chain diagram on top, then each step with its prompt followed by the layer it produces.
// Implements Processes 1–7 on the shared chain engine.
import { useState } from "react";
import { useChain } from "../chain/useChain";
import { downstreamOfLayer, isInPlace, selectVersion, stepOrder, writeLayer, writePrompt } from "../chain/engine";
import { ChainGraph } from "../components/ChainGraph";
import { LayerCard } from "../components/LayerCard";
import { StepCard } from "../components/StepCard";
import { Flashcards, Metaphors, VegaResult } from "../components/Results";
import type { Layer } from "../chain/types";

export function ChainView({ presetId }: { presetId: string }) {
  const { chain, setChain, status, busy, runAll, runStep, runFrom, runDownstream, cancel, reset } = useChain(presetId);
  const [editing, setEditing] = useState(false);

  const order = stepOrder(chain);
  const produced = new Set(chain.steps.filter((s) => !isInPlace(s)).map((s) => s.output));
  const sources = chain.layers.filter((l) => !produced.has(l.id));
  const shown = new Set<string>(sources.map((l) => l.id));

  const focus = (kind: "layer" | "step", id: string) =>
    document.getElementById(`${kind}-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });

  const layerCard = (l: Layer) => (
    <LayerCard key={`L-${l.id}`} layer={l} busy={busy}
      downstreamCount={downstreamOfLayer(chain, l.id).length}
      onSave={(v) => setChain((c) => writeLayer(c, l.id, v, "human"))}
      onSelectVersion={(i) => setChain((c) => selectVersion(c, l.id, i))}
      onRunDownstream={() => runDownstream(l.id)} />
  );

  return (
    <div className="chain-view">
      <div className="toolbar">
        <div>
          <h2>{chain.title}</h2>
          <p className="muted">{chain.description}</p>
        </div>
        <span className="spacer" />
        <button className={editing ? "on" : ""} onClick={() => setEditing(!editing)}>{editing ? "Done editing" : "Edit chain"}</button>
        <button onClick={() => { if (confirm("Reset this chain to its preset? All versions are discarded.")) reset(); }} disabled={busy}>Reset</button>
        {busy ? <button onClick={cancel}>Stop</button> : <button className="primary" onClick={runAll} disabled={!chain.steps.length}>Run chain ▸</button>}
      </div>

      <ChainGraph chain={chain} status={status} editing={editing} onChange={(c) => setChain(c)} onFocus={focus} />

      {chain.resultView && (
        <div className="result-panel">
          <h3>Result</h3>
          {chain.resultView === "flashcards" && <Flashcards chain={chain} />}
          {chain.resultView === "metaphors" && <Metaphors chain={chain} />}
          {chain.resultView === "vega" && <VegaResult chain={chain} />}
        </div>
      )}

      <div className="flow">
        {sources.map(layerCard)}
        {order.map((s) => {
          const out = chain.layers.find((l) => l.id === s.output);
          const showOut = out && (!shown.has(out.id) || isInPlace(s));
          if (out) shown.add(out.id);
          return (
            <div key={s.id} className="flow-step">
              <div className="arrow-down">↓</div>
              <StepCard chain={chain} step={s} status={status[s.id]} busy={busy}
                onSavePrompt={(p) => setChain((c) => writePrompt(c, s.id, p))}
                onRun={() => runStep(s.id)} onRunFrom={() => runFrom(s.id)} />
              {showOut && <><div className="arrow-down">↓{isInPlace(s) && <span className="hint"> rewrites {out.name} as a new version</span>}</div>{layerCard(out)}</>}
            </div>
          );
        })}
        {chain.layers.filter((l) => !shown.has(l.id)).map(layerCard)}
      </div>
    </div>
  );
}
