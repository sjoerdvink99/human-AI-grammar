"""Synthetic sample datasets with known, built-in bias (so the app works offline).

Run `uv run python -m app.sample_data` to (re)write the CSVs into backend/data/.
"""
from pathlib import Path

import numpy as np
import pandas as pd

DATA_DIR = Path(__file__).resolve().parent.parent / "data"


def hiring(n: int = 3000, seed: int = 7) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    gender = rng.choice(["female", "male"], size=n, p=[0.5, 0.5])
    male = (gender == "male").astype(float)
    age = np.clip(rng.normal(38, 10, n), 21, 65).round()
    education = rng.choice(["highschool", "bachelor", "master", "phd"], size=n, p=[0.3, 0.4, 0.22, 0.08])
    edu_lvl = pd.Series(education).map({"highschool": 0, "bachelor": 1, "master": 2, "phd": 3}).to_numpy()
    # biased: men accumulate more recorded experience (career breaks recorded for women)
    experience = np.clip(0.45 * (age - 21) + 2.0 * male + rng.normal(0, 3, n), 0, None).round(1)
    test_score = np.clip(55 + 7 * edu_lvl + 0.4 * experience + rng.normal(0, 8, n), 0, 100).round(1)
    # biased interviewer rating
    interview = np.clip(5 + 0.04 * (test_score - 60) + 0.9 * male + rng.normal(0, 1.2, n), 0, 10).round(1)
    logit = -6.0 + 0.06 * test_score + 0.35 * interview + 0.05 * experience + 0.9 * male
    hired = np.where(rng.random(n) < 1 / (1 + np.exp(-logit)), "yes", "no")
    return pd.DataFrame(
        {
            "gender": gender,
            "age": age.astype(int),
            "education": education,
            "experience": experience,
            "test_score": test_score,
            "interview_score": interview,
            "hired": hired,
        }
    )


def loans(n: int = 2500, seed: int = 11) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    group = rng.choice(["A", "B"], size=n, p=[0.65, 0.35])
    is_b = (group == "B").astype(float)
    # neighbourhood is a proxy for group
    region = np.where(rng.random(n) < 0.25 + 0.5 * is_b, "south", "north")
    south = (region == "south").astype(float)
    income = np.clip(rng.lognormal(10.8 - 0.25 * south, 0.4, n) / 1000, 8, 400).round(1)
    debt_ratio = np.clip(rng.normal(0.35, 0.12, n), 0.0, 1.0).round(3)
    credit = np.clip(600 + 1.2 * income - 120 * debt_ratio - 25 * south + rng.normal(0, 40, n), 300, 850).round()
    logit = -9 + 0.014 * credit + 0.01 * income - 2.0 * debt_ratio - 0.8 * is_b
    approved = (rng.random(n) < 1 / (1 + np.exp(-logit))).astype(int)
    return pd.DataFrame(
        {
            "group": group,
            "region": region,
            "income_k": income,
            "debt_ratio": debt_ratio,
            "credit_score": credit.astype(int),
            "approved": approved,
        }
    )


SAMPLES = {
    "hiring.csv": "Synthetic hiring data (gender bias, direct and via interview score / experience)",
    "loans.csv": "Synthetic loan approvals (group bias, direct and via region proxy)",
}


def write_samples() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    hiring().to_csv(DATA_DIR / "hiring.csv", index=False)
    loans().to_csv(DATA_DIR / "loans.csv", index=False)


if __name__ == "__main__":
    write_samples()
    print("wrote", list(SAMPLES))
