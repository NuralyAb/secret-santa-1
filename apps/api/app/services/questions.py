"""N3: quick questions a Santa can ask in one tap. Labels in ru / en / kk."""

from __future__ import annotations

Q = {
    "size_clothes": {
        "ru": ("Какой у тебя размер одежды?", {"xs": "XS", "s": "S", "m": "M", "l": "L", "xl": "XL", "xxl": "XXL"}),
        "en": ("What is your clothing size?", {"xs": "XS", "s": "S", "m": "M", "l": "L", "xl": "XL", "xxl": "XXL"}),
        "kk": ("Киім өлшемің қандай?", {"xs": "XS", "s": "S", "m": "M", "l": "L", "xl": "XL", "xxl": "XXL"}),
    },
    "tea_coffee": {
        "ru": ("Чай или кофе?", {"tea": "Чай", "coffee": "Кофе", "both": "И то и другое", "none": "Ни то ни другое"}),
        "en": ("Tea or coffee?", {"tea": "Tea", "coffee": "Coffee", "both": "Both", "none": "Neither"}),
        "kk": ("Шай ма, кофе ме?", {"tea": "Шай", "coffee": "Кофе", "both": "Екеуі де", "none": "Ешқайсысы"}),
    },
    "allergy": {
        "ru": ("Есть аллергия на что-нибудь?", {"no": "Нет", "food": "На еду", "cosmetics": "На косметику", "animals": "На животных"}),
        "en": ("Any allergies?", {"no": "No", "food": "Food", "cosmetics": "Cosmetics", "animals": "Animals"}),
        "kk": ("Бір нәрсеге аллергияң бар ма?", {"no": "Жоқ", "food": "Тағамға", "cosmetics": "Косметикаға", "animals": "Жануарларға"}),
    },
    "sweet": {
        "ru": ("Любишь сладкое?", {"yes": "Очень", "some": "Немного", "no": "Не ем"}),
        "en": ("Do you like sweets?", {"yes": "A lot", "some": "A little", "no": "I don't eat sweets"}),
        "kk": ("Тәтті жақсы көресің бе?", {"yes": "Өте", "some": "Аздап", "no": "Жемеймін"}),
    },
    "useful_fun": {
        "ru": ("Подарок лучше полезный или для настроения?", {"useful": "Полезный", "fun": "Для настроения", "any": "Без разницы"}),
        "en": ("Useful gift or a fun one?", {"useful": "Useful", "fun": "Fun", "any": "Either"}),
        "kk": ("Сыйлық пайдалы болсын ба, көңіл үшін бе?", {"useful": "Пайдалы", "fun": "Көңіл үшін", "any": "Бәрібір"}),
    },
    "color": {
        "ru": ("Какие цвета любишь?", {"dark": "Темные", "light": "Светлые", "bright": "Яркие", "neutral": "Нейтральные"}),
        "en": ("Which colors do you like?", {"dark": "Dark", "light": "Light", "bright": "Bright", "neutral": "Neutral"}),
        "kk": ("Қандай түстерді ұнатасың?", {"dark": "Қара түстер", "light": "Ашық", "bright": "Жарқын", "neutral": "Бейтарап"}),
    },
    "home_out": {
        "ru": ("Больше любишь быть дома или выбираться куда-то?", {"home": "Дома", "out": "Выбираться", "both": "По-разному"}),
        "en": ("Home or going out?", {"home": "Home", "out": "Going out", "both": "Depends"}),
        "kk": ("Үйде болғанды ұнатасың ба, әлде сыртқа шыққанды ма?", {"home": "Үйде", "out": "Сыртта", "both": "Әртүрлі"}),
    },
    "has_already": {
        "ru": ("Есть вещь, которой у тебя уже слишком много?", {"mugs": "Кружки", "candles": "Свечи", "socks": "Носки", "notebooks": "Блокноты"}),
        "en": ("Something you already have too much of?", {"mugs": "Mugs", "candles": "Candles", "socks": "Socks", "notebooks": "Notebooks"}),
        "kk": ("Саған тым көп болып кеткен зат бар ма?", {"mugs": "Кеселер", "candles": "Шамдар", "socks": "Шұлықтар", "notebooks": "Дәптерлер"}),
    },
}

FREE_TEXT = "other"
OTHER_LABEL = {"ru": "Свой ответ", "en": "My own answer", "kk": "Өз жауабым"}


def _lang(locale: str) -> str:
    return locale if locale in ("ru", "en", "kk") else "ru"


def catalog(locale: str) -> list[dict]:
    lang = _lang(locale)
    return [{"key": k, "text": v[lang][0], "options": [{"key": o, "label": label} for o, label in v[lang][1].items()]}
            for k, v in Q.items()]


def text(key: str, locale: str) -> str:
    return Q[key][_lang(locale)][0]


def label(key: str, option: str, locale: str) -> str | None:
    return Q[key][_lang(locale)][1].get(option)
