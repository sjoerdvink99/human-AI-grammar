"""Deterministic [tool ...] steps: compose prompts, extract, match, assemble script."""
import json
import re

SYSTEM_PROMPT = (
    "You are a co-writing assistant for theatre and film scripts. "
    "You continue the document you are given, following the format of the examples exactly. "
    "The examples only show the format: never reuse their titles, names, places or events. "
    "Output only the requested continuation, with no preamble, commentary, or markdown fences."
)

LEVELS = ["title", "characters", "plot", "location", "dialogue"]


def _prefix(prompt_prefixes: dict, level: str) -> str:
    p = (prompt_prefixes or {}).get(level, "")
    return p.strip() + "\n\n" if p else ""


def characters_brief(characters: list) -> str:
    return " ".join(f"{c['name']}: {c['description']}" for c in characters)


# ---- process 1 / 2: title -------------------------------------------------
def compose_title_prompt(log_line: str, prompt_prefixes: dict) -> str:
    return (
        _prefix(prompt_prefixes, "title")
        + f"Now the real one. Log line: {log_line.strip()}\n"
        + "Write one new, original title for THIS log line (not for the examples). Output only the title on a single line.\nTitle:"
    )


# ---- process 1 / 3: characters ---------------------------------------------
def compose_character_prompt(log_line: str, title: str, prompt_prefixes: dict) -> str:
    return (
        _prefix(prompt_prefixes, "characters")
        + f"Now the real one. Log line: {log_line.strip()}\nTitle: {title.strip()}\n"
        + "Write 3 to 6 main characters as a JSON array of objects with keys \"name\" and \"description\". "
        + "Each description is one or two sentences and starts with the character's name. Output only the JSON array.\nCharacters:"
    )


# ---- process 1 / 4 / 5: plot -----------------------------------------------
def compose_plot_prompt(log_line: str, title: str, characters: list, prompt_prefixes: dict) -> str:
    cast = "; ".join(f"{c['name']} ({c['description']})" for c in characters)
    return (
        _prefix(prompt_prefixes, "plot")
        + f"Now the real one. Log line: {log_line.strip()}\nTitle: {title.strip()}\nCharacters: {cast}\n"
        + "Write a plot outline of 5 to 8 scenes as a JSON array of objects with keys \"place\", \"plot_element\" and \"beat\". "
        + "\"place\" is a short location name, reused verbatim when scenes return to the same place. "
        + "\"plot_element\" is a dramatic function such as Exposition, Inciting Incident, Conflict, Rising Action, Dilemma, Climax, Falling Action or Resolution. "
        + "\"beat\" is one or two sentences that mention the characters involved by name. Output only the JSON array.\nPlot outline:"
    )


def compose_plot_continuation_prompt(plot_prompt: str, scenes: list) -> str:
    return (
        plot_prompt
        + "\n" + json.dumps(scenes, ensure_ascii=False, indent=1)
        + "\n\nThe outline above is unfinished. Continue it with 2 to 4 further scenes that follow on from the last scene, "
        + "in the same JSON format. Output only a JSON array of the NEW scenes.\nContinuation:"
    )


# ---- process 1: locations --------------------------------------------------
def extract_location_names(scenes: list) -> list:
    """[tool extract] unique place names in order of first appearance."""
    seen, names = set(), []
    for s in scenes:
        place = (s.get("place") or "").strip()
        key = place.lower()
        if place and key not in seen:
            seen.add(key)
            names.append(place)
    return names


def compose_location_prompts(location_names: list, log_line: str, title: str, prompt_prefixes: dict) -> list:
    return [
        _prefix(prompt_prefixes, "location")
        + f"Now the real one, for the script \"{title.strip()}\" (log line: {log_line.strip()}).\n"
        + f"Place: {name}\nWrite a vivid description of this place in 2 to 4 sentences. Output only the description.\nDescription:"
        for name in location_names
    ]


# ---- process 1 / 8: dialogue -----------------------------------------------
def match_scene_characters(scenes: list, characters: list) -> list:
    """[tool match] characters whose name (or first name) appears in each scene's beat."""
    out = []
    for i, s in enumerate(scenes):
        text = f"{s.get('beat', '')} {s.get('place', '')}".lower()
        names = []
        for c in characters:
            name = c["name"].strip()
            tokens = [name] + [t for t in re.split(r"\s+", name) if len(t) > 2 and not t.endswith(".")]
            if any(re.search(r"\b" + re.escape(t.lower()) + r"\b", text) for t in tokens):
                names.append(name)
        out.append({"scene_index": i, "characters": names})
    return out


def _location_description(place: str, locations: list) -> str:
    for loc in locations:
        if loc["name"].strip().lower() == (place or "").strip().lower():
            return loc["description"]
    return ""


def compose_dialogue_prompts(log_line: str, title: str, scenes: list, locations: list,
                             scene_characters: list, characters: list, prompt_prefixes: dict) -> list:
    by_name = {c["name"]: c for c in characters}
    prompts = []
    for i, s in enumerate(scenes):
        names = next((sc["characters"] for sc in scene_characters if sc["scene_index"] == i), [])
        cast = characters_brief([by_name[n] for n in names if n in by_name]) or "(use the characters named in the beat)"
        prev = scenes[i - 1]["beat"] if i > 0 else "(this is the first scene)"
        prompts.append(
            _prefix(prompt_prefixes, "dialogue")
            + f"Now the real one, scene {i + 1} of {len(scenes)} of \"{title.strip()}\" (log line: {log_line.strip()}).\n"
            + f"Previous beat: {prev}\n"
            + f"Place: {s.get('place', '')}\n"
            + f"Description: {_location_description(s.get('place'), locations)}\n"
            + f"Characters: {cast}\n"
            + f"Plot element: {s.get('plot_element', '')}\n"
            + f"Beat: {s.get('beat', '')}\n"
            + "Write the dialogue for this scene in the same screenplay format as the example: character name in capitals "
            + "on its own line, then the line; short parenthetical directions allowed; 10 to 25 exchanges. "
            + "Do not write a scene heading or title. Output only the dialogue.\nDialogue:"
        )
    return prompts


def compose_dialogue_continuation_prompt(dialogue_prompt: str, dialogue: str) -> str:
    return (
        dialogue_prompt + "\n" + dialogue.rstrip()
        + "\n\n[The dialogue above is unfinished. Continue it from exactly where it stops, in the same format, "
        + "with 6 to 12 further exchanges that move the beat forward. Output only the NEW lines.]\nContinuation:"
    )


# ---- process 1: script -----------------------------------------------------
def compose_script(title: str, scenes: list, locations: list, dialogues: list) -> str:
    parts = [title.strip().upper(), ""]
    for i, s in enumerate(scenes):
        parts.append(f"SCENE {i + 1}. {s.get('place', '').upper()}")
        desc = _location_description(s.get("place"), locations)
        if desc:
            parts.append(desc)
        parts.append(f"[{s.get('plot_element', '')}] {s.get('beat', '')}")
        parts.append("")
        d = dialogues[i] if i < len(dialogues) else ""
        parts.append((d or "").strip())
        parts.append("")
        parts.append("")
    return "\n".join(parts).rstrip() + "\n"
