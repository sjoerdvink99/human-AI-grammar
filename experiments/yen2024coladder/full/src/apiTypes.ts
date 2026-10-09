// Request/response contracts shared by client and server.
// Blocks are addressed by their 1-based pre-order index in the serialized tree.

/** A code segment for one prompt block (code is the segment body, no marker line). */
export interface SegmentOut { block: number; code: string }

/** Process 1 — [model generate]~ : generation_prompt → code */
export interface GenerateReq { generationPrompt: string; blockCount: number }
export interface GenerateRes { segments: SegmentOut[] }

/** Process 3/4/7 — [model modify]~ : prompt_tree (+ change flags) + code → updated code */
export interface ModifyReq { generationPrompt: string; program: string; blockCount: number; deletedPrompts: string[] }
export interface ModifyRes { segments: SegmentOut[] }

/** Process 2 — [model decompose]~ : one block's code segment → step_mappings */
export interface StepMapping { startLine: number; endLine: number; summary: string }
export interface ListStepsReq { generationPrompt: string; block: number; blockText: string; segment: string }
export interface ListStepsRes { steps: StepMapping[] }

/** Process 3 — [model generate]~ : prompt_tree + code → completion */
export interface CompleteReq { generationPrompt: string; program: string; block: number; prefix: string }
export interface CompleteRes { completion: string }

/** Process 4 — [model generate]~ : prompt_tree + code → recommendations* */
export interface RecommendReq { generationPrompt: string; program: string; afterBlock: number }
export interface Recommendation { text: string; relevance: number }
export interface RecommendRes { recommendations: Recommendation[] }

/** Process 5 — [model match] : prompt_tree + code + selected_phrase → correspondences* */
export interface MatchReq { generationPrompt: string; program: string; block: number; phrase: string }
export interface Correspondence { block: number; phrase: string; code: string; score: number }
export interface MatchRes { correspondences: Correspondence[] }
