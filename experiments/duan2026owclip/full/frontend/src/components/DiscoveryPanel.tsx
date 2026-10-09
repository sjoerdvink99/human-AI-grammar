import { useEffect, useState } from "react";
import { api, CropItem } from "../api";
import ClusterView from "./ClusterView";
import CropGrid from "./CropGrid";
import RelatedView from "./RelatedView";

interface Props {
  unknownCount: number;
  version: number;
  onCreated: (name: string) => void;
  onError: (e: unknown) => void;
}

type Mode = "cluster" | "related";

/** Processes 2 and 3 — alternative modes that both end in [human assign] class_name_1. */
export default function DiscoveryPanel({ unknownCount, version, onCreated, onError }: Props) {
  const [mode, setMode] = useState<Mode>("cluster");
  const [selection, setSelection] = useState<Record<Mode, CropItem[]>>({ cluster: [], related: [] });
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const items = selection[mode];

  useEffect(() => setSelection({ cluster: [], related: [] }), [version]);

  const create = () => {
    setSaving(true);
    api
      .createClass(name, mode, items.map((i) => i.id))
      .then((c) => {
        setName("");
        onCreated(c.name);
      })
      .catch(onError)
      .finally(() => setSaving(false));
  };

  return (
    <div className="panel-body">
      <div className="tabs">
        <button className={mode === "cluster" ? "on" : ""} onClick={() => setMode("cluster")}>
          Clusters
        </button>
        <button className={mode === "related" ? "on" : ""} onClick={() => setMode("related")}>
          Related images
        </button>
      </div>
      {mode === "cluster" ? (
        <ClusterView
          unknownCount={unknownCount}
          version={version}
          onSelection={(s) => setSelection((p) => ({ ...p, cluster: s }))}
          onError={onError}
        />
      ) : (
        <RelatedView version={version} onSelection={(s) => setSelection((p) => ({ ...p, related: s }))} onError={onError} />
      )}

      <section className="selection">
        <h3>
          {mode === "cluster" ? "Images in lasso" : "Related images"} <span className="muted">({items.length})</span>
        </h3>
        <CropGrid
          items={items}
          size={56}
          showScore={mode === "related"}
          maxHeight={200}
          empty={mode === "cluster" ? "Draw a lasso on the scatter plot." : "Click a sample image."}
        />
        <form
          className="name-form"
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          <input
            placeholder="Name the potential new class, e.g. giraffe"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={items.length === 0}
          />
          <button className="primary" disabled={!name.trim() || items.length === 0 || saving}>
            {saving ? "Creating…" : "Name class"}
          </button>
        </form>
      </section>
    </div>
  );
}
