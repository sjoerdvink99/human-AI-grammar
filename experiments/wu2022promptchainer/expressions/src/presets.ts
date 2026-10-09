// Example chains for design processes 6–11, built from the same node types a user composes in P1/P2.
import { extractHandles } from "./engine/handles";
import type { Chain, ChainEdge, ChainNode, NodeData, NodeKind } from "./engine/types";

export interface Preset {
  id: string;
  process: number;
  title: string;
  goal: string;
  /** P1 subtasks as [text, id of the node composed from it] */
  subtasks: [string, string][];
  sampleInput: string;
  chain: Chain;
}

function n(id: string, type: NodeKind, x: number, y: number, data: Partial<NodeData> & { label: string }): ChainNode {
  const d: NodeData = { ...data };
  if ((type === "llm" || type === "classifier") && d.prompt) d.handles = extractHandles(id, d.prompt).handles;
  return { id, type, position: { x: x * 270, y: y * 170 }, data: d };
}
function e(source: string, sourceHandle: string, target: string, targetHandle: string): ChainEdge {
  return { id: `${source}.${sourceHandle}->${target}.${targetHandle}`, source, sourceHandle, target, targetHandle };
}

export const PRESETS: Preset[] = [
  {
    id: "music-qa",
    process: 6,
    title: "Music Q&A: artists for a question",
    goal: "Answer music questions by listing relevant artists",
    subtasks: [["Is the question about music?", "rel"], ["What does the user want?", "intent"], ["List artists", "gen"], ["Split into artists", "split"]],
    sampleInput: "Who are some good jazz pianists from the 1960s?",
    chain: {
      version: 1,
      nodes: [
        n("in", "input", 0, 1, { label: "artist_question" }),
        n("rel", "classifier", 1, 1, {
          label: "music_relevance", op: "assign", role: "model_1", categories: ["music", "not_music"],
          prompt: "Is the following question about music?\n\nQuestion: {{question}}",
        }),
        n("intent", "classifier", 2, 0, {
          label: "music_intent", op: "assign", role: "model_1", categories: ["find_artists", "other"],
          prompt: "What does the user want? Choose find_artists if they want recommendations or names of artists/musicians, otherwise other.\n\nQuestion: {{question}}",
        }),
        n("gen", "llm", 3, 0, {
          label: "artist_list", op: "generate", role: "model_1",
          prompt: "Answer the question below with a list of 5 to 8 artists. One artist name per line, no numbering, no descriptions.\n\nQuestion: {{question}}",
        }),
        n("split", "split", 4, 0, { label: "artists", splitMode: "lines" }),
        n("out", "output", 5, 0, { label: "artists" }),
      ],
      edges: [
        e("in", "out", "rel", "question"),
        e("rel", "cat:music", "intent", "question"),
        e("intent", "cat:find_artists", "gen", "question"),
        e("gen", "out", "split", "text"),
        e("split", "out", "out", "value"),
      ],
    },
  },
  {
    id: "music-play",
    process: 7,
    title: "Music play request → YouTube links",
    goal: "Turn a request to play music into YouTube links",
    subtasks: [["Is it about music?", "rel"], ["Is it a play request?", "intent"], ["Extract artists or songs", "ext"], ["Split", "split"], ["Build query", "q"], ["Search YouTube", "yt"], ["Compose reply", "join"]],
    sampleInput: "Can you play Bohemian Rhapsody and something by Nina Simone?",
    chain: {
      version: 1,
      nodes: [
        n("in", "input", 0, 1, { label: "music_play_request" }),
        n("rel", "classifier", 1, 1, {
          label: "play_relevance", op: "assign", role: "model_1", categories: ["music", "not_music"],
          prompt: "Is this request about music?\n\nRequest: {{request}}",
        }),
        n("intent", "classifier", 2, 0, {
          label: "play_intent", op: "assign", role: "model_1", categories: ["play", "other"],
          prompt: "Does the user want music to be played (play) or something else (other)?\n\nRequest: {{request}}",
        }),
        n("ext", "llm", 3, 0, {
          label: "entities_text", op: "extract", role: "model_1",
          prompt: "Extract every artist name and song title mentioned in the request. Write one per line as \"song by artist\", \"song\" or \"artist\". Nothing else.\n\nRequest: {{request}}",
        }),
        n("split", "split", 4, 0, { label: "artists_or_songs", splitMode: "lines" }),
        n("q", "query", 5, 0, { label: "youtube_query", queryTemplate: "{{item}}", maxResults: 1 }),
        n("yt", "youtube", 5, 1, { label: "youtube_matches" }),
        n("join", "join", 6, 1, {
          label: "search_reply", prefix: "Here's what I found:\\n", itemTemplate: "▶ {{title}} — {{url}}", joiner: "\\n",
        }),
        n("out", "output", 7, 1, { label: "search_reply" }),
      ],
      edges: [
        e("in", "out", "rel", "request"),
        e("rel", "cat:music", "intent", "request"),
        e("intent", "cat:play", "ext", "request"),
        e("ext", "out", "split", "text"),
        e("split", "out", "q", "items"),
        e("q", "out", "yt", "query"),
        e("yt", "out", "join", "items"),
        e("join", "out", "out", "value"),
      ],
    },
  },
  {
    id: "safe-chat",
    process: 8,
    title: "Chatbot with a toxicity filter",
    goal: "Reply to chat messages but never send a toxic reply",
    subtasks: [["Is the message on-topic?", "rel"], ["Draft a reply", "gen"], ["Check reply toxicity", "tox"], ["Only send safe replies", "filter"]],
    sampleInput: "Hey! Any tips for staying motivated while learning guitar?",
    chain: {
      version: 1,
      nodes: [
        n("in", "input", 0, 1, { label: "chat_message" }),
        n("rel", "classifier", 1, 1, {
          label: "chat_relevance", op: "assign", role: "model_1", categories: ["relevant", "irrelevant"],
          prompt: "You moderate a friendly hobby chatbot. Is this message something it should reply to (relevant) or spam/abuse/gibberish (irrelevant)?\n\nMessage: {{message}}",
        }),
        n("gen", "llm", 2, 0, {
          label: "draft_reply", op: "generate", role: "model_1",
          prompt: "You are a friendly, concise chatbot. Write a reply (at most 3 sentences) to this message:\n\n{{message}}",
        }),
        n("tox", "classifier", 3, 1, {
          label: "toxicity_label", op: "assign", role: "model_2", categories: ["safe", "toxic"],
          prompt: "Is this chatbot reply safe to send, or does it contain toxic, insulting, or harmful content?\n\nReply: {{reply}}",
        }),
        n("filter", "filter", 4, 0, {
          label: "allowed_reply", allowed: ["safe"], fallback: "Sorry, I can't help with that.",
        }),
        n("out", "output", 5, 0, { label: "allowed_reply" }),
      ],
      edges: [
        e("in", "out", "rel", "message"),
        e("rel", "cat:relevant", "gen", "message"),
        e("gen", "out", "tox", "reply"),
        e("gen", "out", "filter", "items"),
        e("tox", "label", "filter", "labels"),
        e("filter", "out", "out", "value"),
      ],
    },
  },
  {
    id: "review-ad",
    process: 9,
    title: "Advertisement from review attributes",
    goal: "Write an ad from product review attributes",
    subtasks: [["Classify the review", "cls"], ["Write the ad", "gen"]],
    sampleInput: "Product: trail running shoes. Grip: excellent on wet rock. Comfort: great after break-in. Weight: light. Durability: soles wear fast.",
    chain: {
      version: 1,
      nodes: [
        n("in", "input", 0, 1, { label: "review_attributes" }),
        n("cls", "classifier", 1, 0, {
          label: "review_class", op: "assign", role: "model_1", categories: ["positive", "mixed", "negative"],
          prompt: "Classify the overall sentiment of these product review attributes.\n\n{{attributes}}",
        }),
        n("gen", "llm", 2, 1, {
          label: "advertisement", op: "generate", role: "model_1",
          prompt: "Write a short (2–3 sentence) advertisement for the product described by these review attributes. The overall review sentiment is {{review_class}}: lean on the strengths and stay honest.\n\nAttributes: {{attributes}}",
        }),
        n("out", "output", 3, 1, { label: "advertisement" }),
      ],
      edges: [
        e("in", "out", "cls", "attributes"),
        e("in", "out", "gen", "attributes"),
        e("cls", "label", "gen", "review_class"),
        e("gen", "out", "out", "value"),
      ],
    },
  },
  {
    id: "vacation",
    process: 10,
    title: "Vacation photo ideas",
    goal: "Turn a vacation theme into photo ideas at summer destinations",
    subtasks: [["Brainstorm activities", "act"], ["Split", "s1"], ["Label season per activity", "lab"], ["Keep summer ones", "f"], ["Suggest destinations", "dest"], ["Split", "s2"], ["Describe a photo per destination", "photo"]],
    sampleInput: "adventurous family trip",
    chain: {
      version: 1,
      nodes: [
        n("in", "input", 0, 1, { label: "vacation_theme" }),
        n("act", "llm", 1, 0, {
          label: "activities_text", op: "generate", role: "model_1",
          prompt: "List 8 varied activities for a vacation with this theme: {{theme}}. Include activities for different seasons. One per line, no numbering.",
        }),
        n("s1", "split", 2, 0, { label: "activities", splitMode: "lines" }),
        n("lab", "classifier", 3, 0, {
          label: "activity_labels", op: "assign", role: "model_1", categories: ["summer", "winter", "any"], mapOver: "activity",
          prompt: "In which season is this activity best done?\n\nActivity: {{activity}}",
        }),
        n("f", "filter", 4, 1, { label: "summer_activities", allowed: ["summer"] }),
        n("dest", "llm", 5, 0, {
          label: "destinations_text", op: "generate", role: "model_1",
          prompt: "Vacation theme: {{theme}}\nSummer activities:\n{{activities}}\n\nSuggest 4 destinations where these activities can be done. One destination name per line, nothing else.",
        }),
        n("s2", "split", 6, 0, { label: "destinations", splitMode: "lines" }),
        n("photo", "llm", 7, 1, {
          label: "photo_descriptions", op: "generate", role: "model_1", mapOver: "destination",
          prompt: "Describe, in one vivid sentence, a vacation photo taken at {{destination}} showing one of these activities:\n{{activities}}",
        }),
        n("out", "output", 8, 1, { label: "photo_descriptions" }),
      ],
      edges: [
        e("in", "out", "act", "theme"),
        e("act", "out", "s1", "text"),
        e("s1", "out", "lab", "activity"),
        e("s1", "out", "f", "items"),
        e("lab", "label", "f", "labels"),
        e("in", "out", "dest", "theme"),
        e("f", "out", "dest", "activities"),
        e("dest", "out", "s2", "text"),
        e("s2", "out", "photo", "destination"),
        e("f", "out", "photo", "activities"),
        e("photo", "out", "out", "value"),
      ],
    },
  },
  {
    id: "story",
    process: 11,
    title: "Story writer with story spines",
    goal: "Write a short story about a character",
    subtasks: [["Generate story spines", "spines"], ["Pick a spine", "pick"], ["Split into points", "pts"], ["Expand each point", "exp"], ["Assemble the story", "join"], ["Clean up formatting", "clean"]],
    sampleInput: "A shy lighthouse keeper who collects lost letters",
    chain: {
      version: 1,
      nodes: [
        n("in", "input", 0, 1, { label: "character_description" }),
        n("spines", "llm", 1, 1, {
          label: "story_spines", op: "generate", role: "model_1", listSeparator: "---",
          prompt: "Write 3 different story spines about this character: {{character}}\n\nEach spine has exactly these 6 lines:\nOnce upon a time ...\nEvery day ...\nOne day ...\nBecause of that ...\nBecause of that ...\nUntil finally ...\n\nSeparate the spines with a line containing only ---. Output nothing else.",
        }),
        n("pick", "humanSelect", 2, 1, { label: "story_spine" }),
        n("pts", "split", 4, 0, { label: "story_points", splitMode: "lines" }),
        n("exp", "llm", 5, 0, {
          label: "story_paragraphs", op: "expand", role: "model_1", mapOver: "point",
          prompt: "Expand this single story beat into one short paragraph (3–4 sentences) of a children's story. Output only the paragraph.\n\nBeat: {{point}}",
        }),
        n("join", "join", 6, 1, { label: "story_1", itemTemplate: "{{item}}", joiner: "\\n\\n" }),
        n("clean", "transform", 7, 1, {
          label: "story_2",
          rules: [
            { find: "\\*\\*|__|^#+\\s*", replace: "", flags: "gm" },
            { find: "\\n{3,}", replace: "\\n\\n", flags: "g" },
          ],
        }),
        n("out", "output", 8, 1, { label: "story" }),
      ],
      edges: [
        e("in", "out", "spines", "character"),
        e("spines", "out", "pick", "items"),
        e("pick", "out", "pts", "text"),
        e("pts", "out", "exp", "point"),
        e("exp", "out", "join", "items"),
        e("join", "out", "clean", "text"),
        e("clean", "out", "out", "value"),
      ],
    },
  },
];
