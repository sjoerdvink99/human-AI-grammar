import { createContext, useContext, useEffect, useReducer, type Dispatch } from "react";
import { InputPanel } from "./components/InputPanel.tsx";
import { IdeasOverview } from "./components/IdeasOverview.tsx";
import { DetailPanel } from "./components/DetailPanel.tsx";
import { loadState, reducer, saveState, type Action, type AppState } from "./state.ts";

const Ctx = createContext<{ state: AppState; dispatch: Dispatch<Action> } | null>(null);
export const useApp = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("no app context");
  return c;
};

export function App() {
  const [state, dispatch] = useReducer(reducer, undefined, loadState);
  useEffect(() => saveState(state), [state]);
  const selected = state.selectedIdeaId ? state.ideas[state.selectedIdeaId] : undefined;
  return (
    <Ctx.Provider value={{ state, dispatch }}>
      <div className={`app ${selected ? "with-detail" : ""}`}>
        <InputPanel />
        <IdeasOverview />
        {selected && <DetailPanel key={selected.id} idea={selected} />}
      </div>
    </Ctx.Provider>
  );
}
