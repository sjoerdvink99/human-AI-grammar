// Processes 1–3: voice/text request -> model-chosen, model-arranged layout -> editable scene.
import { useMemo, useState } from "react";
import { footprintById, recordById } from "../../shared/catalog";
import { buildCandidates, composeLayoutPrompt, evaluateFeasibility, executeLayoutPlan } from "../../shared/tools";
import type { CandidateChoice, Category, LayoutPlan, RoomSpec, Scene } from "../../shared/types";
import { requestLayout, requestSelection } from "../api";
import { modifySelection, moveItems, SCENE_OPERATIONS, translateToScene, type SceneOperation } from "../engine/scene";
import { CandidateSpecifier } from "./CandidateSpecifier";
import { CategoryPicker } from "./CategoryPicker";
import { FloorPlan } from "./FloorPlan";
import { Footprint } from "./Footprint";
import { RoomSpecForm } from "./RoomSpecForm";
import { Section } from "./Section";
import { VoiceInput } from "./VoiceInput";

export const DEFAULT_ROOM: RoomSpec = {
  width: 520,
  depth: 420,
  roomType: "living room",
  style: "scandinavian",
  budget: 4000,
  walkway: 70,
  openings: [
    { id: "door1", kind: "door", wall: "south", offset: 40, width: 90 },
    { id: "window1", kind: "window", wall: "north", offset: 180, width: 160 },
  ],
};

interface SceneVersion {
  id: string; // r14_n or r16_n
  label: string;
  scene: Scene;
}

export function AiMode() {
  const [request, setRequest] = useState(""); // r2
  const [room, setRoom] = useState<RoomSpec>(DEFAULT_ROOM); // r5
  const [categories, setCategories] = useState<Category[]>(["sofa", "seating", "table", "lighting", "rug", "plant"]); // r6
  const [quantities, setQuantities] = useState<Record<string, number>>({
    "sofa-3": 1,
    "chair-arm": 2,
    "table-coffee": 1,
    "table-side": 1,
    "lamp-floor": 1,
    "rug-large": 1,
    "plant-tall": 1,
  });

  // r7 — candidate pool produced by the human specify step.
  const candidates = useMemo(
    () => buildCandidates(Object.fromEntries(Object.entries(quantities).filter(([id]) => categories.includes(recordById.get(id)!.category))), footprintById, recordById),
    [quantities, categories],
  );

  // r8 + r9
  const [choices, setChoices] = useState<CandidateChoice[] | null>(null);
  const [choicesKey, setChoicesKey] = useState("");
  const [selecting, setSelecting] = useState(false);
  const [selectError, setSelectError] = useState<string | null>(null);
  const inputsKey = JSON.stringify([request, room, candidates.map((c) => c.candidateId)]);
  const choicesStale = choices !== null && choicesKey !== inputsKey;

  // r10, r11 — deterministic tool_3 outputs, recomputed only from their inputs.
  const prices = useMemo(() => new Map([...recordById.values()].map((r) => [r.assetId, r.price])), []);
  const table = useMemo(() => (choices ? evaluateFeasibility(room, candidates, choices, prices) : null), [choices, room, candidates, prices]);
  const prompt = useMemo(
    () => (choices && table ? composeLayoutPrompt(request, room, candidates, choices, table) : ""),
    [choices, table, request, room, candidates],
  );

  // r12
  const [plan, setPlan] = useState<LayoutPlan | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  // r14 / r16 versions and r15 selection
  const [versions, setVersions] = useState<SceneVersion[]>([]);
  const [current, setCurrent] = useState(-1);
  const [selected, setSelected] = useState<string[]>([]);
  const [compareWith, setCompareWith] = useState<number | null>(null);
  const scene = versions[current]?.scene;

  const pushVersion = (kind: "r14" | "r16", label: string, s: Scene) => {
    setVersions((vs) => {
      const kept = vs.slice(0, current + 1);
      const n = kept.filter((v) => v.id.startsWith(kind)).length + 1;
      return [...kept, { id: `${kind}_${n}`, label, scene: s }];
    });
    setCurrent((c) => c + 1);
  };

  // [model select]~
  const runSelect = async () => {
    setSelecting(true);
    setSelectError(null);
    try {
      const out = await requestSelection(request, room, candidates);
      setChoices(out);
      setChoicesKey(inputsKey);
      setPlan(null);
    } catch (e) {
      setSelectError((e as Error).message);
    } finally {
      setSelecting(false);
    }
  };

  // [model assign]~ -> [tool_3 execute] -> [tool_1 translate]
  const runAssign = async () => {
    if (!choices) return;
    setAssigning(true);
    setAssignError(null);
    try {
      const included = choices.filter((c) => c.include).map((c) => c.candidateId);
      const p = await requestLayout(prompt, included);
      setPlan(p);
      const { items, warnings } = executeLayoutPlan(room, candidates, p); // r13
      const missing = included.filter((id) => !items.some((i) => i.id === id));
      setWarnings([...warnings, ...missing.map((m) => `The model did not place ${m}.`)]);
      const s = translateToScene(room, items); // r14
      setVersions([{ id: "r14_1", label: "generated layout", scene: s }]);
      setCurrent(0);
      setSelected([]);
      setCompareWith(null);
    } catch (e) {
      setAssignError((e as Error).message);
    } finally {
      setAssigning(false);
    }
  };

  // [tool_1 modify] r14 + r15 -> r16
  const applyOp = (op: SceneOperation) => {
    if (!scene || !selected.length) return;
    const label = SCENE_OPERATIONS.find((o) => o.op === op)!.label;
    pushVersion("r16", `${label} (${selected.length})`, modifySelection(scene, selected, op));
    if (op === "remove") setSelected([]);
  };

  // [human modify] r14_n -> r14_n+1 (process 3)
  const onDragEnd = (ids: string[], dx: number, dy: number) => {
    if (!scene) return;
    pushVersion("r14", `moved ${ids.length === 1 ? scene.items.find((i) => i.id === ids[0])?.name : ids.length + " pieces"}`, moveItems(scene, ids, dx, dy));
  };

  const included = choices?.filter((c) => c.include) ?? [];
  const byId = new Map(candidates.map((c) => [c.candidateId, c]));

  return (
    <div className="mode-layout">
      <aside className="steps">
        <Section n={1} title="Describe the room" ids="r1 → r2 · voice → text">
          <VoiceInput value={request} onChange={setRequest} />
        </Section>
        <Section n={2} title="Room specification" ids="r5 · instruction record">
          <RoomSpecForm room={room} onChange={setRoom} />
        </Section>
        <Section n={3} title="Furniture categories" ids="r6 · human select">
          <CategoryPicker value={categories} onChange={setCategories} />
        </Section>
        <Section n={4} title="Candidate pieces" ids="r7 · human specify" defaultOpen>
          <CandidateSpecifier categories={categories} quantities={quantities} onChange={setQuantities} />
          <div className="pool">
            <span className="muted small">Pool: {candidates.length} pieces</span>
            {candidates.map((c) => (
              <span key={c.candidateId} className="pool-item" title={c.name}>
                <Footprint f={c} size={22} />
              </span>
            ))}
          </div>
        </Section>
        <Section n={5} title="Model chooses pieces" ids="r8 + r9 · model select" defaultOpen>
          <button className="primary" disabled={selecting || !request.trim() || !candidates.length} onClick={runSelect}>
            {selecting ? "Choosing…" : choices ? "↻ Choose again" : "Choose furniture"}
          </button>
          {!request.trim() && <div className="muted small">Write or speak a request first.</div>}
          {selecting && <div className="loading">The model is reading the request and scoring {candidates.length} pieces…</div>}
          {selectError && <div className="error">{selectError}</div>}
          {choicesStale && <div className="warn small">The request, room or pool changed since this choice. Choose again to update.</div>}
          {choices && (
            <ul className="choices">
              {[...choices]
                .sort((a, b) => b.score - a.score)
                .map((c) => (
                  <li key={c.candidateId} className={c.include ? "in" : "out"}>
                    <span className="badge">{c.include ? "✓" : "✕"}</span>
                    <span className="grow">
                      <b>{byId.get(c.candidateId)?.name ?? c.candidateId}</b>
                      <span className="muted small"> — {c.reason}</span>
                    </span>
                    <span className="bar" title={`score ${c.score.toFixed(2)}`}>
                      <span style={{ width: `${c.score * 100}%` }} />
                    </span>
                  </li>
                ))}
            </ul>
          )}
        </Section>
        {table && (
          <Section n={6} title="Feasibility check" ids="r10 · tool evaluate" defaultOpen>
            <div className={`verdict ${table.verdict}`}>
              {table.verdict} — {(table.totalCoverage * 100).toFixed(0)}% of the floor covered
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>{table.columns.slice(1).map((c) => <th key={c}>{c}</th>)}</tr>
                </thead>
                <tbody>
                  {table.rows.map((r) => (
                    <tr key={String(r[0])}>{r.slice(1).map((v, i) => <td key={i}>{v}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
            {table.issues.map((i) => (
              <div key={i} className="warn small">{i}</div>
            ))}
          </Section>
        )}
        {prompt && (
          <Section n={7} title="Layout instruction" ids="r11 · tool compose">
            <pre className="prompt">{prompt}</pre>
          </Section>
        )}
        {prompt && (
          <Section n={8} title="Model arranges the room" ids="r12 · model assign" defaultOpen>
            <button className="primary" disabled={assigning || !included.length || choicesStale} onClick={runAssign}>
              {assigning ? "Arranging…" : plan ? "↻ Arrange again" : "Arrange layout"}
            </button>
            {assigning && <div className="loading">The model is placing {included.length} pieces…</div>}
            {assignError && <div className="error">{assignError}</div>}
            {plan && (
              <>
                <p className="small">{plan.summary}</p>
                <ul className="plan">
                  {plan.placements.map((p) => (
                    <li key={p.candidateId}>
                      <b>{byId.get(p.candidateId)?.name}</b>{" "}
                      <span className="muted small">
                        ({Math.round(p.x)}, {Math.round(p.y)}) {p.rotation}° — {p.rationale}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {warnings.map((w) => (
              <div key={w} className="warn small">{w}</div>
            ))}
          </Section>
        )}
      </aside>

      <main className="canvas">
        {scene ? (
          <>
            <div className="toolbar">
              <span className="muted small">{selected.length ? `${selected.length} selected (r15)` : "Click to select, shift-click for more, drag to move"}</span>
              <span className="grow" />
              {SCENE_OPERATIONS.map((o) => (
                <button key={o.op} title={o.hint} disabled={!selected.length} onClick={() => applyOp(o.op)}>
                  {o.label}
                </button>
              ))}
            </div>
            <FloorPlan
              room={scene.room}
              openings={scene.openings}
              items={scene.items}
              selectedIds={selected}
              onSelect={setSelected}
              onDragEnd={onDragEnd}
              ghostItems={compareWith !== null ? versions[compareWith]?.scene.items : undefined}
            />
            <div className="history">
              <span className="muted small">Versions:</span>
              {versions.map((v, i) => (
                <button key={i} className={`ver ${i === current ? "on" : ""}`} onClick={() => { setCurrent(i); setSelected([]); }} title={v.label}>
                  {v.id} <span className="muted">{v.label}</span>
                </button>
              ))}
              <span className="grow" />
              <label className="small">
                compare with{" "}
                <select value={compareWith ?? ""} onChange={(e) => setCompareWith(e.target.value === "" ? null : Number(e.target.value))}>
                  <option value="">—</option>
                  {versions.map((v, i) => (
                    <option key={i} value={i} disabled={i === current}>{v.id}</option>
                  ))}
                </select>
              </label>
            </div>
          </>
        ) : (
          <div className="empty">
            <FloorPlan room={room} openings={room.openings} items={[]} height={460} />
            <p className="muted">The layout appears here after the model arranges the room.</p>
          </div>
        )}
      </main>
    </div>
  );
}
