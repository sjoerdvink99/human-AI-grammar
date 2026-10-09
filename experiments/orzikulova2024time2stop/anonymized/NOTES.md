# NOTES — decisions the design did not determine

The design (`design.json`) gives only four expressions. It has no name beyond "System X", and no goal,
description, representation descriptions, references or images. Identifiers are opaque (`r1`…`r22`).
So almost everything about meaning was decided here. The choices are listed below.

## Overall interpretation

| Open question | Choice |
| --- | --- |
| What the system is for | Interactive **machine teaching of a text classifier**. `r1*` texts + `r2` table → select → featurize → label a seed batch → train. Then a loop of predict → score → explain → human label + feedback → retrain. |
| What "model train" produces (`r9: artifact formal`) | A **weighted-term classifier in a small DSL** (`label …`, `bias …`, `+2.0 "term"`). The model *writes* the classifier; no gradient training happens. I chose this because the medium is *formal*, every model step must use the Claude CLI, and a readable artifact makes the tool_3 explanation steps possible. |
| How the four processes fit together | One single-page app. Process 1 = tab "1 · Select & seed". Process 2 = tab "2 · Teach". Process 3 = side panel inside Teach, which starts from `r15 + r14*` there. Process 4 = tab "Features", reachable once `r4` exists. |
| Triggers (the design has no process descriptions) | P1 runs step by step on button presses. P2 starts by itself when the Teach tab opens and a classifier exists. After each answer the client immediately asks for the next document. That is the loop, and it stops when the selection has no unlabeled documents left. P3 runs when a term chip is clicked. P4 runs when the Features tab opens. |
| Human `select` → `r3: selection language*` | Selecting **documents** (rows) from the corpus table with checkboxes and a filter. An alternative reading is selecting *text spans* within documents; I did not choose it. |

## Representations

| id | Choice |
| --- | --- |
| r1 / r2 | One `Doc[]`, where `text` is r1 and `meta` columns are r2. Loaded from a built-in sample (48 customer messages to a fictional meal-kit service, written for this demo) or from a CSV upload. The text column is auto-detected (`text/body/content/message/document`) or named by the user, and an optional `id` column is used if present. |
| r4 | Sparse TF-IDF document-term matrix over the selection. Unigrams + bigrams, an English stop-word list, L2-normalised rows. |
| r5 | Seed batch of 8, chosen by farthest-point sampling on cosine distance so that it is diverse. |
| r6 | A templated instruction paragraph (deterministic, tool_4). |
| r7 | Free-form labels normalised to `snake_case`. New labels are created by typing. Training needs at least 2 distinct labels. Blank rows are left out. |
| r8 | Rows `{id, text, label, rationale[], avoid[], source}` with a version counter. In process 2 a row is appended, or replaced when the document is relabeled. |
| r9 | DSL text with full version history (`ClassifierVersion`). The sidebar shows any version, highlights lines that are new compared with the previous version, and offers "Revert to this". |
| r10 | `{size, items:[{id, top, margin}]}`: unlabeled selected documents scored by the current classifier. |
| r11 | The pool item with the **smallest margin** (uncertainty sampling). Ties are broken by id. |
| r12 | A label from the current label set, validated in code. If the model returns an invalid label, it is re-asked once. |
| r13 | Softmax probabilities from *executing* r9 on the document, the probability of r12, whether the classifier agrees, and a tie flag. Shown as bars. |
| r14 | Matched terms `{term, label, weight, supports}`, sorted by |weight|. Shown as chips with signed bars and highlighted in the document text (green = supports the prediction, red = against it). |
| r15 | A question record `{prompt, options, suggested, modelReason, classifierVersion}`. |
| r16 | Label buttons, plus a new-label field and an "Accept suggestion" shortcut. The model's suggestion is shown with a dashed outline and is **not** preselected. |
| r17 | `{rationale[], avoid[], note}`. Reason terms come from clicking words in the document or typing a phrase, and code requires each to occur in the text. Ignore terms come from the "ignore" button on explanation chips. |
| r18 | `confirmed` / `corrected` / `new_label`, computed by executing the current classifier on the document and comparing the result with r16. Shown as a badge in "Taught so far". |
| r19 / r20 | The clicked term. Keyword-in-context lines (±50 chars) across the selection, tagged with the training label where one exists. |
| r21 | Terms in ≥ 2 selected documents, with document frequency and mean TF-IDF. Shown as a table capped at 400 rows. |
| r22 | One tag per term (a label or `irrelevant`). The design does not connect r22 to training, so tags are only *displayed* next to explanation terms in Teach. They are **not** fed to `model train`. |

## Model prompts and validation (`server/model.ts`)

- **train**: the prompt contains a DSL specification, the exact label list, the training rows (text truncated to 500 chars, with "justified by" and "must ignore" terms), and in process 2 the previous classifier "to revise". It asks for JSON `{dsl, notes}`.
  Code then enforces the following: the DSL must parse (with one retry, given the line error); there is exactly one block per training label (extra blocks are dropped, missing ones added); "avoid" terms are removed everywhere; rationale terms get weight ≥ 1 (default +1.5) for their label; weights are clamped to [-5, 5]; there are at most 40 terms per label.
- **assign**: the prompt contains the DSL specification, the classifier, the document, and the label list. It asks for JSON `{label, reason}`. The model is told to follow the classifier where its terms apply. The label is validated against the label set.
- The prompt is sent on stdin, and the CLI runs in the OS temp directory so that project files do not leak into the context. The timeout is 240 s. A JSON object is extracted even from fenced or wrapped replies.
- Only one model-backed request runs at a time (the server returns 409 while busy). The UI shows a spinner banner with the step name, and errors appear in a dismissible red banner.

## Other choices

- **Stack**: Vite + React 19 + TypeScript client, Express 5 + TypeScript server run with `tsx`, Vitest. No UI or state library; state lives on the server and the client re-fetches after each action.
- **Persistence**: in-memory state written to `data/state.json` after every change.
- **Term matching**: case-insensitive whole-word or whole-phrase. There is no stemming, so `"crash"` does not match "crashes", and the model has to add variants itself.
- **Changing the selection** restarts process 1 and discards labels and classifiers, after a confirmation dialog. Feature tags are kept.
- **Regeneration**: "Get next document" (or calling `p2/next` again) re-runs the model assignment for the open question.
- **Layout and styling**: a sticky header with tabs; a right sidebar (380 px) with the classifier and training set once a classifier exists; the Teach view has two columns (question card and context panel). The palette is neutral grey/blue with green and red for supporting and opposing evidence, in a hand-written CSS file.

## Did the design remind me of a published system?

Yes, partly. The shape of the expressions resembles **interactive machine teaching / explanatory debugging** systems for text classification. The closest I know is **EluciDebug** (Kulesza et al., "Principles of Explanatory Debugging to Personalize Interactive Machine Learning", IUI 2015). Its loop is: the model predicts a message's label, the explanation shows word features with weights, and the user corrects the label and adjusts or removes word features before retraining. Process 2 (predict → score → explain → human label → human feedback → retrain) matches that loop. Microsoft's machine-teaching work (PICL, Simard et al. 2017) also came to mind for the select → featurize → sample → label → train pipeline. I also thought of AI-assisted qualitative-coding tools such as **Cody** (Rietz & Maedche, CHI 2021), where `r3: selection language*` would be highlighted text spans and `r9: formal` would be coding rules. I did not identify the system with confidence.

Choices that came from that background knowledge rather than from the design:
- Explaining a prediction as **per-word feature contributions** with signed weight bars, and the **"ignore this term"** feedback (EluciDebug-style feature feedback) as the content of r14 and r17.
- **Rationale terms** as feedback (from the "active learning with rationales" / feature-labeling literature). The same literature influenced how process 4 (labeling features) was read.
- **Uncertainty sampling** (smallest margin) for choosing r11, and a diverse seed batch for r5: standard active-learning practice, not stated in the design.
- **Keyword-in-context** for process 3, a convention from corpus and qualitative-analysis tools.
- Reading `r9: formal` as a **human-readable rule/weight classifier** is partly inspired by Cody's rule-based coding, though the main driver was the requirement to run every model step through the Claude CLI.
