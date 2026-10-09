// Waveform timeline (tool_2): instrument waveform bound to the video, editable regions
// (process 2 [human modify]), match highlighting (process 3 [tool_2 translate]), and a
// reference-notes strip, plus the separated voice waveform.
import WaveSurfer from "wavesurfer.js";
import RegionsPlugin, { type Region as WsRegion } from "wavesurfer.js/dist/plugins/regions.esm.js";
import { STAGE_COLORS, type Match, type Note, type Region, type Stage } from "./api";
import { drawRoll } from "./roll";

export interface TimelineCallbacks {
  onRegionsEdited: (regions: Region[]) => void;   // tutorial_1 + regions_1 -> tutorial_2 + regions_2
  onRegionClicked: (id: string) => void;
}

const hexA = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

export class Timeline {
  private ws: WaveSurfer;
  private voice: WaveSurfer;
  private plugin: RegionsPlugin;
  private syncing = false;
  private regions: Region[] = [];
  private stages: Record<string, Stage> = {};
  private highlight: { query: string; matches: Map<string, number> } | null = null;
  private activeId: string | null = null;
  private duration = 0;

  constructor(
    private els: { wave: HTMLElement; notes: HTMLCanvasElement; voice: HTMLElement },
    private video: HTMLVideoElement,
    instrumentUrl: string,
    voiceUrl: string,
    private notes: Note[],
    private cb: TimelineCallbacks,
  ) {
    this.plugin = RegionsPlugin.create();
    this.ws = WaveSurfer.create({
      container: els.wave, media: video, url: instrumentUrl, height: 96,
      waveColor: "#8fb3d9", progressColor: "#2f6fae", cursorColor: "#111827",
      normalize: true, plugins: [this.plugin], dragToSeek: false,
    });
    this.voice = WaveSurfer.create({
      container: els.voice, url: voiceUrl, height: 34, interact: false,
      waveColor: "#d7b6e3", progressColor: "#9b59b6", cursorColor: "#111827", normalize: true,
    });
    this.ws.on("ready", (d) => { this.duration = d; this.renderRegions(); this.drawNotes(); });
    this.ws.on("timeupdate", (t) => { this.voice.setTime(t); this.drawNotes(); });

    // Drawing a new region directly on the waveform.
    this.plugin.enableDragSelection({ color: hexA(STAGE_COLORS.New, 0.25) });
    this.plugin.on("region-created", (r) => {
      if (this.syncing) return;
      r.setOptions({ id: Math.random().toString(36).slice(2, 10) });
      this.emitEdit();
    });
    this.plugin.on("region-updated", () => { if (!this.syncing) this.emitEdit(); });
    this.plugin.on("region-clicked", (r, e) => {
      e.stopPropagation();
      this.cb.onRegionClicked(r.id);
    });
    new ResizeObserver(() => this.drawNotes()).observe(els.notes);
  }

  /** Current wavesurfer regions -> Region[] (keeps labels of known regions). */
  private emitEdit(): void {
    const byId = new Map(this.regions.map((r) => [r.id, r]));
    const edited: Region[] = this.plugin.getRegions()
      .map((w: WsRegion) => ({
        id: w.id, start: +w.start.toFixed(2), end: +w.end.toFixed(2),
        label: byId.get(w.id)?.label ?? "", origin: byId.get(w.id)?.origin ?? "user",
      }))
      .sort((a, b) => a.start - b.start);
    this.cb.onRegionsEdited(edited);
  }

  setRegions(regions: Region[], stages: Record<string, Stage>): void {
    this.regions = regions;
    this.stages = stages;
    this.renderRegions();
    this.drawNotes();
  }

  setActive(id: string | null): void { this.activeId = id; this.renderRegions(); }

  setHighlight(query: string | null, matches: Match[] = []): void {
    this.highlight = query ? { query, matches: new Map(matches.map((m) => [m.region_id, m.similarity])) } : null;
    this.renderRegions();
  }

  private colorFor(r: Region): string {
    if (this.highlight) {
      if (r.id === this.highlight.query) return "rgba(124,58,237,0.38)";
      if (this.highlight.matches.has(r.id)) return "rgba(250,204,21,0.55)";
      return "rgba(156,163,175,0.10)";
    }
    const c = STAGE_COLORS[this.stages[r.id] ?? "New"];
    return hexA(c, r.id === this.activeId ? 0.42 : 0.22);
  }

  private renderRegions(): void {
    if (!this.duration) return;
    this.syncing = true;
    this.plugin.clearRegions();
    for (const r of this.regions) {
      const content = document.createElement("div");
      // region content is rendered inside wavesurfer's shadow DOM, so style it inline
      content.style.cssText = "font:11px system-ui;padding:2px 4px;color:#1f2933;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
      const sim = this.highlight?.matches.get(r.id);
      content.textContent = sim != null ? `${r.label} · ${Math.round(sim * 100)}%`
        : this.highlight?.query === r.id ? `${r.label} · query` : r.label;
      this.plugin.addRegion({
        id: r.id, start: r.start, end: r.end, color: this.colorFor(r), content,
        drag: true, resize: true, minLength: 0.2,
      });
    }
    this.syncing = false;
  }

  private drawNotes(): void {
    const dur = this.duration || this.video.duration || 0;
    if (!dur) return;
    drawRoll(this.els.notes, {
      t0: 0, t1: dur, cursor: this.video.currentTime, pad: 1,
      layers: [{ notes: this.notes, color: "#2f6fae", height: 1 }],
      bands: this.regions.map((r) => ({ start: r.start, end: r.end, color: "rgba(47,111,174,0.06)" })),
    });
  }

  playRegion(id: string): void {
    const r = this.plugin.getRegions().find((w) => w.id === id);
    r?.play();
  }

  destroy(): void { this.ws.destroy(); this.voice.destroy(); }
}
