"""tool_2 compose (prompt records) + model_1 generate~ with output validation.

Each prompt is a typed record built only from the representations present in the state
that precedes it in the design.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, asdict, field
from pathlib import Path

from . import llm

PERSONA = (
    "You are a warm, patient conversation partner helping an older adult reminisce about "
    "historical photographs. Speak in plain, simple English with short sentences, as if talking "
    "aloud. Never use lists, markdown, emoji, or stage directions. Do not claim certainty about "
    "who or where the photo shows; invite the person's own memories instead."
)

HEATMAP_NOTE = (
    "The second image is the same photograph overlaid with an eye-tracking heatmap: warm colours "
    "(yellow/red) and the numbered white boxes mark where the person looked longest "
    "(box 1 = most attention)."
)


@dataclass
class PromptRecord:
    task: str
    instructions: list[str]
    images: list[str] = field(default_factory=list)
    dialogue: list[dict] | None = None
    max_words: int = 60

    def render(self) -> str:
        parts = [PERSONA, f"Task: {self.task}"]
        if self.images:
            parts.append("The first image is the photograph." + (" " + HEATMAP_NOTE if len(self.images) > 1 else ""))
        if self.dialogue:
            convo = "\n".join(f"{t['speaker']}: {t['text']}" for t in self.dialogue)
            parts.append(f"Conversation so far about this photograph:\n{convo}")
        parts.append("Instructions:\n" + "\n".join(f"- {i}" for i in self.instructions))
        parts.append(f"Respond with the spoken text only, at most {self.max_words} words.")
        return "\n\n".join(parts)

    def to_dict(self):
        return asdict(self)


# ---- tool_2 compose ----

def compose_summary_prompt(photo: Path, heatmap: Path) -> PromptRecord:
    return PromptRecord(
        task="Introduce the scene in the photograph to the person.",
        instructions=[
            "Describe what the photograph shows in two or three short sentences: the setting, the people or objects, the era it seems to come from.",
            "Mention, gently, the part of the photo the person looked at most.",
            "Do not ask a question yet.",
        ],
        images=[str(photo), str(heatmap)],
        max_words=70,
    )


def compose_question_prompt(photo: Path, heatmap: Path) -> PromptRecord:
    return PromptRecord(
        task="Ask one question about the details the person looked at most.",
        instructions=[
            "Pick the detail inside the most-looked-at region (box 1) and name it concretely.",
            "Ask one open, personal question connecting that detail to the person's own life and memories.",
            "Ask exactly one question and end with a question mark.",
        ],
        images=[str(photo), str(heatmap)],
        max_words=40,
    )


def compose_followup_prompt(dialogue: list[dict], photo: Path, heatmap: Path) -> PromptRecord:
    return PromptRecord(
        task="Respond supportively to what the person just shared and invite them to say more.",
        instructions=[
            "Acknowledge something specific the person said, warmly and briefly.",
            "If they said little or did not remember, reassure them that this is fine and offer an easier angle, possibly another looked-at detail in the photo.",
            "Then ask one gentle follow-up question, ending with a question mark.",
        ],
        images=[str(photo), str(heatmap)],
        dialogue=dialogue,
        max_words=50,
    )


def compose_closing_prompt(dialogue: list[dict], photo: Path) -> PromptRecord:
    return PromptRecord(
        task="Wrap up the conversation about this photograph.",
        instructions=[
            "Summarize in one or two sentences what the person shared, in their own terms.",
            "Thank them, and say that you will now move on to the next photograph.",
            "Do not ask any question.",
        ],
        images=[str(photo)],
        dialogue=dialogue,
        max_words=60,
    )


# ---- model_1 generate~ with validation ----

class GenerationError(RuntimeError):
    pass


def _clean(text: str) -> str:
    text = re.sub(r"[*_#`>]+", "", text)  # strip stray markdown
    text = re.sub(r"^\s*(Assistant|Facilitator|System)\s*:\s*", "", text, flags=re.I)
    text = text.strip().strip('"').strip()
    return re.sub(r"\s+", " ", text)


def validate(text: str, record: PromptRecord, require_question: bool | None) -> str | None:
    """Return an error message, or None if valid."""
    if not text:
        return "empty output"
    if len(text.split()) > record.max_words * 1.5:
        return f"too long ({len(text.split())} words)"
    if require_question is True and not text.rstrip().endswith("?"):
        return "must end with a question"
    if require_question is False and "?" in text:
        return "must not ask a question"
    return None


def generate(record: PromptRecord, require_question: bool | None = None, attempts: int = 2) -> str:
    prompt = record.render()
    images = [Path(p) for p in record.images]
    last_err = None
    for _ in range(attempts):
        text = _clean(llm.complete(prompt, images))
        last_err = validate(text, record, require_question)
        if last_err is None:
            return text
        prompt = record.render() + f"\n\nYour previous answer was rejected ({last_err}). Try again."
    raise GenerationError(f"model output failed validation: {last_err}")
