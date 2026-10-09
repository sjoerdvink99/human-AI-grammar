import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyOps, matchKey } from "../../shared/scene";
import type { Category, Proposal, Session } from "../../shared/types";
import { api, thumbUrl, type LibraryResponse } from "./api";
import { RoomView } from "./RoomView";
import { speechSupported, transcribe, type Transcription } from "./speech";

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [library, setLibrary] = useState<LibraryResponse | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null); // r15
  const [toast, setToast] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setSession(await api.session());
    } catch {
      /* server restarting */
    }
  }, []);
  const refreshLib = useCallback(async () => setLibrary(await api.library().catch(() => null)), []);

  const pendingMatches = session ? Object.values(session.matches).some((m) => m.status !== "done" && m.status !== "error") : false;
  useEffect(() => {
    refresh();
    refreshLib();
  }, [refresh, refreshLib]);
  useEffect(() => {
    const t = setInterval(refresh, session?.busy || pendingMatches ? 800 : 4000);
    return () => clearInterval(t);
  }, [refresh, session?.busy, pendingMatches]);
  useEffect(() => {
    const t = setInterval(refreshLib, library?.running ? 2000 : 15000);
    return () => clearInterval(t);
  }, [refreshLib, library?.running]);

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      setToast((e as Error).message);
      setTimeout(() => setToast(null), 5000);
    }
    await refresh();
  };

  const labels = library?.labels ?? {};
  const preview = useMemo(() => {
    if (!session || !previewId) return undefined;
    const p = session.proposals.find((x) => x.id === previewId);
    if (!p) return undefined;
    // process 4 [tool execute]: compute the previewed room; nothing is stored
    const sc = applyOps(session.scene, p.ops, { proposalId: p.id, matches: session.matches, mark: true });
    const removed = session.scene.objects.filter((o) => !sc.objects.some((x) => x.id === o.id));
    return { scene: sc, title: p.title, removed };
  }, [session, previewId]);

  if (!session) return <div className="loading">Connecting to server…</div>;

  return (
    <div className="app">
      <header>
        <h1>System X <span>room designer</span></h1>
        <LibraryStatus library={library} onRelabel={() => act(api.relabel).then(refreshLib)} />
        <button className="ghost" onClick={() => confirm("Reset the room and discard proposals?") && act(api.reset)}>Reset room</button>
      </header>
      <aside className="left">
        <Catalog library={library} onPlace={(id) => act(() => api.place(id))} />
      </aside>
      <main>
        <VoiceBar session={session} onSubmit={(text) => act(() => api.request(text))} />
        <RoomView
          scene={session.scene}
          preview={preview}
          labels={labels}
          onEdit={(e) => act(() => api.edit(e))}
          onClosePreview={() => setPreviewId(null)}
        />
      </main>
      <aside className="right">
        <Proposals
          session={session}
          labels={labels}
          previewId={previewId}
          onPreview={(id) => setPreviewId((cur) => (cur === id ? null : id))}
          onRefine={(id) => act(() => api.refine(id))}
          onApply={(id) => act(async () => { await api.apply(id); setPreviewId(null); })}
        />
      </aside>
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

// ───────────── process 1 status ─────────────
function LibraryStatus({ library, onRelabel }: { library: LibraryResponse | null; onRelabel: () => void }) {
  const [open, setOpen] = useState(false);
  if (!library) return <div className="libstatus">Library…</div>;
  return (
    <div className="libstatus">
      <button className="ghost" onClick={() => setOpen(!open)}>
        Asset library: {library.labelled}/{library.total} labelled{library.running ? " (labelling…)" : ""}{library.errors ? `, ${library.errors} failed` : ""}
      </button>
      {open && (
        <div className="libpanel">
          <div className="libpanel-head">
            <b>Asset labels (model_1 extract from renders)</b>
            <button disabled={library.running} onClick={onRelabel}>Re-label all</button>
            <button onClick={() => setOpen(false)}>×</button>
          </div>
          <div className="libgrid">
            {library.assets.map((a) => {
              const l = library.labels[a.id];
              return (
                <div key={a.id} className="libitem">
                  <img src={thumbUrl(a.id)} alt={a.id} />
                  <div>
                    <b>{l?.name ?? a.id}</b> <small>{a.id} · {a.category}</small>
                    {l ? (
                      <>
                        <div className="small">{l.description}</div>
                        <div className="chips">{[l.style, ...l.colors, ...l.materials].map((t, i) => <span key={i}>{t}</span>)}</div>
                      </>
                    ) : (
                      <div className="small muted">{library.running ? "labelling…" : "not labelled"}</div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ───────────── process 8 ─────────────
function Catalog({ library, onPlace }: { library: LibraryResponse | null; onPlace: (assetId: string) => void }) {
  const [category, setCategory] = useState<Category>("seating"); // r20
  if (!library) return null;
  const items = library.assets.filter((a) => a.category === category); // [tool select] → r21
  return (
    <div className="catalog">
      <h2>Catalog</h2>
      <div className="cats">
        {library.categories.map((c) => (
          <button key={c} className={c === category ? "on" : ""} onClick={() => setCategory(c)}>{c}</button>
        ))}
      </div>
      <div className="thumbs">
        {items.map((a) => (
          <button key={a.id} className="thumb" title={`Add ${library.labels[a.id]?.name ?? a.id} to the room`} onClick={() => onPlace(a.id)}>
            <img src={thumbUrl(a.id)} alt={a.id} />
            <span>{library.labels[a.id]?.name ?? a.id}</span>
            <small>{a.w}×{a.d} cm</small>
          </button>
        ))}
      </div>
      <p className="muted small">Click an item to place it in a free spot, then drag it into position.</p>
    </div>
  );
}

// ───────────── process 2 entry: r5 → model_2 → r6 ─────────────
function VoiceBar({ session, onSubmit }: { session: Session; onSubmit: (text: string) => void }) {
  const [listening, setListening] = useState(false);
  const [partial, setPartial] = useState("");
  const [typed, setTyped] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const rec = useRef<Transcription | null>(null);
  const supported = speechSupported();
  const busy = !!session.busy;

  const start = () => {
    setErr(null);
    setPartial("");
    setListening(true);
    rec.current = transcribe({
      onPartial: setPartial,
      onFinal: (text) => {
        setListening(false);
        if (text.trim()) onSubmit(text.trim());
        else setErr("Didn't catch that — try again.");
      },
      onError: (m) => setErr(m),
    });
  };

  return (
    <div className="voicebar">
      <div className="voice-row">
        {supported ? (
          <button className={`mic ${listening ? "rec" : ""}`} disabled={busy} onClick={() => (listening ? rec.current?.stop() : start())}>
            {listening ? "■ Stop" : "🎤 Speak a request"}
          </button>
        ) : (
          <span className="muted small">Speech recognition unavailable in this browser — type instead:</span>
        )}
        <div className="transcript">
          {listening ? <i>{partial || "Listening…"}</i> : session.instruction ? <>“{session.instruction}”</> : <span className="muted">e.g. “Make this a cosy reading corner with a lamp and a plant”</span>}
        </div>
      </div>
      {!supported || !listening ? (
        <form
          className="typed"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.trim()) onSubmit(typed.trim());
            setTyped("");
          }}
        >
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={supported ? "…or type the request" : "Type your request"} disabled={busy} />
          <button disabled={busy || !typed.trim()}>Send</button>
        </form>
      ) : null}
      {busy && <div className="busy"><span className="spinner" /> {session.busy!.step}</div>}
      {err && <div className="error">{err}</div>}
      {session.error && !busy && <div className="error">Last run failed: {session.error}</div>}
    </div>
  );
}

// ───────────── processes 3–6 ─────────────
function Proposals(props: {
  session: Session;
  labels: Record<string, { name: string }>;
  previewId: string | null;
  onPreview: (id: string) => void;
  onRefine: (id: string) => void;
  onApply: (id: string) => void;
}) {
  const { session } = props;
  if (!session.proposals.length)
    return (
      <div className="proposals">
        <h2>Proposals</h2>
        <p className="muted">{session.busy ? "Working on proposals…" : "Speak or type a request to get layout proposals."}</p>
        {session.drafts.length > 0 && session.busy && (
          <div className="drafts">
            {session.drafts.map((d) => (
              <div key={d.id} className="card draft">
                {session.renders[d.id] && <img src={session.renders[d.id]} alt={d.title} />}
                <b>{d.title}</b>
                <p className="small">{d.rationale}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  return (
    <div className="proposals">
      <h2>Proposals <small className="muted">for “{session.instruction}”</small></h2>
      {session.proposals.map((p) => (
        <ProposalCard key={p.id} p={p} {...props} />
      ))}
    </div>
  );
}

function ProposalCard({ p, session, labels, previewId, onPreview, onRefine, onApply }: Parameters<typeof Proposals>[0] & { p: Proposal }) {
  const adds = p.ops.filter((o) => o.op === "add");
  const matches = adds.map((o) => ({ op: o, m: session.matches[matchKey(p.id, o.op === "add" ? o.ref : "")] }));
  const ready = matches.every((x) => x.m?.assetId);
  const busy = !!session.busy;
  return (
    <div className={`card ${previewId === p.id ? "previewing" : ""}`}>
      {session.renders[p.id] && <img src={session.renders[p.id]} alt={p.title} onClick={() => onPreview(p.id)} />}
      <div className="card-head">
        <b>{p.title}</b>
        {p.version > 1 && <span className="badge">refined ×{p.version - 1}</span>}
      </div>
      <p className="small">{p.caption}</p>
      <ul className="changes">{p.changes.map((c, i) => <li key={i}>{c}</li>)}</ul>
      {p.issuesFixed.length > 0 && <div className="small muted">Fixed: {p.issuesFixed.join("; ")}</div>}
      {matches.length > 0 && (
        <div className="matches">
          <div className="small"><b>Furniture found</b></div>
          {matches.map(({ op, m }) => op.op === "add" && (
            <div key={op.ref} className="match">
              {m?.assetId ? <img src={thumbUrl(m.assetId)} alt={m.assetId} /> : <div className="noimg">{m?.status === "error" ? "!" : <span className="spinner" />}</div>}
              <div className="small">
                <b>{op.ref}</b>: {op.description}
                <br />
                {m?.assetId ? <>→ {labels[m.assetId]?.name ?? m.assetId} <span className="muted">— {m.reason}</span></> : m?.status === "error" ? <span className="error">{m.error}</span> : <span className="muted">{m?.status ?? "waiting"}{m?.query ? ` · query: ${m.query.style} ${m.query.keywords.join(", ")}` : ""}</span>}
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="actions">
        <button onClick={() => onPreview(p.id)}>{previewId === p.id ? "Hide preview" : "Preview"}</button>
        <button disabled={busy || !ready} title={ready ? "" : "waiting for furniture matches"} onClick={() => onRefine(p.id)}>Refine</button>
        <button className="primary" disabled={busy || !ready} onClick={() => onApply(p.id)}>Apply</button>
      </div>
    </div>
  );
}
