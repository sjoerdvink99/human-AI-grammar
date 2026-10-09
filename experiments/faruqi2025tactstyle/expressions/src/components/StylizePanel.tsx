import { useEffect, useMemo, useRef, useState } from "react";
import type * as THREE from "three";
import type { Heightfield, VaeWeights } from "../../shared/types.ts";
import { api } from "../lib/api.ts";
import type { TextureImage } from "../lib/image.ts";
import { colorMesh, coloredMeshSummary, displaceMesh, exportStl, faceCount, loadMeshFile, SAMPLE_MESHES } from "../lib/mesh.ts";
import { MeshViewer, type ViewItem } from "./MeshViewer.tsx";
import { MagnificationSlider, TexturePicker } from "./TexturePicker.tsx";
import { HeightfieldImage, Step, type StepStatus } from "./common.tsx";
import type { MeshPipeline } from "../App.tsx";

/**
 * Process 2: mesh -> [tool_1 modify] normalized_mesh -> [tool_2 expand] prepared_mesh -> [human specify]
 * texture_prompt + magnification -> [tool_3 modify] colored_mesh -> [model generate]~ heightfield
 * -> [tool_1 modify] stylized_mesh -> [tool_1 translate] comparison_preview -> [tool_1 execute] exported_mesh
 */
export function StylizePanel({ weights, pipeline, onLoadMesh }: { weights: VaeWeights | null; pipeline: MeshPipeline; onLoadMesh: (g: THREE.BufferGeometry, name: string) => void }) {
  const { mesh, meshName, normalizedMesh, preparedMesh, prepStatus } = pipeline;
  const [texturePrompt, setTexturePrompt] = useState<TextureImage | null>(null);
  const [magnification, setMagnification] = useState(1.5);
  const [coloredMesh, setColoredMesh] = useState<THREE.BufferGeometry | null>(null);
  const [heightfield, setHeightfield] = useState<Heightfield | null>(null);
  const [stylizedMesh, setStylizedMesh] = useState<THREE.BufferGeometry | null>(null);
  const [genStatus, setGenStatus] = useState<StepStatus>("todo");
  const [error, setError] = useState<string | null>(null);
  const [wire, setWire] = useState(false);
  const [view, setView] = useState<"comparison" | "colored" | "prepared">("prepared");
  const runId = useRef(0);

  // a new mesh invalidates downstream results
  useEffect(() => { setColoredMesh(null); setHeightfield(null); setStylizedMesh(null); setGenStatus("todo"); setView("prepared"); }, [preparedMesh]);

  // [tool_1 modify] heightfield + magnification -> stylized_mesh (re-run when the magnification changes)
  useEffect(() => {
    if (!preparedMesh || !heightfield) return;
    const t = setTimeout(() => { setStylizedMesh(displaceMesh(preparedMesh, heightfield.grid, magnification)); }, 120);
    return () => clearTimeout(t);
  }, [heightfield, magnification, preparedMesh]);

  const stylize = async () => {
    if (!preparedMesh || !texturePrompt || !weights) return;
    const id = ++runId.current;
    setError(null);
    setStylizedMesh(null); setHeightfield(null);
    // [tool_3 modify] prepared_mesh + texture_prompt -> colored_mesh
    const colored = colorMesh(preparedMesh, texturePrompt);
    setColoredMesh(colored);
    setView("colored");
    // [model generate]~ colored_mesh + texture_prompt + vae_weights -> heightfield
    setGenStatus("running");
    try {
      const { heightfield } = await api.heightfield({ texture: texturePrompt.features, coloredMesh: coloredMeshSummary(colored), weights });
      if (id !== runId.current) return;
      setHeightfield(heightfield);
      setGenStatus("done");
      setView("comparison");
    } catch (e) {
      if (id !== runId.current) return;
      setGenStatus("error");
      setError((e as Error).message);
    }
  };

  const items: ViewItem[] = useMemo(() => {
    if (view === "comparison" && stylizedMesh && normalizedMesh)
      return [{ geometry: normalizedMesh, label: `original — ${meshName}` }, { geometry: stylizedMesh, label: `stylized — ${texturePrompt?.name} · ${magnification.toFixed(1)} mm` }];
    if (view !== "prepared" && coloredMesh) return [{ geometry: coloredMesh, label: `colored mesh — ${texturePrompt?.name}`, vertexColors: true }];
    if (preparedMesh) return [{ geometry: preparedMesh, label: `prepared mesh — ${faceCount(preparedMesh).toLocaleString()} faces`, wireframe: wire }];
    if (normalizedMesh) return [{ geometry: normalizedMesh, label: "normalized mesh" }];
    if (mesh) return [{ geometry: mesh, label: meshName }];
    return [];
  }, [view, stylizedMesh, normalizedMesh, coloredMesh, preparedMesh, mesh, wire, meshName, texturePrompt, magnification]);

  const s = (done: boolean, running = false): StepStatus => (running ? "running" : done ? "done" : "todo");

  return (
    <div className="workspace">
      <aside className="steps">
        <Step n={1} op="mesh" title="Load a 3D model" status={s(!!mesh)}>
          <div className="row wrap">
            {Object.keys(SAMPLE_MESHES).map((k) => <button key={k} className={meshName === k ? "selected" : ""} onClick={() => onLoadMesh(SAMPLE_MESHES[k](), k)}>{k}</button>)}
          </div>
          <label className="filebtn">Upload .stl / .obj<input type="file" accept=".stl,.obj" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try { onLoadMesh(await loadMeshFile(f), f.name); } catch (err) { setError((err as Error).message); }
            e.target.value = "";
          }} /></label>
        </Step>
        <Step n={2} op="[tool_1 modify]" title="Normalize (weld, centre, 100 mm)" status={s(!!normalizedMesh, prepStatus === "normalizing")} />
        <Step n={3} op="[tool_2 expand]" title="Subdivide for relief detail" status={s(!!preparedMesh, prepStatus === "subdividing")}>
          {preparedMesh && <label className="check"><input type="checkbox" checked={wire} onChange={(e) => setWire(e.target.checked)} /> wireframe ({faceCount(preparedMesh).toLocaleString()} faces)</label>}
        </Step>
        <Step n={4} op="[human specify]" title="Texture image & magnification" status={s(!!texturePrompt)}>
          <TexturePicker value={texturePrompt} onChange={setTexturePrompt} />
          <MagnificationSlider value={magnification} onChange={setMagnification} />
          <button className="primary" disabled={!preparedMesh || !texturePrompt || !weights || genStatus === "running"} onClick={stylize}>
            {heightfield ? "Stylize again" : "Stylize"}
          </button>
          {!weights && <div className="warn">Train the model first (tab 1).</div>}
        </Step>
        <Step n={5} op="[tool_3 modify]" title="Color mesh with texture" status={s(!!coloredMesh)} />
        <Step n={6} op="[model generate]~" title="Generate heightfield" status={genStatus === "running" ? "running" : genStatus === "error" ? "error" : s(!!heightfield)}>
          {genStatus === "running" && <div className="muted">The model is generating a heightfield (≈20–60 s)…</div>}
          {heightfield && (
            <div className="hf">
              <HeightfieldImage grid={heightfield.grid} />
              <div><p>{heightfield.description}</p><button onClick={stylize} disabled={genStatus !== "done"}>↻ Regenerate</button></div>
            </div>
          )}
          {error && <div className="error">{error}</div>}
        </Step>
        <Step n={7} op="[tool_1 modify]" title="Displace mesh by heightfield × magnification" status={s(!!stylizedMesh)} />
        <Step n={8} op="[tool_1 translate]" title="Compare original and stylized" status={s(!!stylizedMesh && view === "comparison")}>
          {coloredMesh && (
            <div className="row">
              <button className={view === "prepared" ? "selected" : ""} onClick={() => setView("prepared")}>prepared</button>
              <button className={view === "colored" ? "selected" : ""} onClick={() => setView("colored")}>colored</button>
              <button className={view === "comparison" ? "selected" : ""} disabled={!stylizedMesh} onClick={() => setView("comparison")}>comparison</button>
            </div>
          )}
        </Step>
        <Step n={9} op="[tool_1 execute]" title="Export for printing" status="todo">
          <button disabled={!stylizedMesh} onClick={() => exportStl(stylizedMesh!, `${meshName.replace(/\.[^.]+$/, "")}-${texturePrompt?.name}-stylized.stl`)}>⬇ Export STL</button>
        </Step>
      </aside>
      <main className="view">
        {items.length ? <MeshViewer items={items} height="calc(100vh - 82px)" /> : <div className="empty">Load a model to begin.</div>}
      </main>
    </div>
  );
}
