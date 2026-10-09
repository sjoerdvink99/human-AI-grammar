"""FastAPI app: tool_2, the gaze-processing and dialogue-control program.

Endpoints are named after the design's transformations; see README "Design → code".
"""
from __future__ import annotations

import time
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import dialogue as dlg
from . import gaze, llm, tts
from .session import MAX_TURNS, PHOTO_DIR, ROOT, SESSION_DIR, SESSIONS, Session, new_session

app = FastAPI(title="System X — gaze-guided reminiscence")
SESSION_DIR.mkdir(exist_ok=True)


def _get(sid: str) -> Session:
    s = SESSIONS.get(sid)
    if not s:
        raise HTTPException(404, "unknown session")
    return s


def _speak(s: Session, text: str, name: str) -> str | None:
    """model_2 translate: text -> audio. Returns a URL, or None (browser speaks instead)."""
    out = s.dir / f"{name}-{int(time.time() * 1000)}.wav"
    return f"/sessions/{s.id}/{out.name}" if tts.synthesize(text, out) else None


def _generate(s: Session, key: str, record: dlg.PromptRecord, require_question):
    s.round.prompts[key] = record.to_dict()
    try:
        return dlg.generate(record, require_question=require_question)
    except (llm.LLMError, dlg.GenerationError) as e:
        raise HTTPException(502, f"model_1 failed: {e}")


# ---------------- session ----------------

@app.post("/api/session")
def start_session():
    s = new_session()
    if not s.photos:
        raise HTTPException(500, "photos/manifest.json is empty")
    return {"id": s.id, "photos": [p.public() for p in s.photos], "index": s.index, "max_turns": MAX_TURNS}


# ---------------- Process 1: visual exploration and attention detection ----------------

class CalibrationIn(BaseModel):
    samples: list[dict]  # calibration_samples: [{t, eye_x, eye_y, target_x, target_y}]


@app.post("/api/session/{sid}/calibration")
def calibrate(sid: str, body: CalibrationIn):
    """[tool_1 train] calibration_samples -> gaze_mapping"""
    s = _get(sid)
    try:
        m = gaze.train_mapping(body.samples)
    except (ValueError, KeyError) as e:
        raise HTTPException(400, str(e))
    s.gaze_mapping = m.to_dict()
    s.round.gaze_mapping = s.gaze_mapping
    return {"gaze_mapping": s.gaze_mapping}


@app.post("/api/session/{sid}/select")
def select_photo(sid: str):
    """[tool_2 select] photos + gaze_mapping -> photo"""
    s = _get(sid)
    if s.gaze_mapping is None:
        raise HTTPException(409, "calibrate first")
    return {"index": s.index, "photo": s.photo.public()}


class GazeIn(BaseModel):
    samples: list[dict]  # gaze_samples: [{t, x, y}] normalized to the photo box


@app.post("/api/session/{sid}/attention")
def attention(sid: str, body: GazeIn):
    """[tool_2 extract] gaze_samples -> rois; [tool_2 translate] -> heatmap"""
    s = _get(sid)
    r = s.round
    r.gaze_samples = body.samples
    rois = gaze.extract_rois(body.samples)
    r.rois = [roi.__dict__ for roi in rois]
    out = s.dir / f"heatmap-{s.index}-{s.photo.id}.png"
    gaze.render_heatmap(s.photo.path, body.samples, rois, out)
    r.heatmap = str(out)
    s.save()
    return {"rois": r.rois, "heatmap": f"/sessions/{s.id}/{out.name}", "n_samples": len(body.samples)}


# ---------------- Process 2: gaze-guided reminiscence conversation ----------------

def _need_heatmap(s: Session) -> Path:
    if not s.round.heatmap:
        raise HTTPException(409, "no heatmap yet for this photo")
    return Path(s.round.heatmap)


@app.post("/api/session/{sid}/summary")
def summary(sid: str):
    """[tool_2 compose] -> summary_prompt; [model_1 generate]~ -> summary; [model_2 translate] -> summary_audio"""
    s = _get(sid)
    rec = dlg.compose_summary_prompt(s.photo.path, _need_heatmap(s))
    text = _generate(s, "summary_prompt", rec, require_question=False)
    s.round.summary = text
    s.save()
    return {"text": text, "audio": _speak(s, text, "summary")}


@app.post("/api/session/{sid}/question")
def question(sid: str):
    """[tool_2 compose] -> question_prompt; [model_1 generate]~ -> question; [model_2 translate] -> question_audio"""
    s = _get(sid)
    rec = dlg.compose_question_prompt(s.photo.path, _need_heatmap(s))
    text = _generate(s, "question_prompt", rec, require_question=True)
    s.round.question = text
    s.round.pending = text  # what the participant is answering
    s.save()
    return {"text": text, "audio": _speak(s, text, "question")}


@app.post("/api/session/{sid}/answer")
async def answer(sid: str, transcript: str = Form(...), audio: UploadFile | None = File(None)):
    """user_speech + [model_3 translate] -> user_text (transcribed client-side);
    [tool_2 compose] -> dialogue"""
    s = _get(sid)
    r = s.round
    if r.user_turns >= MAX_TURNS:
        raise HTTPException(409, "turn limit reached for this photo")
    audio_url = None
    if audio is not None:
        data = await audio.read()
        if data:
            ext = (audio.filename or "speech.webm").rsplit(".", 1)[-1][:5]
            p = s.dir / f"user_speech-{s.index}-{r.user_turns + 1}.{ext}"
            p.write_bytes(data)
            audio_url = f"/sessions/{s.id}/{p.name}"
    asked = r.pending
    if asked:
        r.dialogue.append({"speaker": "Facilitator", "text": asked})
        r.pending = None
    r.dialogue.append({"speaker": "Participant", "text": transcript.strip() or "(no answer)", "audio": audio_url})
    r.user_turns += 1
    s.save()
    return {"dialogue": r.dialogue, "turns_left": MAX_TURNS - r.user_turns}


@app.post("/api/session/{sid}/followup")
def followup(sid: str):
    """[tool_2 compose] -> followup_prompt; [model_1 generate]~ -> reply; [model_2 translate] -> reply_audio"""
    s = _get(sid)
    r = s.round
    if not r.dialogue:
        raise HTTPException(409, "no dialogue yet")
    rec = dlg.compose_followup_prompt(_turns(r.dialogue), s.photo.path, _need_heatmap(s))
    text = _generate(s, f"followup_prompt_{r.user_turns}", rec, require_question=True)
    r.pending = text
    s.save()
    return {"text": text, "audio": _speak(s, text, "reply")}


def _turns(d):
    return [{"speaker": t["speaker"], "text": t["text"]} for t in d]


# ---------------- Process 3: conclude and advance ----------------

@app.post("/api/session/{sid}/closing")
def closing(sid: str):
    """[tool_2 compose] -> closing_prompt; [model_1 generate]~ -> closing; [model_2 translate] -> closing_audio"""
    s = _get(sid)
    r = s.round
    rec = dlg.compose_closing_prompt(_turns(r.dialogue), s.photo.path)
    text = _generate(s, "closing_prompt", rec, require_question=False)
    r.closing = text
    s.save()
    return {"text": text, "audio": _speak(s, text, "closing")}


@app.post("/api/session/{sid}/advance")
def advance(sid: str):
    """[tool_2 select] photos -> next_photo (predetermined order), then back to process 1"""
    s = _get(sid)
    if s.index + 1 >= len(s.photos):
        s.finished = True
        s.save()
        return {"finished": True}
    s.index += 1
    s.save()
    return {"finished": False, "index": s.index, "next_photo": s.photo.public()}


@app.get("/api/session/{sid}")
def get_session(sid: str):
    s = _get(sid)
    s.save()
    return FileResponse(s.dir / "session.json")


app.mount("/photos", StaticFiles(directory=PHOTO_DIR), name="photos")
app.mount("/sessions", StaticFiles(directory=SESSION_DIR), name="sessions")
app.mount("/", StaticFiles(directory=ROOT / "web", html=True), name="web")
