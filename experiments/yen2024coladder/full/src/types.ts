// Representations from design.json, named after their identifiers without version.

/** task — the programming task the programmer wants to accomplish. */
export type Task = string;

export interface PromptBlock {
  id: string;
  /** Natural language with optional inline code syntax. */
  text: string;
  children: string[];
  /** Change flags since the code was last generated (for [model modify]). */
  flag?: 'new' | 'edited' | 'moved';
  /** Set by tool_1 when the programmer edited this block's code directly (process 6). */
  codeEdited?: boolean;
}

/** prompt_tree — a hierarchy of natural-language prompt blocks, each linked to code. */
export interface PromptTree {
  blocks: Record<string, PromptBlock>;
  rootIds: string[];
}

/** code — the generated program, segmented by prompt block (blockId → segment). */
export interface Code {
  segments: Record<string, string>;
}

/** A committed version of (prompt_tree, code), kept for revision history (process 9). */
export interface Snapshot {
  version: number;
  label: string;
  time: number;
  tree: PromptTree;
  code: Code;
}

/** plots — output of running the program (process 8). */
export interface RunOutput {
  stdout: string;
  error?: string;
  images: string[]; // data URLs
  durationMs: number;
}
