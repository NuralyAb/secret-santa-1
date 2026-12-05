"""Spec 013-gift-score: final score is computed by the server with fixed weights."""

from dataclasses import dataclass, field

WEIGHTS = {
    "wishlist": 30,
    "profile": 25,
    "budget": 15,
    "no_taboo": 15,
    "size_practicality": 10,
    "presentation": 5,
}
TABOO_CAP = 40

LEVELS = [
    (80, "bullseye", "В яблочко"),
    (60, "good", "Хороший выбор"),
    (40, "risky", "Есть риски"),
    (0, "replace", "Лучше заменить"),
]


@dataclass
class ScoreResult:
    score: int
    level: str
    level_label: str
    weighted: dict[str, float]
    warnings: list[str] = field(default_factory=list)


def clamp01(x: float) -> float:
    return max(0.0, min(1.0, float(x)))


def level_for(score: int) -> tuple[str, str]:
    for threshold, key, label in LEVELS:
        if score >= threshold:
            return key, label
    return LEVELS[-1][1], LEVELS[-1][2]


def total_score(subscores: dict[str, float], budget: float, budget_warnings: list[str] | None = None) -> ScoreResult:
    values = {k: clamp01(subscores.get(k, 0.0)) for k in WEIGHTS if k != "budget"}
    values["budget"] = clamp01(budget)
    weighted = {k: round(values[k] * w, 1) for k, w in WEIGHTS.items()}
    score = round(sum(weighted.values()))
    warnings = list(budget_warnings or [])
    if values["no_taboo"] < 0.5:
        score = min(score, TABOO_CAP)
        warnings.insert(0, 'Похоже, подарок попадает в список "не дарить" получателя.')
    key, label = level_for(score)
    return ScoreResult(score=score, level=key, level_label=label, weighted=weighted, warnings=warnings)
