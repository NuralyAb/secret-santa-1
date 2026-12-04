"""Spec 012-gift-profile: deterministic scoring, no AI needed."""

from __future__ import annotations

AXES = ["utility", "format", "surprise", "energy", "style", "humor"]

# Single-choice questions: option -> axis deltas
SINGLE: dict[str, dict[str, dict[str, int]]] = {
    "weekend": {
        "plaid": {"energy": -2, "format": -1},
        "mountains": {"energy": 2, "format": 1},
        "concert": {"format": 2, "utility": 1},
        "party": {"energy": 1, "humor": 1},
    },
    "surprise": {
        "love": {"surprise": 2},
        "depends": {},
        "polite": {"surprise": -2},
    },
    "value": {
        "daily": {"utility": -2},
        "keep": {"utility": 2},
    },
    "dream": {
        "gadget": {"style": 2},
        "book_art": {"style": -1, "utility": 1},
        "ticket": {"format": 2, "energy": 1},
        "cozy": {"energy": -2},
    },
    "joke": {
        "love": {"humor": 2},
        "useful": {"humor": 1, "utility": -1},
        "no": {"humor": -2},
    },
    "evening": {
        "alone": {"energy": -1},
        "people": {"energy": 1, "humor": 1},
    },
}

STYLE_TAGS: dict[str, dict[str, int]] = {
    "minimal": {"style": 1},
    "bright": {"humor": 1},
    "vintage": {"style": -1},
    "sport": {"energy": 1},
    "cozy": {"energy": -1},
    "tech": {"style": 1},
    "handmade": {"style": -1, "utility": 1},
}
INTEREST_TAGS = [
    "games", "coffee", "tea", "sport", "music", "cooking", "travel", "plants",
    "anime", "books", "art", "movies", "tech", "fashion", "pets", "photo",
]
TABOO_TAGS = ["cosmetics", "sweets", "alcohol", "souvenirs", "clothes", "candles", "books", "toys"]

MULTI_LIMITS = {"style": (STYLE_TAGS, 3), "interests": (INTEREST_TAGS, 5), "taboo": (TABOO_TAGS, 8)}
TEXT_FIELDS = {"allergies": 200, "memorable": 300}

ARCHETYPES = {
    "practical": "Практик",
    "aesthete": "Эстет",
    "experience": "Искатель впечатлений",
    "cozy": "Хранитель уюта",
    "techie": "Техногик",
    "sentimental": "Сентименталист",
    "adventurer": "Авантюрист",
    "social": "Душа компании",
}

PRIMARY = {
    ("utility", -1): "practical", ("utility", 1): "sentimental",
    ("format", -1): "practical", ("format", 1): "experience",
    ("surprise", -1): "practical", ("surprise", 1): "adventurer",
    ("energy", -1): "cozy", ("energy", 1): "adventurer",
    ("style", -1): "aesthete", ("style", 1): "techie",
    ("humor", -1): "aesthete", ("humor", 1): "social",
}
COMBOS = {
    frozenset({("format", 1), ("energy", 1)}): "adventurer",
    frozenset({("format", 1), ("humor", 1)}): "social",
    frozenset({("energy", -1), ("utility", 1)}): "sentimental",
    frozenset({("energy", -1), ("style", -1)}): "cozy",
    frozenset({("format", 1), ("style", -1)}): "experience",
}


class ProfileError(ValueError):
    pass


def validate(answers: dict) -> dict:
    clean: dict = {}
    for key, value in answers.items():
        if key in SINGLE:
            if value not in SINGLE[key]:
                raise ProfileError(f"Неизвестный ответ {value!r} на вопрос {key!r}")
            clean[key] = value
        elif key in MULTI_LIMITS:
            allowed, limit = MULTI_LIMITS[key]
            if not isinstance(value, list) or any(v not in allowed for v in value):
                raise ProfileError(f"Неизвестные теги в {key!r}")
            clean[key] = list(dict.fromkeys(value))[:limit]
        elif key in TEXT_FIELDS:
            if value is None:
                continue
            if not isinstance(value, str):
                raise ProfileError(f"{key!r} должно быть строкой")
            clean[key] = value.strip()[: TEXT_FIELDS[key]]
        else:
            raise ProfileError(f"Неизвестный вопрос {key!r}")
    return clean


def compute(answers: dict) -> dict:
    clean = validate(answers)
    axes = {a: 0 for a in AXES}
    for key, options in SINGLE.items():
        for axis, d in options.get(clean.get(key), {}).items():
            axes[axis] += d
    for tag in clean.get("style", []):
        for axis, d in STYLE_TAGS[tag].items():
            axes[axis] += d
    axes = {a: max(-2, min(2, v)) for a, v in axes.items()}

    ranked = sorted(AXES, key=lambda a: (-abs(axes[a]), AXES.index(a)))
    signed = [(a, 1 if axes[a] > 0 else -1) for a in ranked if axes[a] != 0]
    if not signed:
        archetype = "practical"
    elif len(signed) >= 2 and frozenset(signed[:2]) in COMBOS:
        archetype = COMBOS[frozenset(signed[:2])]
    else:
        archetype = PRIMARY[signed[0]]

    return {
        "answers": clean,
        "axes": axes,
        "archetype": archetype,
        "archetype_label": ARCHETYPES[archetype],
        "interests": clean.get("interests", []),
        "taboo": clean.get("taboo", []),
    }


QUESTIONS = [
    {"key": "weekend", "type": "single", "options": list(SINGLE["weekend"])},
    {"key": "surprise", "type": "single", "options": list(SINGLE["surprise"])},
    {"key": "value", "type": "single", "options": list(SINGLE["value"])},
    {"key": "dream", "type": "single", "options": list(SINGLE["dream"])},
    {"key": "joke", "type": "single", "options": list(SINGLE["joke"])},
    {"key": "style", "type": "multi", "max": 3, "options": list(STYLE_TAGS)},
    {"key": "interests", "type": "multi", "max": 5, "options": INTEREST_TAGS},
    {"key": "evening", "type": "single", "options": list(SINGLE["evening"])},
    {"key": "taboo", "type": "multi", "max": 8, "options": TABOO_TAGS, "extra_text": "allergies"},
    {"key": "memorable", "type": "text", "max": 300, "optional": True},
]
