import type { Session } from "../../shared/schemas";
export interface StageProps {
  s: Session;
  set: (fn: (s: Session) => Session) => void;
  goTo: (stage: number) => void;
}
