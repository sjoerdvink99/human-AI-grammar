import { useState } from "react";
import { AiMode } from "./components/AiMode";
import { ManualMode } from "./components/ManualMode";

export function App() {
  const [tab, setTab] = useState<"ai" | "manual">("ai");
  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">▦</span> Room Layout Planner <span className="muted small">System X</span>
        </div>
        <nav className="tabs">
          <button className={tab === "ai" ? "on" : ""} onClick={() => setTab("ai")}>AI layout</button>
          <button className={tab === "manual" ? "on" : ""} onClick={() => setTab("manual")}>Manual layout</button>
        </nav>
      </header>
      {/* Both modes stay mounted so switching tabs keeps their state. */}
      <div style={{ display: tab === "ai" ? "contents" : "none" }}><AiMode /></div>
      <div style={{ display: tab === "manual" ? "contents" : "none" }}><ManualMode /></div>
    </div>
  );
}
