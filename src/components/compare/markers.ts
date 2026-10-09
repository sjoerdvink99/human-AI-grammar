import type { ActorKind } from "@/domain/grammar/types";

export const actorPalette: Record<ActorKind, string> = { human: "#d0602c", model: "#2a78d6", tool: "#1a9a6c" };

export const actorInitial = (actor: ActorKind) => actor[0].toUpperCase();

export const swatchPath = "M-5,-5h10v10h-10z";
