# NOTES — decisions the design did not determine

The design (`design.json`) defines 9 processes, their representations and actors. It has no references and no images.
Everything below was my choice.

## Stack and architecture

- **Stack**: Node 20 + Express (ES modules), plain browser ES modules + D3 v7, no build step. I chose it for the
  fewest moving parts in an empty repo. Tests use `node:test`, and `npm run check` runs `node --check` over all files.
- **One server process** holds all state in memory, runs the live loop once a second, and pushes the full public
  state to the dashboard over Server-Sent Events. Detail data (an entity's history, its tests and latest code) is
  fetched on demand. **No persistence**: state lasts for one server run, and `/api/export` dumps it as JSON.
- **Data source**: the design assumes students who submit code and chat, but none exist here. I added a seeded
  **classroom simulator** (`server/simulator.js`) with 18 students in 6 groups of 3. Each student has a persona:
  strong, average, struggling, off-topic, silent, coordinator, or solo. Groups mix personas so that issues show up:
  a stuck group, an off-topic group, a group with a silent member, and a group where one student works alone.
  Simulated submissions step from buggy code variants to the correct one, and chat comes from templates tied to
  each student's current exercise. A **student client** (`student.html`) lets real people join a group, submit code,
  and chat.
- **Session clock**: runs 6× real time by default, adjustable from 1× to 30× and pausable from the top bar. This
  makes the minute-based alert durations observable. Eight session minutes are fast-forwarded at startup so the
  dashboard is not empty.
- **Exercises**: four JavaScript functions with four named unit tests each: `sumEvens`, `isPalindrome`, `fizzBuzz`,
  and a recursive `flatten`.

## Model steps

- **Provider**: there is one function, `callModel()` in `server/llm.js`. The default provider spawns
  `claude -p <prompt> --output-format json --json-schema <schema> --model <m> --system-prompt <role prompt> --tools "" --no-session-persistence`.
  It removes `CLAUDECODE` from the environment and runs in a temporary working directory. The function reads
  `structured_output`, falls back to extracting JSON from `result`, and retries once.
  `MODEL_PROVIDER=mock` swaps in a deterministic provider, which the tests use.
- **Model**: `haiku` by default for low latency (`CLAUDE_MODEL` overrides it). Concurrency is limited to 3 CLI calls.
- **model_1 vs model_2**: they are two configurations (`MODEL_ROLES`) with different system prompts. The
  model_1 system prompt describes an analysis component. The model_2 system prompt describes an embedding model.
- **The embedding model (model_2)**: no embedding API is available, and the brief required every model step to use
  the Claude CLI. So model_2 asks Claude to score each conversation on **16 named semantic dimensions**, such as
  loops, recursion, failing tests, task division, and off-topic. The result is an L2-normalised 16-d vector. This is
  an LLM-produced, interpretable embedding rather than a learned dense embedding.
  - It is swappable inside `embedConversations`.
- **Batching**: each operation is one prompt per call, and a call covers many items. For example, all pending
  messages are categorised in one call (up to 60), and all affected groups are summarised in one call. This keeps
  the number of CLI processes low.
- **Prompts**: these are in the functions named in README's mapping table. Each prompt is built only from the
  representations in the step's preceding state. For example, `rankIssues` sees only the identified issues, and
  `assignIssueAttributes` sees only the common summary plus the attribute catalog.
- **Validation and constraints are enforced in code**, not only in prompts:
  - Collaboration categories are a fixed enum of 6: help request, explanation, debugging discussion, task
    coordination, acknowledgement, off-topic. The JSON schema and the validator both enforce it.
  - Unknown message, group, or entity ids are dropped. Embedding vectors must have the right length, and values are
    clamped to [0, 1].
  - Seriousness is clamped to 1–10.
  - issue_attributes must be keys from the attribute catalog for the chosen scope, with 1–3 of them.
  - An invalid output triggers a retry. If the step still fails, the error appears in the UI.
- **Generative (~) handling**:
  - A footer strip shows every model call: queued, running, done or error, with its duration. The top bar shows how
    many calls are running.
  - Group summaries can be **regenerated** from the details panel.
  - Topic modeling can be re-run from the Structure View.
  - The history recommendation shows its current stage while it runs, with a retry on error. It keeps every
    intermediate result on display: top cases with seriousness and rationale, the common issue, and the attributes.
  - Suggestions are never activated automatically. The instructor reviews and edits each one before activation
    (process 6).

## Process-specific choices

- **P1**:
  - "Coding performance" means progress (the fraction of all tests passed, using the best result per exercise), the
    current exercise, the code issue, attempts, and idle time.
  - The **code issue** is the first failing test of the latest submission on the current exercise.
  - "Recent" means the last 5 session minutes. Full columns: `server/attributes.js`.
  - Group metrics include participating members (distinct senders in the last 5 minutes), progress gap, struggling
    members, off-topic ratio, and help requests.
  - Metrics are recomposed every second and snapshotted every 30 session seconds. These snapshots are the source of
    `student_histories`, the time-series trackers, and the duration alerts.
- **Test sandbox (tool_1)**: each submission runs in a child Node process with `--experimental-permission`, so the
  child has no file, network, or child-process access beyond reading its own script. It uses `vm` with a 500 ms
  timeout per test and a 4 s kill switch. One test verifies that the classic `vm` escape cannot read files.
- **P2**:
  - A "conversation" is a segment of 8 consecutive messages from one group; segments shorter than 3 messages are
    skipped.
  - Clustering is cosine k-means with k-means++ seeding. k ranges from 2 to 7 and is chosen by silhouette score.
  - Each cluster summary is a title plus one sentence.
  - The **match** is deterministic: token cosine between the cluster title/summary and each existing category's name
    and keywords, with a threshold of 0.18.
  - There are 7 seeded categories, derived from the exercises plus coordination and off-topic. An unmatched cluster
    becomes a **new category** that later runs can match.
  - A group's topic is the topic of its latest segment.
  - The run triggers when at least 3 segments are new or changed, at most once per real minute, or manually. Only
    new or grown segments are re-embedded.
- **P3**:
  - **Layout**: three columns. The left column has the scatterplot and information table, the middle column has
    details, and the right column has notifications. The view tabs are Group, Structure, and Individual.
  - **Individual View**: one point per student. Axes are any two numeric student attributes (default: progress vs
    messages in the last 5 min). Colour shows the group. Small deterministic jitter reduces overlap.
  - **Group View**: one point per group. Size shows participating members, and colour shows the topic.
  - **Structure View**: one point per conversation segment, placed by a 2-D PCA projection of the embeddings and
    coloured by matched topic. Labels appear only when a point is selected.
  - **Selection**: click a point, or drag a D3 brush over a region. Unselected points are dimmed. Points in a fired
    alert get a pulsing red ring.
  - **Information table**:
    - Individual View: code issues with student counts, plus a bar list of message categories from the last
      5 minutes.
    - Group View: topics → groups, plus a groups table with discussion summaries.
    - Structure View: clusters with matched topic, model title, match score, and summary.
  - **Details panel**:
    - One student: metrics, progress and message sparklines, per-exercise test chips, latest code, and recent
      categorised messages.
    - One group: summary with regenerate, sparklines, members, and categorised chat.
    - A conversation: its messages and topic.
    - A multi-selection: a comparison table.
- **P4 criteria derivation (tool_3 compose)**:
  - **Point**: for each axis attribute, a value at or below the class median becomes `<=` its ceiling; a value above
    becomes `>=` its floor. Steps are 0.05 for 0–1 attributes and 1 otherwise. Categorical values become `==`.
  - **Region**: the brushed range, clamped to the attribute's range. A bound that would not restrict anything is
    dropped.
  - **Expanded issue/topic row**: `code_issue ==` or `topic ==` the expanded value.
  - Each interaction yields up to 4 suggestions:
    - a count alert, needing ≥15% of the entities or ≥2 (for a region, the number of selected entities);
    - a 5-minute duration alert;
    - a filter tracker or a group-by tracker;
    - a group-by tracker on the first attribute.
  - Clicking a conversation in the Structure View maps to a **topic** interaction on groups.
- **P5**:
  - The instructor triggers it with **Recommend from history** and chooses the scope: students or groups.
  - Each history holds about 8 sampled snapshots of all attributes, the last 8 test results, the last 10 categorised
    messages, and the group's topics.
  - Two model_1 evaluate calls run in sequence: identify issues (learning or communication, each with evidence), then
    rank by seriousness with a rationale.
  - The top 5 are chosen in code. The common summary and the attribute choice come from the model.
  - **Criteria computation**:
    - Numeric attributes: if the top cases' mean is at or below the class mean, the condition is `<=` the maximum
      value among the top cases. Otherwise it is `>=` their minimum.
    - Categorical attributes: `==` the most common value.
  - **Outputs**: a count alert (≥ half of the top cases), a 5-minute duration alert, a time-series tracker of the
    combined condition, and one bar tracker per attribute.
- **Notification format** (`server/notifications.js`):
  - Fields: `kind` (tracker or alert), `scope` (student or group), `conditions[{attribute, op, value}]` with ops
    `< <= > >= == !=`, and `source`.
  - Trackers add `groupBy` and `chart` (bar or line).
  - Alerts add `trigger` (`count` ≥ N, or `duration` ≥ M minutes for one individual).
  - Names are generated from the criteria unless the instructor types one.
  - Validation runs on the server, including live in the editor, and categorical attributes only allow `==`/`!=`.
- **P6/P7 editor**:
  - A modal dialog with these fields: type, scope, name, condition rows (attribute, operator, value, with a datalist
    of current values), tracker options, and trigger options.
  - It shows a live "N of M match now" preview.
  - Suggestions open pre-filled; manual creation opens empty.
  - Both kinds appear in one **Active notifications** list, tagged by source (interaction, history, or manual). The
    server keeps them in separate arrays, `active_notifications` and `manual_notifications`.
- **P8**: tracker counts group by the chosen attribute; numeric attributes use the catalog's fixed bins. Without a
  group-by, the tracker counts entities matching its conditions. Each tracker has a **bars / over time** switch, and
  the time series covers the last 80 snapshots plus now.
- **P9**:
  - A count alert fires when the number of matching entities is at least N.
  - A duration alert fires for each entity that has matched continuously, across the snapshots, for at least
    M minutes.
  - A fired alert shows as a **flashing red card** that lists the matching names. Its **Inspect** button selects
    them in the scatterplot, switching views if needed. **Acknowledge** stops the flashing until new entities match.
  - While an alert is unacknowledged, the page title changes to "⚠ System X · alert".
- **Styling**: neutral light theme with a dark top bar, a Tableau10 palette for groups, Set2/Dark2 for topics,
  system fonts, and a compact 12–13 px type size for a dense monitoring display.

## Verification performed

- `npm run check`: all 17 JS files pass the syntax check.
- `npm test`: 8 of 8 pass. The tests cover the sandbox (including the escape attempt and an infinite loop), P1, P2
  end to end, P4, P5 end to end, and P6–P9 with the mock provider.
- **Real Claude CLI run**: every model step completed. That covers P1 assign and generate, P2 model_2 embeddings and
  cluster summaries, and all P5 steps, with real summaries, clusters, and a top-5 common-issue summary.
- **Headless Chromium walk-through (Playwright)**: I exercised every view tab, point click, region brush, issue-row
  expand, customize-and-activate of a suggestion, manual tracker and alert creation, tracker bar/line charts, a fired
  flashing alert, and the student client (join, submit, chat). No page errors occurred.
- **Known limitation**: the P5 identify step sends all 18 histories in one call and takes about a minute with haiku.

## Did the design remind me of a published system?

Yes. The combination below strongly reminded me of **VizGroup** (Tang et al., around 2024), an LLM-assisted,
event-driven system for real-time learning analytics in collaborative programming:
- real-time monitoring of students' code and group chat in programming classes;
- named Group, Structure, and Individual views;
- an interactive scatterplot;
- LLM-recommended "trackers" and "alerts" derived both from instructor interactions and from historical activity.

It also reminded me, more loosely, of earlier classroom-programming dashboards such as **VizProg**, which places
students' progress on a 2-D map. I did not look either one up, and I remember VizGroup only at the level of its
premise, not its interface details.

Choices partly shaped by that recollection rather than by the design:
- Treating "trackers" (charts of counts) and "alerts" (threshold-triggered notifications) as two kinds of one
  editable notification record that share a criteria editor. The design names both, but my mental model of a single
  configurable "notification" with attribute/threshold criteria came from that memory.
- Expecting the system to run during a live collaborative programming session with small groups and unit-tested
  exercises. This led to the simulator's design: groups of 3 and JS exercises with unit tests.

Everything else is my own default and not recalled from the paper. That includes the axes, the attribute catalog,
the embedding approach, the clustering, the matching rule, the thresholds, the layout, and the styling. I don't know
whether VizGroup's actual views, axes, or criteria match these.
