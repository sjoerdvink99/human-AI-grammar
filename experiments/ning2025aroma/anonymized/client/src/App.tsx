import { useEffect, useState } from "react";
import { api, type PipelineStatus, type Session, type VideoAsset } from "./api";
import { SessionView } from "./SessionView";

const STEPS: PipelineStatus["step"][] = ["tool_1 extract", "tool_2 extract", "model_1 extract", "model_2 extract", "tool_1 compose", "done"];

export function App() {
  const [videos, setVideos] = useState<{ asset: VideoAsset; status?: PipelineStatus }[]>([]);
  const [session, setSession] = useState<Session | null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [subFile, setSubFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);

  const refresh = () => api.listVideos().then(setVideos).catch((e) => setError(e.message));
  useEffect(() => {
    refresh();
    const t = setInterval(() => {
      if (!session) refresh();
    }, 2000);
    return () => clearInterval(t);
  }, [session]);

  if (session) return <SessionView sessionInit={session} onExit={() => setSession(null)} />;

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!videoFile) return;
    setUploading(true);
    setError("");
    try {
      await api.uploadVideo(videoFile, subFile ?? undefined);
      setVideoFile(null);
      setSubFile(null);
      (e.target as HTMLFormElement).reset();
      refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
    }
  }

  return (
    <main className="library">
      <h1>Follow-Along</h1>
      <p className="lede">A voice assistant that watches a how-to video for you, then helps you follow it hands-free.</p>

      <section className="card">
        <h2>Add a video <span className="rid">r1</span></h2>
        <form onSubmit={upload} className="upload">
          <label>
            Video file
            <input type="file" accept="video/*" required onChange={(e) => setVideoFile(e.target.files?.[0] ?? null)} />
          </label>
          <label>
            Subtitles (optional .srt / .vtt)
            <input type="file" accept=".srt,.vtt,text/vtt" onChange={(e) => setSubFile(e.target.files?.[0] ?? null)} />
          </label>
          <button disabled={!videoFile || uploading}>{uploading ? "Uploading…" : "Upload and index"}</button>
        </form>
        {error && <p role="alert" className="error">{error}</p>}
      </section>

      <section className="card">
        <h2>Videos</h2>
        {!videos.length && <p className="muted">No videos yet.</p>}
        <ul className="videos">
          {videos.map(({ asset, status }) => {
            const ready = status?.step === "done";
            const stepIdx = status ? STEPS.indexOf(status.step) : -1;
            return (
              <li key={asset.id}>
                <div>
                  <strong>{asset.title}</strong>
                  <div className="muted small">
                    {asset.duration ? `${Math.round(asset.duration)}s · ` : ""}
                    {status?.step === "error" ? <span className="error">Indexing failed: {status.message}</span> : ready ? status!.message : `Indexing — ${status?.step ?? "queued"}: ${status?.message ?? ""}`}
                  </div>
                  {!ready && status?.step !== "error" && (
                    <progress max={STEPS.length - 1} value={Math.max(0, stepIdx)} aria-label="Indexing progress" />
                  )}
                </div>
                <button disabled={!ready} onClick={async () => setSession(await api.createSession(asset.id))}>
                  Start session
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </main>
  );
}
