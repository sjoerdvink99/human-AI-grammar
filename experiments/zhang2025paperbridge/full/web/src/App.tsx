import { useState } from "react";
import { useApp } from "./state.tsx";
import { CollectView } from "./views/CollectView.tsx";
import { TopDownView } from "./views/TopDownView.tsx";
import { BottomUpView } from "./views/BottomUpView.tsx";
import { RationaleView } from "./views/RationaleView.tsx";
import { SlidesView } from "./views/SlidesView.tsx";

type Tab = "collect" | "topdown" | "bottomup" | "rationale" | "slides";

export function App() {
  const { state, dispatch } = useApp();
  const [tab, setTab] = useState<Tab>(state.papers.length ? (state.selectedPaperIds.length ? "topdown" : "collect") : "collect");
  const hasSelection = state.selectedPaperIds.length >= 2;
  const nav: { id: Tab; label: string; sub?: string; enabled: boolean; badge?: string }[] = [
    { id: "collect", label: "1 · Collect", sub: "publications", enabled: true, badge: state.selectedPaperIds.length ? `${state.selectedPaperIds.length}` : undefined },
    { id: "topdown", label: "2a · Top-down", sub: "AI-suggested narratives", enabled: hasSelection, badge: state.topdownPerspective ? "✓" : undefined },
    { id: "bottomup", label: "2b · Bottom-up", sub: "your own groupings", enabled: hasSelection, badge: state.bottomupPerspective ? "✓" : undefined },
    { id: "rationale", label: "3 · Rationale", sub: "why it matters", enabled: Boolean(state.bottomupPerspective), badge: state.rationale ? "✓" : undefined },
    { id: "slides", label: "4 · Slides", sub: "review & export", enabled: true, badge: state.slides.length ? `${state.slides.length}` : undefined },
  ];
  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">Narrative<br /><span>Studio</span></div>
        <nav>
          {nav.map((n) => (
            <button key={n.id} className={`nav ${tab === n.id ? "on" : ""}`} disabled={!n.enabled} onClick={() => setTab(n.id)}>
              <span>
                {n.label}
                <small>{n.sub}</small>
              </span>
              {n.badge && <em>{n.badge}</em>}
            </button>
          ))}
        </nav>
        <div className="spacer" />
        <button className="link" onClick={() => confirm("Start over? This clears all papers, perspectives and slides.") && (dispatch({ type: "reset" }), setTab("collect"))}>
          Start over
        </button>
      </aside>
      <main>
        {tab === "collect" && <CollectView onContinue={() => setTab("topdown")} />}
        {tab === "topdown" && <TopDownView goSlides={() => setTab("slides")} />}
        {tab === "bottomup" && <BottomUpView goSlides={() => setTab("slides")} goRationale={() => setTab("rationale")} />}
        {tab === "rationale" && <RationaleView goBottomUp={() => setTab("bottomup")} goSlides={() => setTab("slides")} />}
        {tab === "slides" && <SlidesView />}
      </main>
    </div>
  );
}
