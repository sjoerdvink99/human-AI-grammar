import { useMemo, useState } from "react";
import { api, loadAndResize } from "./api.ts";
import { composeImagePrompts, expandPreferredPrompts } from "../shared/compose.ts";
import {
  DEFAULT_CONTROLS,
  type Controls,
  type DepthMap,
  type Design,
  type RoomImage,
  type Round,
  type SegmentationMap,
  type Selection,
} from "../shared/types.ts";
import RoomPanel from "./components/RoomPanel.tsx";
import BriefPanel from "./components/BriefPanel.tsx";
import Gallery from "./components/Gallery.tsx";

type Status = "idle" | "running" | "done" | "error";

export default function App() {
  // Process 1 state
  const [roomImage, setRoomImage] = useState<RoomImage | null>(null);
  const [segmentationMap, setSegmentationMap] = useState<SegmentationMap | null>(null);
  const [depthMap, setDepthMap] = useState<DepthMap | null>(null);
  const [segStatus, setSegStatus] = useState<Status>("idle");
  const [depthStatus, setDepthStatus] = useState<Status>("idle");
  const [roomError, setRoomError] = useState<string | null>(null);

  // Process 2/3 state: the editable brief (requirements_n, controls_n)
  const [requirements, setRequirements] = useState("");
  const [controls, setControls] = useState<Controls>(DEFAULT_CONTROLS);
  // All rounds (versions _1, _2, …) are kept so earlier designs stay visible.
  const [rounds, setRounds] = useState<Round[]>([]);
  const [phase, setPhase] = useState<"idle" | "expanding" | "generating">("idle");
  const [genError, setGenError] = useState<string | null>(null);
  // liked_bookmarked
  const [selection, setSelection] = useState<Selection>({});

  const allDesigns = useMemo(() => rounds.flatMap((r) => r.designs), [rounds]);
  // [tool expand]: liked_bookmarked → preferred_prompts (recomputed whenever the selection changes)
  const preferredPrompts = useMemo(() => expandPreferredPrompts(allDesigns, selection), [allDesigns, selection]);

  // ---------- Process 1: room_image → [model_1 extract] → segmentation_map → [model_2 extract] → depth_map
  async function onUpload(file: File) {
    setRoomError(null);
    setSegmentationMap(null);
    setDepthMap(null);
    setRounds([]);
    setSelection({});
    try {
      const img = await loadAndResize(file);
      const { id } = await api.uploadRoom(img.dataUrl);
      setRoomImage({ id, ...img });
      await runExtraction(id);
    } catch (e) {
      setRoomError((e as Error).message);
    }
  }

  async function runExtraction(id: string) {
    setRoomError(null);
    setSegStatus("running");
    setDepthStatus("idle");
    try {
      const seg = await api.segmentation(id);
      setSegmentationMap(seg);
      setSegStatus("done");
    } catch (e) {
      setSegStatus("error");
      setRoomError(`Segmentation failed: ${(e as Error).message}`);
      return;
    }
    setDepthStatus("running");
    try {
      setDepthMap(await api.depth(id));
      setDepthStatus("done");
    } catch (e) {
      setDepthStatus("error");
      setRoomError(`Depth estimation failed: ${(e as Error).message}`);
    }
  }

  // ---------- Process 2 (first round) and process 3 (loop):
  // [model_3 expand]~ → new_directions → [tool compose] → image_prompts → [model_4 generate]~ → designs
  async function generateRound() {
    if (!roomImage || !segmentationMap || !depthMap) return;
    setGenError(null);
    const index = rounds.length + 1;
    const isFirst = index === 1;
    const reqSnapshot = requirements;
    const ctlSnapshot = { ...controls };
    const prefSnapshot = [...preferredPrompts];

    setPhase("expanding");
    let directions: string[];
    try {
      ({ directions } = await api.directions({
        // Process 2 has room_image in the state before model_3; process 3 does not.
        roomId: isFirst ? roomImage.id : undefined,
        requirements: reqSnapshot,
        controls: ctlSnapshot,
        preferredPrompts: prefSnapshot,
        segmentation: segmentationMap,
        depth: depthMap,
        previousDirections: rounds.flatMap((r) => r.directions),
      }));
    } catch (e) {
      setGenError(`Expanding directions failed: ${(e as Error).message}`);
      setPhase("idle");
      return;
    }

    const imagePrompts = composeImagePrompts(reqSnapshot, ctlSnapshot, prefSnapshot, directions, `r${index}`);
    const designs: Design[] = imagePrompts.map((p) => ({ id: `${p.id}-d`, round: index, prompt: p, status: "pending" }));
    setRounds((rs) => [
      ...rs,
      { index, requirements: reqSnapshot, controls: ctlSnapshot, preferredPrompts: prefSnapshot, directions, imagePrompts, designs },
    ]);
    setPhase("generating");
    await Promise.all(designs.map((d) => runGenerate(index, d)));
    setPhase("idle");
  }

  function updateDesign(round: number, id: string, patch: Partial<Design>) {
    setRounds((rs) =>
      rs.map((r) => (r.index !== round ? r : { ...r, designs: r.designs.map((d) => (d.id === id ? { ...d, ...patch } : d)) })),
    );
  }

  async function runGenerate(round: number, d: Design) {
    if (!segmentationMap || !depthMap || !roomImage) return;
    updateDesign(round, d.id, { status: "pending", error: undefined });
    const r = rounds.find((x) => x.index === round);
    try {
      const { svg } = await api.generate({
        imagePrompt: d.prompt.text,
        segmentation: segmentationMap,
        depth: depthMap,
        controls: r?.controls ?? controls,
        aspect: roomImage.width / roomImage.height,
      });
      updateDesign(round, d.id, { status: "done", svg });
    } catch (e) {
      updateDesign(round, d.id, { status: "error", error: (e as Error).message });
    }
  }

  // ---------- Process 3: [human select] → liked_bookmarked
  function toggle(id: string, key: "liked" | "bookmarked") {
    setSelection((s) => {
      const cur = s[id] ?? { liked: false, bookmarked: false };
      return { ...s, [id]: { ...cur, [key]: !cur[key] } };
    });
  }

  function exportSession() {
    const blob = new Blob(
      [JSON.stringify({ segmentationMap, depthMap, requirements, controls, preferredPrompts, selection, rounds }, null, 2)],
      { type: "application/json" },
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "system-x-session.json";
    a.click();
  }

  const ready = !!(roomImage && segmentationMap && depthMap);
  const busy = phase !== "idle";

  return (
    <div className="app">
      <header className="topbar">
        <h1>System X <span>room redesign</span></h1>
        <div className="steps">
          <Step n={1} label="Room" active={!ready} done={ready} />
          <Step n={2} label="Brief & generate" active={ready && rounds.length === 0} done={rounds.length > 0} />
          <Step n={3} label="Like, refine, repeat" active={rounds.length > 0} done={false} />
        </div>
        <button className="ghost" onClick={exportSession} disabled={rounds.length === 0}>
          Export session
        </button>
      </header>
      <main className="layout">
        <aside className="sidebar">
          <RoomPanel
            roomImage={roomImage}
            segmentationMap={segmentationMap}
            depthMap={depthMap}
            segStatus={segStatus}
            depthStatus={depthStatus}
            error={roomError}
            onUpload={onUpload}
            onRetry={() => roomImage && runExtraction(roomImage.id)}
          />
          <BriefPanel
            requirements={requirements}
            controls={controls}
            preferredPrompts={preferredPrompts}
            onRequirements={setRequirements}
            onControls={setControls}
            onGenerate={generateRound}
            canGenerate={ready && !busy}
            busy={busy}
            phase={phase}
            roundCount={rounds.length}
            error={genError}
          />
        </aside>
        <section className="main">
          <Gallery
            rounds={rounds}
            selection={selection}
            onToggle={toggle}
            onRetry={(round, d) => runGenerate(round, d)}
            phase={phase}
            ready={ready}
          />
        </section>
      </main>
    </div>
  );
}

function Step({ n, label, active, done }: { n: number; label: string; active: boolean; done: boolean }) {
  return (
    <div className={`step ${active ? "active" : ""} ${done ? "done" : ""}`}>
      <span className="num">{done ? "✓" : n}</span>
      {label}
    </div>
  );
}
