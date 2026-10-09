// Processes 4–5: manual layout with keep-clear zones, conflict overlay and automatic resolution.
import { useEffect, useMemo, useState } from "react";
import { assetFootprints, recordById } from "../../shared/catalog";
import type { Category, Opening, PlacedItem, Zone } from "../../shared/types";
import { CATEGORIES } from "../../shared/types";
import { detectConflicts, resolveConflicts } from "../engine/conflicts";
import { applyGesture, placeAssets, type Gesture } from "../engine/manual";
import { FloorPlan } from "./FloorPlan";
import { Footprint } from "./Footprint";

// r17 starting shells.
const SHELLS: { name: string; room: { width: number; depth: number }; openings: Opening[] }[] = [
  {
    name: "Living room 5.2 × 4.2 m",
    room: { width: 520, depth: 420 },
    openings: [
      { id: "door1", kind: "door", wall: "south", offset: 40, width: 90 },
      { id: "window1", kind: "window", wall: "north", offset: 180, width: 160 },
    ],
  },
  {
    name: "Bedroom 3.8 × 3.4 m",
    room: { width: 380, depth: 340 },
    openings: [
      { id: "door1", kind: "door", wall: "west", offset: 20, width: 85 },
      { id: "window1", kind: "window", wall: "east", offset: 110, width: 120 },
    ],
  },
  {
    name: "Studio 6.5 × 4.0 m",
    room: { width: 650, depth: 400 },
    openings: [
      { id: "door1", kind: "door", wall: "east", offset: 280, width: 90 },
      { id: "door2", kind: "door", wall: "north", offset: 60, width: 80 },
      { id: "window1", kind: "window", wall: "south", offset: 200, width: 220 },
    ],
  },
];

interface Snapshot {
  items: PlacedItem[]; // r19
  openings: Opening[]; // r17
  label: string;
}

export function ManualMode() {
  const [shellIdx, setShellIdx] = useState(0);
  const room = SHELLS[shellIdx].room;
  const [openings, setOpenings] = useState<Opening[]>(SHELLS[0].openings); // r17
  const [items, setItems] = useState<PlacedItem[]>([]); // r19
  const [library, setLibrary] = useState<string[]>([]); // r18
  const [filter, setFilter] = useState<Category | "all">("all");
  const [active, setActive] = useState<string[]>([]); // piece targeted by gestures
  const [zones, setZones] = useState<Zone[]>([]); // r21
  const [mode, setMode] = useState<"select" | "zone">("select");
  const [showConflicts, setShowConflicts] = useState(false);
  const [history, setHistory] = useState<Snapshot[]>([]);
  const [compare, setCompare] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // [tool_1 evaluate] r19 + r17 + r21 -> r22 (live while the overlay is on)
  const conflicts = useMemo(() => (showConflicts ? detectConflicts(room, items, openings, zones) : []), [showConflicts, room, items, openings, zones]);

  const remember = (label: string) => setHistory((h) => [...h.slice(-19), { items, openings, label }]);

  // [tool_1 modify] r19 + r20 -> r19 (loop of process 4)
  const gesture = (g: Gesture) => {
    remember(g.kind);
    setItems((cur) => applyGesture(cur, g, room));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "INPUT" || (e.target as HTMLElement).tagName === "SELECT") return;
      if (!active.length) return;
      if (e.key === "r" || e.key === "R") active.forEach((id) => gesture({ kind: "rotate", itemId: id, degrees: e.shiftKey ? -90 : 90 }));
      if (e.key === "Delete" || e.key === "Backspace") {
        active.forEach((id) => gesture({ kind: "delete", itemId: id }));
        setActive([]);
      }
      const step = e.shiftKey ? 50 : 5;
      const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (arrows[e.key]) {
        e.preventDefault();
        active.forEach((id) => gesture({ kind: "move", itemId: id, dx: arrows[e.key][0], dy: arrows[e.key][1] }));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const toggleLibrary = (id: string) => setLibrary((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id])); // [human select] r3 -> r18

  // [human specify] r18 -> r19: click in the room to place the chosen assets
  const place = (pt: { x: number; y: number }) => {
    if (!library.length) return;
    remember("place");
    const assets = library.map((id) => ({ footprint: assetFootprints.find((f) => f.assetId === id)!, record: recordById.get(id)! }));
    setItems((cur) => placeAssets(cur, assets, pt, room));
    setLibrary([]);
  };

  // [tool_1 modify] r19_1 + r17_1 + r21_1 -> r19_2 + r17_2
  const resolve = () => {
    remember("before resolve");
    const out = resolveConflicts(room, items, openings, zones);
    const movedDoors = out.openings.filter((o, i) => o.offset !== openings[i].offset).map((o) => o.id);
    const movedItems = out.items.filter((it) => {
      const prev = items.find((p) => p.id === it.id)!;
      return prev.x !== it.x || prev.y !== it.y;
    }).length;
    setItems(out.items);
    setOpenings(out.openings);
    setShowConflicts(true);
    setCompare(true);
    setMessage(
      `Moved ${movedItems} piece(s)${movedDoors.length ? ` and slid ${movedDoors.join(", ")}` : ""}. ` +
        (out.remaining.length ? `${out.remaining.length} conflict(s) could not be resolved automatically.` : "No conflicts remain."),
    );
  };

  const undo = () => {
    const last = history[history.length - 1];
    if (!last) return;
    setItems(last.items);
    setOpenings(last.openings);
    setHistory((h) => h.slice(0, -1));
    setMessage(`Undid: ${last.label}`);
  };

  const lastSnapshot = history[history.length - 1];
  const visibleAssets = assetFootprints.filter((f) => filter === "all" || recordById.get(f.assetId)!.category === filter);

  return (
    <div className="mode-layout">
      <aside className="steps">
        <section className="section">
          <header>
            <span className="title">Room shell</span>
            <span className="ids">r17</span>
          </header>
          <div className="body">
            <select
              value={shellIdx}
              onChange={(e) => {
                const i = Number(e.target.value);
                setShellIdx(i);
                setOpenings(SHELLS[i].openings);
                setItems([]);
                setZones([]);
                setHistory([]);
                setMessage(null);
              }}
            >
              {SHELLS.map((s, i) => (
                <option key={s.name} value={i}>{s.name}</option>
              ))}
            </select>
          </div>
        </section>
        <section className="section">
          <header>
            <span className="title">Library</span>
            <span className="ids">r3 → r18 · select, then click in the room</span>
          </header>
          <div className="body">
            <select value={filter} onChange={(e) => setFilter(e.target.value as Category | "all")}>
              <option value="all">all categories</option>
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <div className="library">
              {visibleAssets.map((f) => {
                const r = recordById.get(f.assetId)!;
                return (
                  <button key={f.assetId} className={`lib-item ${library.includes(f.assetId) ? "on" : ""}`} onClick={() => toggleLibrary(f.assetId)} title={`${r.name} ${f.width}×${f.depth} cm`}>
                    <Footprint f={f} size={34} />
                    <span>{r.name}</span>
                    <span className="muted small">{f.width}×{f.depth}</span>
                  </button>
                );
              })}
            </div>
            {library.length > 0 && <div className="hint">Click in the room to place {library.length} piece(s).</div>}
          </div>
        </section>
      </aside>

      <main className="canvas">
        <div className="toolbar">
          <button className={mode === "select" ? "on" : ""} onClick={() => setMode("select")}>Arrange</button>
          <button className={mode === "zone" ? "on" : ""} onClick={() => setMode("zone")}>Draw keep-clear zone</button>
          <span className="sep" />
          <button disabled={!active.length} onClick={() => active.forEach((id) => gesture({ kind: "rotate", itemId: id, degrees: 90 }))}>Rotate (R)</button>
          <button disabled={!active.length} onClick={() => { active.forEach((id) => gesture({ kind: "delete", itemId: id })); setActive([]); }}>Delete</button>
          <button disabled={!history.length} onClick={undo}>Undo</button>
          <span className="grow" />
          <span className="muted small">{items.length} pieces · {zones.length} zones</span>
        </div>
        <FloorPlan
          room={room}
          openings={openings}
          items={items}
          zones={zones}
          selectedIds={active}
          conflicts={conflicts}
          ghostItems={compare && lastSnapshot ? lastSnapshot.items : undefined}
          mode={mode === "zone" ? "zone" : library.length ? "place" : "select"}
          onSelect={setActive}
          onBackgroundClick={place}
          onDragEnd={(ids, dx, dy) => {
            remember("move");
            setItems((cur) => ids.reduce((acc, id) => applyGesture(acc, { kind: "move", itemId: id, dx, dy }, room), cur));
          }}
          onZoneDrawn={(z) => setZones((zs) => [...zs, { ...z, id: `zone${zs.length ? Math.max(...zs.map((q) => Number(q.id.slice(4)))) + 1 : 1}` }])}
        />
      </main>

      <aside className="side">
        <section className="section">
          <header>
            <span className="title">Keep-clear zones</span>
            <span className="ids">r21</span>
          </header>
          <div className="body">
            {zones.length === 0 && <div className="muted small">Use “Draw keep-clear zone” and drag a rectangle, e.g. a walkway or the space in front of a wardrobe.</div>}
            {zones.map((z) => (
              <div key={z.id} className="zone-row">
                <span className="tag blue">{z.id}</span>
                <span className="small grow">{z.width}×{z.height} cm at ({z.x}, {z.y})</span>
                <button className="link" onClick={() => setZones((zs) => zs.filter((q) => q.id !== z.id))}>✕</button>
              </div>
            ))}
          </div>
        </section>
        <section className="section">
          <header>
            <span className="title">Check</span>
            <span className="ids">r22 · tool evaluate</span>
          </header>
          <div className="body">
            <label className="inline">
              <input type="checkbox" checked={showConflicts} onChange={(e) => setShowConflicts(e.target.checked)} /> Show conflict overlay
            </label>
            {showConflicts && (
              <>
                <div className={`verdict ${conflicts.length ? "overcrowded" : "comfortable"}`}>{conflicts.length ? `${conflicts.length} conflict(s)` : "No conflicts"}</div>
                <ul className="conflicts">
                  {conflicts.map((c, i) => (
                    <li key={i} onClick={() => setActive([c.itemId])}>
                      <span className={`tag ${c.kind}`}>{c.kind}</span> {c.message}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </section>
        <section className="section">
          <header>
            <span className="title">Resolve</span>
            <span className="ids">r19_2 + r17_2 · tool modify</span>
          </header>
          <div className="body">
            <button className="primary" disabled={!items.length} onClick={resolve}>Resolve conflicts</button>
            <div className="muted small">Doors slide along their wall to a free spot; furniture is pushed out of overlaps, zones and door swings.</div>
            {message && <div className="small note">{message}</div>}
            {lastSnapshot && (
              <label className="inline small">
                <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} /> Show previous version (dashed)
              </label>
            )}
          </div>
        </section>
      </aside>
    </div>
  );
}
