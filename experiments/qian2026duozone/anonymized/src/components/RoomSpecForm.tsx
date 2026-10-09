// (r5: instruction record) — the room specification form.
import { ROOM_TYPES, STYLES } from "../../shared/catalog";
import { wallLength } from "../../shared/geometry";
import type { Opening, RoomSpec, Wall } from "../../shared/types";

const WALLS: Wall[] = ["north", "east", "south", "west"];

export function RoomSpecForm({ room, onChange }: { room: RoomSpec; onChange: (r: RoomSpec) => void }) {
  const set = <K extends keyof RoomSpec>(k: K, v: RoomSpec[K]) => onChange({ ...room, [k]: v });
  const setOpening = (i: number, patch: Partial<Opening>) => {
    const openings = room.openings.map((o, j) => {
      if (j !== i) return o;
      const next = { ...o, ...patch };
      const max = wallLength(next.wall, room) - next.width;
      return { ...next, offset: Math.max(0, Math.min(next.offset, max)) };
    });
    onChange({ ...room, openings });
  };
  const num = (v: string, min: number) => Math.max(min, Number(v) || 0);

  return (
    <div className="roomspec">
      <div className="grid2">
        <label>
          Width (cm)
          <input type="number" min={150} step={10} value={room.width} onChange={(e) => set("width", num(e.target.value, 150))} />
        </label>
        <label>
          Depth (cm)
          <input type="number" min={150} step={10} value={room.depth} onChange={(e) => set("depth", num(e.target.value, 150))} />
        </label>
        <label>
          Room type
          <select value={room.roomType} onChange={(e) => set("roomType", e.target.value)}>
            {ROOM_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label>
          Style
          <select value={room.style} onChange={(e) => set("style", e.target.value)}>
            {STYLES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label>
          Budget (0 = none)
          <input type="number" min={0} step={100} value={room.budget} onChange={(e) => set("budget", num(e.target.value, 0))} />
        </label>
        <label>
          Walkway (cm)
          <input type="number" min={40} step={5} value={room.walkway} onChange={(e) => set("walkway", num(e.target.value, 40))} />
        </label>
      </div>
      <div className="openings">
        {room.openings.map((o, i) => (
          <div key={o.id} className="opening-row">
            <span className="tag">{o.id}</span>
            <select value={o.wall} onChange={(e) => setOpening(i, { wall: e.target.value as Wall })}>
              {WALLS.map((w) => (
                <option key={w}>{w}</option>
              ))}
            </select>
            <label className="inline">
              at
              <input type="number" step={10} value={o.offset} onChange={(e) => setOpening(i, { offset: num(e.target.value, 0) })} />
            </label>
            <label className="inline">
              w
              <input type="number" step={10} value={o.width} onChange={(e) => setOpening(i, { width: num(e.target.value, 60) })} />
            </label>
            <button type="button" className="link" onClick={() => onChange({ ...room, openings: room.openings.filter((_, j) => j !== i) })}>
              ✕
            </button>
          </div>
        ))}
        <div className="row gap">
          {(["door", "window"] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              className="small-btn"
              onClick={() => {
                const n = room.openings.filter((o) => o.kind === kind).length + 1;
                onChange({ ...room, openings: [...room.openings, { id: `${kind}${n}`, kind, wall: "south", offset: 20, width: kind === "door" ? 90 : 120 }] });
              }}
            >
              + {kind}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
