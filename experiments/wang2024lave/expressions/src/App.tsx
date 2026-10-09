import { useCallback, useEffect, useMemo, useState } from "react";
import type { ChatMessage, Plan, Video } from "../shared/types.ts";
import { api, type ExecuteResult } from "./api.ts";
import { sampleFrames } from "./lib/frames.ts";
import { applyRanking, composeGallery, markInTimeline, type Ranking } from "./state/gallery.ts";
import {
  addToTimeline, applyStoryboardOrder, commit, current, emptyHistory, moveClip, removeClips, setTrim, undo, type TimelineHistory,
} from "./state/timeline.ts";
import { GalleryPanel } from "./components/GalleryPanel.tsx";
import { TimelinePanel } from "./components/TimelinePanel.tsx";
import { ChatPanel } from "./components/ChatPanel.tsx";
import { TrimPanel } from "./components/TrimPanel.tsx";
import { PreviewPlayer } from "./components/PreviewPlayer.tsx";

function usePersisted<T>(key: string, init: () => T) {
  const [v, setV] = useState<T>(() => {
    try {
      const s = localStorage.getItem(key);
      return s ? (JSON.parse(s) as T) : init();
    } catch {
      return init();
    }
  });
  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(v));
  }, [key, v]);
  return [v, setV] as const;
}

/** Process 4, tool_1 extract: the first pending action of the plan. */
export function extractNextAction(plan: Plan | null): { index: number; text: string } | null {
  if (!plan) return null;
  const index = plan.actions.findIndex((a) => a.status === "pending");
  return index < 0 ? null : { index, text: plan.actions[index].text };
}

export function App() {
  const [videos, setVideos] = useState<Video[]>([]);
  const [uploading, setUploading] = useState<string[]>([]);
  const [history, setHistory] = usePersisted<ChatMessage[]>("conversation_history", () => []);
  const [plan, setPlan] = usePersisted<Plan | null>("action_plan", () => null);
  const [timelineHistory, setTimelineHistory] = usePersisted<TimelineHistory>("timeline", emptyHistory);
  const [ranking, setRanking] = useState<Ranking | null>(null);
  const [selectedVideoIds, setSelectedVideoIds] = useState<number[]>([]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [embeddingBackend, setEmbeddingBackend] = useState("");

  const timeline = current(timelineHistory);
  const videoById = useMemo(() => new Map(videos.map((v) => [v.videoId, v])), [videos]);

  // ---------- footage library polling (process 1/2 progress) ----------
  const refresh = useCallback(async () => {
    setVideos(await api.videos());
    setEmbeddingBackend((await api.status()).embeddingBackend);
  }, []);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 2500);
    return () => clearInterval(t);
  }, [refresh]);

  // Drop timeline clips whose footage was deleted.
  useEffect(() => {
    if (videos.length === 0) return;
    const missing = timeline.clips.filter((c) => !videoById.has(c.videoId)).map((c) => c.clipId);
    if (missing.length) setTimelineHistory((h) => commit(h, removeClips(current(h), missing)));
  }, [videos]); // eslint-disable-line react-hooks/exhaustive-deps

  // gallery_1 → gallery_2 (ranking) → gallery_3 (timeline membership)
  const gallery = useMemo(
    () => markInTimeline(applyRanking(composeGallery(videos), ranking), timeline),
    [videos, ranking, timeline],
  );

  const run = async <T,>(label: string, fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(label);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError((e as Error).message);
      return undefined;
    } finally {
      setBusy(null);
    }
  };

  // ---------- Process 1: upload footage, tool_1 extract frames ----------
  const onUpload = async (files: FileList) => {
    for (const file of Array.from(files)) {
      setUploading((u) => [...u, file.name]);
      try {
        const { duration, frames } = await sampleFrames(file);
        await api.uploadFootage(file, duration, frames);
        await refresh();
      } catch (e) {
        setError(`${file.name}: ${(e as Error).message}`);
      } finally {
        setUploading((u) => u.filter((n) => n !== file.name));
      }
    }
  };

  // ---------- Process 3: planning ----------
  const onCommand = (command: string) =>
    run("Planning…", async () => {
      const h: ChatMessage[] = [...history, { role: "user", text: command }];
      setHistory(h);
      const p = await api.plan({ history, command });
      setPlan(p);
      setHistory([...h, { role: "assistant", text: planText(p) }]);
    });

  const onRevise = (revision: string) =>
    plan &&
    run("Revising plan…", async () => {
      const h: ChatMessage[] = [...history, { role: "user", text: `Revise plan: ${revision}` }];
      setHistory(h);
      const p = await api.plan({ history, previousPlan: plan, revision });
      setPlan(p);
      setHistory([...h, { role: "assistant", text: planText(p) }]);
    });

  // ---------- Process 4: approve → translate → execute → append result ----------
  const next = extractNextAction(plan);
  const markAction = (index: number, status: "done" | "skipped") =>
    setPlan((p) => p && { ...p, actions: p.actions.map((a, i) => (i === index ? { ...a, status } : a)) });

  const onApproval = (approval: "approve" | "skip") => {
    if (!plan || !next) return;
    if (approval === "skip") {
      markAction(next.index, "skipped");
      setHistory((h) => [...h, { role: "action", text: `Skipped: ${next.text}` }]);
      return;
    }
    run("Running action…", async () => {
      const call = await api.translate(history, plan, next.text); // model_3 translate
      const result = await api.execute(call, timeline.clips); // tool_1 execute
      const message = applyResult(result); // action_result_message_1
      markAction(next.index, "done");
      setHistory((h) => [...h, { role: "action", ...message, text: `${call.name}(${formatArgs(call.arguments)})\n\n${message.text}` }]); // tool_1 modify
    });
  };

  /** tool_1 modify for results that change gallery or timeline; returns the result message. */
  const applyResult = (r: ExecuteResult): { text: string; ideas?: string[] } => {
    switch (r.name) {
      case "footage_overview":
        return { text: r.overview };
      case "brainstorm_ideas":
        return { text: `Video ideas:`, ideas: r.ideas };
      case "retrieve_videos": {
        setRanking({ query: r.query, ranked: r.ranked }); // gallery_2
        const top = r.ranked.slice(0, 5).map((x) => `[${x.videoId}] ${videoById.get(x.videoId)?.narration?.title ?? ""} (${x.score.toFixed(2)})`);
        return { text: `Ranked the gallery for "${r.query}". Top matches:\n${top.join("\n")}\nSelect clips in the gallery to add them to the timeline.` };
      }
      case "storyboard":
        setTimelineHistory((h) => commit(h, applyStoryboardOrder(current(h), r.order))); // timeline_3
        return { text: `Storyboard (timeline reordered to ${r.order.join(" → ")}):\n\n${r.storyboard}` };
    }
  };

  const selectedClip = timeline.clips.find((c) => c.clipId === selectedClipId) ?? null;

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="sub">agent-assisted video editing</span>
        {busy && <span className="busy">⏳ {busy}</span>}
        {error && (
          <span className="error" onClick={() => setError(null)} title="dismiss">
            ⚠ {error}
          </span>
        )}
        <span className="right muted">embeddings: {embeddingBackend}</span>
      </header>
      <main>
        <GalleryPanel
          gallery={gallery}
          videoById={videoById}
          uploading={uploading}
          selected={selectedVideoIds}
          onSelect={setSelectedVideoIds}
          onUpload={onUpload}
          onAddToTimeline={() => {
            const vs = selectedVideoIds.map((id) => videoById.get(id)).filter((v): v is Video => !!v);
            setTimelineHistory((h) => commit(h, addToTimeline(current(h), vs)));
            setSelectedVideoIds([]);
          }}
          onClearRanking={() => setRanking(null)}
          onRetry={async (id) => {
            await api.retry(id);
            refresh();
          }}
          onDelete={async (id) => {
            if (!confirm("Delete this footage?")) return;
            await api.remove(id);
            refresh();
          }}
        />
        <section className="center">
          {previewing ? (
            <PreviewPlayer timeline={timeline} videoById={videoById} onClose={() => setPreviewing(false)} />
          ) : selectedClip && videoById.get(selectedClip.videoId) ? (
            <TrimPanel
              clip={selectedClip}
              video={videoById.get(selectedClip.videoId)!}
              busy={!!busy}
              onTrimCommand={(command) =>
                run("Trimming…", async () => {
                  const r = await api.trim(selectedClip.videoId, command);
                  setTimelineHistory((h) => commit(h, setTrim(current(h), selectedClip.clipId, r.start, r.end))); // timeline_5
                  return r;
                })
              }
              onSetBounds={(s, e) => setTimelineHistory((h) => commit(h, setTrim(current(h), selectedClip.clipId, s, e)))}
              onClose={() => setSelectedClipId(null)}
            />
          ) : (
            <div className="placeholder">
              <p>Select a clip in the timeline to trim it, or press <b>Preview</b> to play the edit.</p>
            </div>
          )}
          <TimelinePanel
            timeline={timeline}
            videoById={videoById}
            canUndo={timelineHistory.versions.length > 1}
            selectedClipId={selectedClipId}
            onSelectClip={(id) => {
              setPreviewing(false);
              setSelectedClipId(id);
            }}
            onMove={(from, to) => setTimelineHistory((h) => commit(h, moveClip(current(h), from, to)))}
            onRemove={(ids) => {
              setTimelineHistory((h) => commit(h, removeClips(current(h), ids)));
              if (selectedClipId && ids.includes(selectedClipId)) setSelectedClipId(null);
            }}
            onUndo={() => setTimelineHistory(undo)}
            onPreview={() => setPreviewing(true)}
          />
        </section>
        <ChatPanel
          history={history}
          plan={plan}
          next={next}
          busy={busy}
          onCommand={onCommand}
          onRevise={onRevise}
          onApproval={onApproval}
          onClear={() => {
            setHistory([]);
            setPlan(null);
          }}
        />
      </main>
    </div>
  );
}

function planText(p: Plan): string {
  return `Goal: ${p.goal}\n` + (p.actions.length ? p.actions.map((a, i) => `${i + 1}. ${a.text}`).join("\n") : "(no agent actions needed)");
}

function formatArgs(a: Record<string, string | undefined>): string {
  return Object.entries(a)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}: "${v}"`)
    .join(", ");
}
