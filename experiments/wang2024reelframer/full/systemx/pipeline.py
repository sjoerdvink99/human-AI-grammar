"""Transformations of the design, one function per step. Names follow the design."""
from __future__ import annotations

import json
import re
import uuid
import xml.etree.ElementTree as ET

from . import schemas
from .llm import call_model, ModelError
from .store import IMAGE_DIR


# ---------------------------------------------------------------- Process 1

def extract_news_information(article: str) -> dict:
    """P1.1 [model_1 extract]~ : article_1 -> news_information_1"""
    system = ("You are a news analyst helping a journalist turn an article into a short social-media "
              "video. Extract only what the article states; do not invent facts.")
    prompt = (
        "Extract the important information from this news article.\n"
        "- headline: a one-line summary\n"
        "- people: each important person or group, with their role in the story\n"
        "- activities: the important actions or events\n"
        "- locations: the places involved\n"
        "- key_information: 4-8 self-contained facts (numbers, dates, outcomes, quotes) a viewer must learn\n\n"
        f"ARTICLE:\n{article}"
    )
    data = call_model("model_1", system, prompt, schemas.NEWS_INFORMATION)
    data["key_information"] = [s.strip() for s in data.get("key_information", []) if s.strip()]
    if not data["key_information"]:
        raise ModelError("no key information extracted")
    return data


def generate_premise(article: str, news_information: dict, framing: str) -> dict:
    """P1.3 [model_1 generate]~ : article_1 + news_information_1 + framing_1 -> premise_1"""
    if framing not in schemas.FRAMINGS:
        raise ValueError(f"unknown framing {framing!r}")
    system = ("You are a scriptwriting assistant for news journalists making 60-90 second vertical "
              "videos (reels). Stay faithful to the article; characters may be real people from the "
              "story or clearly fictional presenters/narrators.")
    prompt = (
        f"Narrative framing chosen by the journalist: {schemas.FRAMINGS[framing]}\n\n"
        "Suggest a premise for the video:\n"
        "- characters: 2-4 speaking characters with a short description (who they are, their perspective)\n"
        "- plot: 3-5 sentences describing how the video unfolds under this framing\n"
        "- setting: where the video takes place\n"
        "- key_information: the 3-6 facts from the extracted information the video must convey, phrased as facts\n\n"
        f"EXTRACTED INFORMATION:\n{json.dumps(news_information, indent=1)}\n\n"
        f"ARTICLE:\n{article}"
    )
    data = call_model("model_1", system, prompt, schemas.PREMISE)
    return validate_premise(data)


def validate_premise(p: dict) -> dict:
    chars = [{"name": c.get("name", "").strip(), "description": c.get("description", "").strip()}
             for c in p.get("characters", []) if c.get("name", "").strip()]
    if not chars:
        raise ValueError("the premise needs at least one character")
    return {
        "characters": chars,
        "plot": p.get("plot", "").strip(),
        "setting": p.get("setting", "").strip(),
        "key_information": [k.strip() for k in p.get("key_information", []) if k.strip()],
    }


def compose_script_prompt(premise: dict, framing: str) -> str:
    """P1.5 [tool compose] : premise_2 (+ framing_1) -> script_prompt_1"""
    chars = "\n".join(f"- {c['name'].upper()}: {c['description']}" for c in premise["characters"])
    info = "\n".join(f"{i + 1}. {k}" for i, k in enumerate(premise["key_information"]))
    return (
        "Write a dialogue script for a 60-90 second vertical news video.\n\n"
        f"FRAMING: {schemas.FRAMINGS.get(framing, framing)}\n"
        f"SETTING: {premise['setting']}\n"
        f"PLOT: {premise['plot']}\n\n"
        f"CHARACTERS:\n{chars}\n\n"
        f"KEY INFORMATION (every point must be conveyed accurately in the dialogue):\n{info}\n\n"
        "FORMAT: one dialogue turn per line as `NAME: spoken line`, using only the character names "
        "above in capitals. Optional scene directions go on their own line in [square brackets]. "
        "Aim for 8-16 turns, short spoken sentences, a hook in the first line and a clear closing line."
    )


def generate_script(script_prompt: str) -> str:
    """P1.6 [model_1 generate]~ : script_prompt_1 -> script_1"""
    system = "You are a scriptwriter for short-form news video. Return only the script."
    data = call_model("model_1", system, script_prompt, schemas.SCRIPT)
    script = data["script"].strip()
    if not parse_turns(script):
        raise ModelError("script has no dialogue turns in NAME: line format")
    return script


def match_information(key_information: list[str], script: str) -> list[dict]:
    """P1.7 / P1.10 [model_2 match] : premise_2 + script_n -> matched_spans_n*

    The model proposes quotes; only quotes that exist verbatim in the script are kept."""
    if not key_information or not script.strip():
        return []
    system = ("You are a semantic matching model. You align information points with the passages of "
              "a text that convey them. You only copy passages verbatim; you never paraphrase.")
    info = "\n".join(f"[{i}] {k}" for i, k in enumerate(key_information))
    prompt = (
        "For each information point, list the passages of the script that convey it (same meaning, "
        "even if worded differently). Each quote must be an exact, contiguous substring of the script, "
        "at most one sentence long. Omit points that the script does not convey.\n\n"
        f"INFORMATION POINTS:\n{info}\n\nSCRIPT:\n{script}"
    )
    data = call_model("model_2", system, prompt, schemas.MATCHED_SPANS)
    spans, taken = [], []
    for m in data.get("matches", []):
        idx = m.get("info_index")
        if not isinstance(idx, int) or not 0 <= idx < len(key_information):
            continue
        for q in m.get("quotes", []):
            loc = _locate(script, q)
            if not loc:
                continue
            s, e = loc
            if any(s < te and ts < e for ts, te in taken):
                continue  # keep spans non-overlapping
            taken.append((s, e))
            spans.append({"info_index": idx, "info": key_information[idx],
                          "text": script[s:e], "start": s, "end": e})
    spans.sort(key=lambda x: x["start"])
    return spans


def _locate(text: str, quote: str):
    quote = quote.strip().strip('"').strip()
    if len(quote) < 4:
        return None
    i = text.find(quote)
    if i >= 0:
        return i, i + len(quote)
    # whitespace/case-insensitive fallback
    pattern = r"\s+".join(re.escape(w) for w in quote.split())
    m = re.search(pattern, text, re.IGNORECASE)
    return (m.start(), m.end()) if m else None


def translate_highlights(script: str, spans: list[dict], n_info: int) -> dict:
    """P1.8 / P1.11 [tool translate] : script_n + matched_spans_n -> highlighted_script_n

    Produces segments for the highlighted view plus per-point coverage."""
    segments, pos = [], 0
    for sp in spans:
        if sp["start"] > pos:
            segments.append({"text": script[pos:sp["start"]], "info_index": None})
        segments.append({"text": sp["text"], "info_index": sp["info_index"]})
        pos = sp["end"]
    if pos < len(script):
        segments.append({"text": script[pos:], "info_index": None})
    covered = sorted({s["info_index"] for s in spans})
    return {"segments": segments, "covered": covered,
            "missing": [i for i in range(n_info) if i not in covered]}


TURN_RE = re.compile(r"^\s*\**([A-Za-z][\w .'\-]{0,40}?)\**\s*:\s*(.+)$")


def parse_turns(script: str) -> list[dict]:
    """Split a script into dialogue turns (used by Process 3)."""
    turns = []
    for line in script.splitlines():
        if line.strip().startswith("["):
            continue
        m = TURN_RE.match(line)
        if m:
            turns.append({"turn": len(turns) + 1, "speaker": m.group(1).strip().upper(),
                          "dialogue": m.group(2).strip()})
    return turns


# ---------------------------------------------------------------- Process 2

def generate_visual_details(premise: dict, script: str) -> dict:
    """P2.1 [model_1 generate]~ : premise_2 + script_2 -> visual_details_1"""
    system = ("You are a visual designer for short news videos. Describe characters and sets so an "
              "illustrator and a film crew can realise them consistently.")
    prompt = (
        "Suggest the visual design for this reel.\n"
        "- characters: one entry per speaking character in the script (use the exact speaker names), "
        "with appearance (age, build, hair, face), costume, and props\n"
        "- backgrounds: 1-3 settings where the scenes take place, each with a concrete visual description\n\n"
        f"PREMISE:\n{json.dumps(premise, indent=1)}\n\nSCRIPT:\n{script}"
    )
    return validate_visual_details(call_model("model_1", system, prompt, schemas.VISUAL_DETAILS))


def validate_visual_details(v: dict) -> dict:
    chars = [{k: str(c.get(k, "")).strip() for k in ("name", "appearance", "costume", "props")}
             for c in v.get("characters", []) if str(c.get("name", "")).strip()]
    bgs = [{k: str(b.get(k, "")).strip() for k in ("name", "description")}
           for b in v.get("backgrounds", []) if str(b.get("name", "")).strip()]
    if not chars:
        raise ValueError("visual details need at least one character")
    return {"characters": chars, "backgrounds": bgs}


def _s(x: str) -> str:
    return str(x).strip().rstrip(".")


def compose_image_prompts(visual_details: dict) -> list[dict]:
    """P2.2 / P2.5 [tool compose] : visual_details_n -> image_prompts_n*"""
    prompts = []
    for c in visual_details["characters"]:
        prompts.append({
            "key": "character:" + c["name"], "kind": "character", "name": c["name"],
            "prompt": (f"Full-body character design sheet of {c['name']}, standing, facing the viewer, "
                       f"plain light background. Appearance: {_s(c['appearance'])}. Costume: {_s(c['costume'])}. "
                       f"Props: {_s(c['props'])}. Flat colour illustration."),
        })
    for b in visual_details["backgrounds"]:
        prompts.append({
            "key": "background:" + b["name"], "kind": "background", "name": b["name"],
            "prompt": (f"Background/set illustration with no people: {_s(b['name'])}. {_s(b['description'])}. "
                       "Vertical 9:16 framing, flat colour illustration."),
        })
    return prompts


def generate_image(prompt: str, bw: bool = False, aspect: str = "portrait") -> str:
    """P2.3 / P2.6 / P3.3 [model_3 generate]~ : image prompt -> image (SVG file name)

    model_3 is a text-to-image model in the design; without an image API this is served by an LLM
    drawing an SVG. Output is validated and sanitised here."""
    w, h = (540, 960) if aspect == "portrait" else (960, 540)
    style = ("Black-and-white storyboard sketch: only black, white and greys, bold outlines, simple shading."
             if bw else "Flat vector illustration with a harmonious colour palette.")
    system = ("You are a text-to-image model that renders images as SVG. You draw clear, recognisable "
              "illustrations with simple shapes. Output a single self-contained SVG document only: no "
              "scripts, no external images or fonts, no text labels unless asked.")
    user = (f"Draw this image as SVG with viewBox=\"0 0 {w} {h}\".\n{style}\n\nIMAGE PROMPT: {prompt}")
    data = call_model("model_3", system, user, schemas.SVG)
    svg = sanitize_svg(data["svg"], bw=bw, w=w, h=h)
    name = f"{uuid.uuid4().hex[:12]}.svg"
    (IMAGE_DIR / name).write_text(svg)
    return name


def sanitize_svg(svg: str, bw: bool, w: int, h: int) -> str:
    m = re.search(r"<svg[\s\S]*</svg>", svg)
    if not m:
        raise ModelError("model_3 did not return an SVG")
    svg = m.group(0)
    svg = re.sub(r"<script[\s\S]*?</script>", "", svg, flags=re.I)
    svg = re.sub(r"<foreignObject[\s\S]*?</foreignObject>", "", svg, flags=re.I)
    svg = re.sub(r"\son\w+\s*=\s*(\"[^\"]*\"|'[^']*')", "", svg, flags=re.I)
    svg = re.sub(r"(href\s*=\s*[\"'])\s*(?!#)[^\"']*([\"'])", r"\1#\2", svg, flags=re.I)
    if "xmlns=" not in svg[:300]:
        svg = svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"', 1)
    if "viewBox" not in svg[:500]:
        svg = svg.replace("<svg", f'<svg viewBox="0 0 {w} {h}"', 1)
    if bw:
        # enforce "black-and-white": desaturate everything inside the root element
        open_end = svg.index(">", svg.index("<svg")) + 1
        close = svg.rindex("</svg>")
        svg = (svg[:open_end]
               + '<defs><filter id="sx-bw"><feColorMatrix type="saturate" values="0"/></filter></defs>'
               + '<g filter="url(#sx-bw)">' + svg[open_end:close] + "</g></svg>")
    try:
        ET.fromstring(svg)
    except ET.ParseError as e:
        raise ModelError(f"model_3 returned malformed SVG: {e}") from e
    return svg


# ---------------------------------------------------------------- Process 3

def generate_shot_descriptions(script: str, visual_details: dict) -> list[dict]:
    """P3.1 [model_1 generate]~ : script_2 + visual_details_2 (+ images) -> shot_descriptions_1*"""
    turns = parse_turns(script)
    if not turns:
        raise ValueError("the script has no dialogue turns (expected `NAME: line`)")
    system = ("You are a storyboard artist and director for short vertical news videos. You plan one "
              "shot per dialogue turn.")
    numbered = "\n".join(f"{t['turn']}. {t['speaker']}: {t['dialogue']}" for t in turns)
    bg_names = ", ".join(b["name"] for b in visual_details["backgrounds"]) or "any"
    prompt = (
        f"For each of the {len(turns)} numbered dialogue turns, describe one shot:\n"
        "- turn: the turn number\n- shot_type: e.g. close-up, medium shot, two-shot, wide shot\n"
        "- expression: the speaker's facial expression\n- gesture: hand/body gesture\n"
        "- action: what happens in the frame (including other characters)\n"
        f"- background: which setting, one of: {bg_names}\n\n"
        f"CHARACTER AND SET DESIGN:\n{json.dumps(visual_details, indent=1)}\n\n"
        f"FULL SCRIPT (for context):\n{script}\n\nNUMBERED TURNS:\n{numbered}"
    )
    data = call_model("model_1", system, prompt, schemas.SHOT_DESCRIPTIONS)
    by_turn = {s.get("turn"): s for s in data.get("shots", [])}
    shots = []
    for t in turns:  # one shot per turn, guaranteed in code
        s = by_turn.get(t["turn"], {})
        shots.append({
            "turn": t["turn"], "speaker": t["speaker"], "dialogue": t["dialogue"],
            **{k: str(s.get(k, "")).strip() for k in ("shot_type", "expression", "gesture", "action", "background")},
        })
    return shots


def compose_shot_image_prompts(shots: list[dict], visual_details: dict) -> list[dict]:
    """P3.2 [tool compose] : shot_descriptions_1* (+ visual_details_2) -> shot_image_prompts_1*"""
    chars = {c["name"].upper(): c for c in visual_details["characters"]}
    bgs = {b["name"].lower(): b for b in visual_details["backgrounds"]}
    out = []
    for s in shots:
        c = chars.get(s["speaker"])
        who = (f"{s['speaker'].title()} ({_s(c['appearance'])}; wearing {_s(c['costume'])}; props: {_s(c['props'])})"
               if c else s["speaker"].title())
        others = [o for n, o in chars.items() if n != s["speaker"] and n.lower() in s["action"].lower()]
        if others:
            who += " with " + " and ".join(
                f"{o['name']} ({_s(o['appearance'])}; wearing {_s(o['costume'])})" for o in others)
        bg = bgs.get(s["background"].lower())
        where = f"{bg['name']}: {_s(bg['description'])}" if bg else _s(s["background"])
        out.append({"turn": s["turn"], "prompt": (
            f"{_s(s['shot_type']) or 'Medium shot'} of {who}. Expression: {_s(s['expression'])}. "
            f"Gesture: {_s(s['gesture'])}. Action: {_s(s['action'])}. Setting: {where}. "
            "Black-and-white storyboard illustration.")})
    return out


def compose_storyboard(shots: list[dict], shot_images: dict) -> dict:
    """P3.4 [tool compose] : shot_descriptions_1* + shot_images_1* -> storyboard_1"""
    return {"panels": [{**s, "image": shot_images.get(str(s["turn"]))} for s in shots]}
