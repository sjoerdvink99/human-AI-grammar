"""Session state: one typed field per design identifier, plus a JSON log per session."""
from __future__ import annotations

import json
import time
import uuid
from dataclasses import dataclass, field, asdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PHOTO_DIR = ROOT / "photos"
SESSION_DIR = ROOT / "sessions"

MAX_TURNS = 2  # participant turns per photograph (design: "two-turn limit")


@dataclass
class Photo:
    id: str
    file: str
    title: str = ""
    year: str = ""

    @property
    def path(self) -> Path:
        return PHOTO_DIR / self.file

    @property
    def url(self) -> str:
        return f"/photos/{self.file}"

    def public(self):
        return {"id": self.id, "title": self.title, "year": self.year, "url": self.url}


def load_photos() -> list[Photo]:
    manifest = PHOTO_DIR / "manifest.json"
    items = json.loads(manifest.read_text())
    return [Photo(**it) for it in items]


@dataclass
class PhotoRound:
    """Everything produced for one photograph (one pass through processes 1-3)."""
    photo_id: str
    gaze_mapping: dict | None = None
    gaze_samples: list[dict] = field(default_factory=list)
    rois: list[dict] = field(default_factory=list)
    heatmap: str | None = None
    summary: str | None = None
    question: str | None = None
    dialogue: list[dict] = field(default_factory=list)  # [{speaker, text, audio?}]
    user_turns: int = 0
    closing: str | None = None
    pending: str | None = None  # last facilitator utterance awaiting an answer
    prompts: dict = field(default_factory=dict)


@dataclass
class Session:
    id: str
    photos: list[Photo]
    index: int = 0
    gaze_mapping: dict | None = None
    rounds: list[PhotoRound] = field(default_factory=list)
    started: float = field(default_factory=time.time)
    finished: bool = False

    @property
    def dir(self) -> Path:
        d = SESSION_DIR / self.id
        d.mkdir(parents=True, exist_ok=True)
        return d

    @property
    def photo(self) -> Photo:
        return self.photos[self.index]

    @property
    def round(self) -> PhotoRound:
        if not self.rounds or self.rounds[-1].photo_id != self.photo.id:
            self.rounds.append(PhotoRound(self.photo.id))
        return self.rounds[-1]

    def save(self):
        data = {
            "id": self.id,
            "started": self.started,
            "photos": [p.public() for p in self.photos],
            "index": self.index,
            "finished": self.finished,
            "rounds": [asdict(r) for r in self.rounds],
        }
        (self.dir / "session.json").write_text(json.dumps(data, indent=2))


SESSIONS: dict[str, Session] = {}


def new_session() -> Session:
    s = Session(id=time.strftime("%Y%m%d-%H%M%S-") + uuid.uuid4().hex[:6], photos=load_photos())
    SESSIONS[s.id] = s
    return s
