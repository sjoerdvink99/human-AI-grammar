// Typed application state. Each type is named after a design identifier (see PLAN.md).
import { z } from "zod";

/** r1 — artifact language: the story text. Paragraphs are separated by blank lines. */
export type Story = string;

/** A node of r2. `paragraphs` is an inclusive [start, end] range of r1 paragraph indices. */
export const SceneSchema = z.object({
  id: z.string(),
  title: z.string(),
  paragraphs: z.tuple([z.number().int().min(0), z.number().int().min(0)]),
  illustrationId: z.string().nullable(),
  caption: z.string().optional(), // r7, stored with the scene it labels
});
export type Scene = z.infer<typeof SceneSchema>;

/** r2 — artifact graph: scenes and the links between them. */
export const StoryGraphSchema = z.object({
  nodes: z.array(SceneSchema),
  links: z.array(z.object({ source: z.string(), target: z.string(), label: z.string().default("") })),
});
export type StoryGraph = z.infer<typeof StoryGraphSchema>;

/** One item of r3* (and the shape of r6, r11, r19 items, r20). Visual medium = SVG markup. */
export const IllustrationSchema = z.object({
  id: z.string(),
  svg: z.string(),
  sceneId: z.string().nullable(),
  createdAt: z.string(),
  prompt: z.string().optional(),
});
export type Illustration = z.infer<typeof IllustrationSchema>;

/** Character profile, part of r10 and selectable into r12. */
export const CharacterProfileSchema = z.object({
  name: z.string().min(1),
  appearance: z.string(),
});
export type CharacterProfile = z.infer<typeof CharacterProfileSchema>;

/** r10 — instruction record: art direction. */
export const ArtDirectionSchema = z.object({
  style: z.string(),
  palette: z.array(z.string()),
  mood: z.string(),
  characters: z.array(CharacterProfileSchema),
});
export type ArtDirection = z.infer<typeof ArtDirectionSchema>;

/** r12 — instruction record: the focus selected for this edit. */
export const FocusSchema = z.object({ characters: z.array(CharacterProfileSchema) });
export type Focus = z.infer<typeof FocusSchema>;

/** r17 — selection categorical. */
export const EDIT_MODES = ["subtle", "moderate", "reimagine"] as const;
export type EditMode = (typeof EDIT_MODES)[number];

/** r18 — instruction record composed by tool_2. */
export interface RenderRequest {
  baseSvg: string;
  prompt: string;
  style: string;
  palette: string[];
  mode: EditMode;
  variantCount: number;
}

/** One round of process 3; rounds are kept so the user can compare them. */
export interface StudioRound {
  id: string;
  sceneId: string;
  createdAt: string;
  baseIllustrationId: string | null; // r11
  focus: Focus; // r12
  editRequest: string; // r13
  matchedPassages: string[]; // r14*
  expandedPrompt: string; // r15
  refinedPromptVersions: string[]; // r16 versions (process 4 appends)
  editMode: EditMode | null; // r17
  renderRequest: Omit<RenderRequest, "baseSvg"> | null; // r18 (base svg referenced by id)
  variants: Illustration[]; // r19*
  chosenVariantId: string | null; // r20
}

export interface Project {
  story: Story; // r1
  storyGraph: StoryGraph; // r2
  illustrations: Illustration[]; // r3*
  artDirection: ArtDirection; // r10
  rounds: StudioRound[];
}

export const BLANK_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#f7f3ea"/></svg>';
