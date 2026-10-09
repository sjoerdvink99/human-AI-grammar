import { useEffect, useState } from "react";
import { LiveDashboard } from "./views/LiveDashboard.tsx";
import { SessionBrowser } from "./views/SessionBrowser.tsx";
import { SessionView, type Tab } from "./views/SessionView.tsx";

type Route = { view: "live" } | { view: "sessions" } | { view: "session"; id: string; tab: Tab };

function parseHash(): Route {
  const parts = location.hash.replace(/^#\/?/, "").split("/");
  if (parts[0] === "sessions") return { view: "sessions" };
  if (parts[0] === "session" && parts[1]) {
    const tab = (["temporal", "panorama", "spatial"].includes(parts[2]) ? parts[2] : "temporal") as Tab;
    return { view: "session", id: decodeURIComponent(parts[1]), tab };
  }
  return { view: "live" };
}

export const go = (hash: string) => { location.hash = hash; };

export function App() {
  const [route, setRoute] = useState<Route>(parseHash);
  useEffect(() => {
    const on = () => setRoute(parseHash());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">System&nbsp;X <span>perception monitor</span></div>
        <nav>
          <button className={route.view === "live" ? "active" : ""} onClick={() => go("/live")}>Live</button>
          <button className={route.view !== "live" ? "active" : ""} onClick={() => go("/sessions")}>Sessions</button>
        </nav>
      </header>
      <main>
        {route.view === "live" && <LiveDashboard onOpenSession={(id) => go(`/session/${id}/temporal`)} />}
        {route.view === "sessions" && <SessionBrowser onOpen={(id) => go(`/session/${id}/temporal`)} />}
        {route.view === "session" && (
          <SessionView id={route.id} tab={route.tab} onTab={(t) => go(`/session/${route.id}/${t}`)} onBack={() => go("/sessions")} />
        )}
      </main>
    </div>
  );
}
