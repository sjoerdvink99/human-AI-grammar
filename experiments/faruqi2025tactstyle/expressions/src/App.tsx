import { useEffect, useState } from "react";
import type * as THREE from "three";
import type { VaeWeights } from "../shared/types.ts";
import { api } from "./lib/api.ts";
import { normalizeMesh, subdivideMesh } from "./lib/mesh.ts";
import { TrainPanel } from "./components/TrainPanel.tsx";
import { StylizePanel } from "./components/StylizePanel.tsx";
import { SegmentPanel, type Round } from "./components/SegmentPanel.tsx";

/** Mesh state shared by processes 2, 3 and 4. */
export interface MeshPipeline {
  mesh: THREE.BufferGeometry | null;
  meshName: string;
  normalizedMesh: THREE.BufferGeometry | null;
  /** prepared_mesh as produced by tool_2 expand (process 2 starts here) */
  preparedMesh: THREE.BufferGeometry | null;
  /** prepared_mesh versions across process-3 rounds; [0] is the unstyled prepared mesh */
  preparedVersions: THREE.BufferGeometry[];
  rounds: Round[];
  prepStatus: "idle" | "normalizing" | "subdividing";
}

const tick = () => new Promise((r) => setTimeout(r, 30));

export default function App() {
  const [tab, setTab] = useState<1 | 2 | 3>(2);
  const [weights, setWeights] = useState<VaeWeights | null>(null);
  const [pipeline, setPipeline] = useState<MeshPipeline>({ mesh: null, meshName: "", normalizedMesh: null, preparedMesh: null, preparedVersions: [], rounds: [], prepStatus: "idle" });

  useEffect(() => {
    api.weights().then(({ weights }) => { setWeights(weights); if (!weights) setTab(1); }).catch(() => setTab(1));
  }, []);

  // mesh_1 -> [tool_1 modify] -> normalized_mesh_1 -> [tool_2 expand] -> prepared_mesh_1 (triggered by loading a mesh)
  const loadMesh = async (mesh: THREE.BufferGeometry, name: string) => {
    setPipeline({ mesh, meshName: name, normalizedMesh: null, preparedMesh: null, preparedVersions: [], rounds: [], prepStatus: "normalizing" });
    await tick();
    const normalizedMesh = normalizeMesh(mesh);
    setPipeline((p) => ({ ...p, normalizedMesh, prepStatus: "subdividing" }));
    await tick();
    const prepared = subdivideMesh(normalizedMesh);
    setPipeline((p) => ({ ...p, preparedMesh: prepared, preparedVersions: [prepared], prepStatus: "idle" }));
  };

  return (
    <div className="app">
      <header>
        <h1>System X <span>texture → tactile relief</span></h1>
        <nav>
          <button className={tab === 1 ? "active" : ""} onClick={() => setTab(1)}>1 · Train model {weights ? "✓" : ""}</button>
          <button className={tab === 2 ? "active" : ""} onClick={() => setTab(2)}>2 · Stylize whole model</button>
          <button className={tab === 3 ? "active" : ""} onClick={() => setTab(3)}>3 · Stylize segments</button>
        </nav>
      </header>
      <div style={{ display: tab === 1 ? "block" : "none" }}><TrainPanel weights={weights} onTrained={setWeights} /></div>
      <div style={{ display: tab === 2 ? "block" : "none" }}><StylizePanel weights={weights} pipeline={pipeline} onLoadMesh={loadMesh} /></div>
      {tab === 3 && (
        <SegmentPanel
          weights={weights}
          pipeline={pipeline}
          onCommit={(g, round) => setPipeline((p) => ({ ...p, preparedVersions: [...p.preparedVersions, g], rounds: [...p.rounds, round] }))}
          onRevert={(v) => setPipeline((p) => ({ ...p, preparedVersions: p.preparedVersions.slice(0, v + 1), rounds: p.rounds.slice(0, v) }))}
        />
      )}
    </div>
  );
}
