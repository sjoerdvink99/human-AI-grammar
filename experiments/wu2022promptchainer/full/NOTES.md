# NOTES: decisions the design did not determine

## Stack and libraries
- Node 20 `node:http` server and vanilla ES-module frontend, with **zero npm dependencies** and no build step. The canvas is a custom node-link editor
  (HTML node cards + SVG bezier edges) rather than React Flow or similar.
- Tests use `node:test` with a fake model provider.
- Persistence is JSON files (`data/chains.json`, `data/runs.json`); there is no database or user accounts.
- The UI was checked once with a throwaway Playwright script outside the repo. It is not part of the project.

## Model provider and prompts
- `callModel({role, system, prompt})` in `server/model.mjs` runs `claude -p --output-format json --tools "" --no-session-persistence --model $MODEL --system-prompt …`, sends the prompt on stdin, removes `CLAUDECODE`, and reads `.result`. The default model alias is `haiku`, chosen for latency because chains make many calls. Calls time out after 120 s, and at most 4 run concurrently.
- The model_1 system prompt says: "one step in a prompt chain … output only the requested content, no preamble".
- **Classifier mode** (model_1 assign) is the same llm node with a `categories` list. The prompt adds the label set, and the output is checked against the fixed set with
  `matchCategory()` (normalised exact match, else a single word-boundary hit). If neither matches, the step retries once and then raises an error. The categorical constraint is enforced in code, not only stated in the prompt.
- model_2 (toxicity) is no dedicated classifier model. It is the same CLI with its own system prompt and the fixed labels `toxic` / `non_toxic`.
- All prompts in the example chains (relevance, intent, numbered-list answer, entity extraction, chat reply, ad styles, summer classifier,
  destinations, photo description, story spine pattern "Once upon a time… / Every day… / One day… / Because of that… / Until finally…", paragraph expansion)
  are my own wording.

## Chain semantics (not specified by the design)
- Node types: input, output, placeholder, llm, toxicity, filter, js, api, human_select. Each node has one output and named input handles.
- llm handles are `{{name}}` placeholders. js handles are a comma-separated list the designer edits. Other types have fixed handles.
- **Collections:** when an llm/toxicity node gets a list on a handle, it runs once per item. Several list inputs are zipped, with the shorter list cycling.
  This can be turned off per node ("run once per item"), which joins the list with newlines instead. `samples > 1` produces a collection of n generations
  (used for story_spines*).
- **Routing/branching:** a filter node passes `value` only if `label` is in its allowed set. Otherwise it emits "skip", and every downstream node is skipped.
  Several edges into one handle act as a merge (first non-skipped value wins). This is how one chatbot chain holds processes 6, 7 and 8 as branches, and
  how process 9 routes to one of three prompts.
- Independent branches run in parallel. The trace is streamed to the browser as NDJSON, so nodes light up as they run.
- Placeholder nodes pass their input through unchanged, with a log note, so a chain of placeholders can already be run end to end.
- JS nodes run their function body in `node:vm` with a 1 s timeout. They get `inputs` and `helpers.splitList/asText`.
- tool_3: the YouTube Data API when `YOUTUBE_API_KEY` is set, otherwise the keyless iTunes Search API. Its result URLs are YouTube search links. The design names YouTube,
  but no key was available.
- The query record is `{q, terms, maxResults}`. Matches are `{title, artist, url}`.

## Debugging (process 5)
- There are two ways in. (a) Every completed node in the trace has "✎ Edit & rerun after". (b) A per-node **breakpoint** pauses the run after that node,
  and you can edit its output and Continue.
- A rerun reuses the cached outputs of every node that does not depend on the edited node. Only descendants run again.
- A downstream rerun is stored as a separate run (`parentRunId`, `edited`). Its output is shown side by side with the original, earlier reruns stay listed,
  and the canvas overlays the rerun nodes with a ↻ mark.
- Edited list or record outputs are edited as JSON. Strings are edited as plain text.

## Human steps
- Process 1: goal textarea and subtask list (add, remove, reorder). "Compose into chain" creates input → one placeholder per subtask → output, all
  connected. A placeholder can then be turned into any node type, and its description seeds the prompt.
- Process 3: test inputs are entered per handle (JSON lists are accepted). The filled prompt is previewed live. Each test is a "round" with 👍/👎 and a
  note. All rounds stay in `node.testHistory` so you can compare them. "Revise prompt, then test again" focuses the prompt editor (the loop).
- Process 4: free-text run assessment plus a "suspect node" menu, saved with the run. Earlier runs can be reopened from a dropdown.
- Process 11 human select: the run pauses at a human_select node and shows the options as cards. Picking one resumes the same run.

## Layout and styling
- Layout: top bar for chain management; a left column for the plan, the node palette and the JS presets; the centre canvas with the run/trace panel below it; a right
  inspector with node configuration and the test panel.
- Each actor type has its own header colour (model_1 purple, model_2 pink, tool_2 amber, tool_3 green, human orange, tool_1 teal/grey).
- The node border shows status (running pulse, done green, skipped faded, error red, paused orange, edited dashed purple). Live edges are green.

## Example chains
- Processes 6, 7 and 8 are modelled as **one** "Music chatbot" chain: a relevance classifier, then an intent classifier, then three branches.
- The story writer appends "The End." as the ending text. The design only says "append the ending text".
- In the vacation example, destinations are generated once for the whole list of summer activities (one per activity, in order), then zipped with
  the activities for the photo descriptions.

## Did the design remind me of a published system?
Yes. It strongly resembles **PromptChainer** (Wu et al., CHI 2022 extended abstracts, "PromptChainer: Chaining Large Language Model Prompts
through Visual Programming"). The music chatbot, the toxicity classifier, the "imaginary vacation photos" example, the story-writing study participant,
and the advertisement generator all match what I remember of that paper. It also continues the earlier AI Chains work by the same authors.

Choices that came from that memory rather than from the design:
- I named the node-type vocabulary after that paper (LLM nodes, JavaScript helper nodes, classifier nodes that drive branching, an API node). I used the idea
  of a filter node that gates branches by a label, and I treated "classifier" as an LLM node with a fixed label set.
- I made breakpoints both a per-node toggle and an "edit output and run downstream" action. I recalled PromptChainer's breakpoint debugging
  as editing a node's output in place.
- The story-spine pattern ("Once upon a time… Every day… One day… Because of that… Until finally…") comes from my general knowledge of
  the "story spine" technique, not from the design.
- I placed a node test panel in a node-level view beside the chain view, which mirrors my memory of that system's chain view / node view split.
  The design only says "node view" and "chain view".
- Everything else (zero-dependency stack, NDJSON streaming, zip semantics for lists, merge-by-first-non-skipped, iTunes fallback, visual style)
  is my own choice and was not drawn from the paper.
