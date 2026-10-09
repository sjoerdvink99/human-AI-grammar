import type { SpanSelection } from "../../shared/draft.ts";
import type { Actions } from "../store.ts";

export interface PanelProps {
  focus: SpanSelection;
  actions: Actions;
  /** P5: regenerate draft blocks for outline items that changed */
  updateDraft: () => Promise<void>;
  onDone: () => void;
}
