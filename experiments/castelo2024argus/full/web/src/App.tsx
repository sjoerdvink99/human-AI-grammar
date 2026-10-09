import { useState } from "react";
import { LiveDashboard } from "./live/LiveDashboard.tsx";
import { OfflineView } from "./offline/OfflineView.tsx";

type Mode = "live" | "offline";

export function App() {
  const [mode, setMode] = useState<Mode>(() => (location.hash === "#offline" ? "offline" : "live"));
  const [openSession, setOpenSession] = useState<string | null>(null);
  const go = (m: Mode) => {
    setMode(m);
    location.hash = m;
  };
  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          System X <span>AR task-assistant monitor &amp; debugger</span>
        </div>
        <nav className="modes">
          <button className={mode === "live" ? "on" : ""} onClick={() => go("live")}>
            ● Live monitoring
          </button>
          <button className={mode === "offline" ? "on" : ""} onClick={() => go("offline")}>
            ⟲ Offline analysis
          </button>
        </nav>
      </header>
      <main>
        {mode === "live" ? (
          <LiveDashboard
            onOpenSession={(id) => {
              setOpenSession(id);
              go("offline");
            }}
          />
        ) : (
          <OfflineView initialSession={openSession} />
        )}
      </main>
    </div>
  );
}
