// Application state: one Project object whose fields are the design's representations.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { emptyProject, type Project } from "../shared/types";

type Ctx = {
  project: Project;
  loaded: boolean;
  update: (patch: Partial<Project> | ((p: Project) => Partial<Project>)) => void;
  reset: () => void;
};
const ProjectContext = createContext<Ctx | null>(null);

export function ProjectProvider({ children }: { children: ReactNode }) {
  const [project, setProject] = useState<Project>(emptyProject());
  const [loaded, setLoaded] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    fetch("/api/project").then((r) => r.json()).then((p) => { setProject(p); setLoaded(true); }).catch(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (!loaded) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      fetch("/api/project", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(project) });
    }, 600);
  }, [project, loaded]);

  const update = useCallback<Ctx["update"]>((patch) => setProject((p) => ({ ...p, ...(typeof patch === "function" ? patch(p) : patch) })), []);
  const reset = useCallback(() => setProject(emptyProject()), []);
  return <ProjectContext.Provider value={{ project, loaded, update, reset }}>{children}</ProjectContext.Provider>;
}

export function useProject() {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error("useProject outside provider");
  return ctx;
}

/** Track a running step: loading flag + error message, for generative (~) and tool steps. */
export function useStep() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(`${label}: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  }, []);
  return { busy, error, run, setError };
}
