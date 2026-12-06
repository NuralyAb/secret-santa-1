"""Specs 011-budget, 012-gift-profile, 013-gift-score: pure functions."""

import pytest

from app.services import profile as gp
from app.services.budget import budget_subscore
from app.services.catalog import fallback_ideas
from app.services.gift_score import TABOO_CAP, total_score


@pytest.mark.parametrize(
    "price,expected",
    [(5000, 1.0), (7500, 1.0), (10000, 1.0), (11000, 0.5), (12000, 0.5), (12001, 0.0),
     (4500, 0.5), (4000, 0.5), (3999, 0.0)],
)
def test_budget_subscore_branches(price, expected):
    assert budget_subscore(price, 5000, 10000).subscore == expected


def test_budget_unknown_price():
    r = budget_subscore(None, 5000, 10000)
    assert r.subscore == 0.5 and not r.price_known and r.warnings


def test_budget_far_over_warns():
    assert budget_subscore(16000, 5000, 10000).warnings


def test_total_score_weights_and_levels():
    perfect = {"wishlist": 1, "profile": 1, "no_taboo": 1, "size_practicality": 1, "presentation": 1}
    r = total_score(perfect, 1.0)
    assert r.score == 100 and r.level == "bullseye"
    zero = {k: 0 for k in perfect}
    assert total_score(zero, 0.0).level == "replace"
    mid = {"wishlist": 0.5, "profile": 0.8, "no_taboo": 1, "size_practicality": 0.5, "presentation": 0.4}
    r = total_score(mid, 0.5)
    assert r.score == round(15 + 20 + 7.5 + 15 + 5 + 2)


def test_taboo_caps_score():
    s = {"wishlist": 1, "profile": 1, "no_taboo": 0, "size_practicality": 1, "presentation": 1}
    r = total_score(s, 1.0)
    assert r.score <= TABOO_CAP and r.warnings


ANSWERS = {"weekend": "plaid", "surprise": "polite", "value": "keep", "dream": "cozy", "joke": "no",
           "style": ["cozy", "handmade"], "interests": ["tea", "books"], "evening": "alone", "taboo": ["sweets"],
           "allergies": "орехи"}


def test_profile_is_deterministic():
    a, b = gp.compute(ANSWERS), gp.compute(dict(ANSWERS))
    assert a == b
    assert a["archetype"] in gp.ARCHETYPES
    assert a["axes"]["energy"] == -2
    assert a["taboo"] == ["sweets"]


def test_profile_rejects_unknown():
    with pytest.raises(gp.ProfileError):
        gp.compute({"weekend": "moon"})
    with pytest.raises(gp.ProfileError):
        gp.compute({"unknown": "x"})


def test_profile_api_and_santa_visibility(client, drawn_group):
    g, members = drawn_group
    me = members[1]
    assert client.put("/me/gift-profile", json={"answers": {"weekend": "moon"}}, headers=me).status_code == 422
    r = client.put("/me/gift-profile", json={"answers": ANSWERS}, headers=me)
    assert r.status_code == 200
    me_id = client.get("/me", headers=me).json()["id"]
    santa = next(h for h in members if client.get(f"/groups/{g['id']}/my-recipient", headers=h).json()["user_id"] == me_id)
    card = client.get(f"/groups/{g['id']}/my-recipient", headers=santa).json()["gift_profile"]
    assert card["archetype"] == r.json()["archetype"]
    client.put("/me/gift-profile", json={"answers": ANSWERS, "visible_to_santa": False}, headers=me)
    assert client.get(f"/groups/{g['id']}/my-recipient", headers=santa).json()["gift_profile"] is None


def test_preview_before_signup(client):
    r = client.post("/profile/preview", json={"answers": ANSWERS})
    assert r.status_code == 200 and r.json()["archetype_label"]


@pytest.mark.parametrize("arch", list(gp.ARCHETYPES))
def test_catalog_ideas_fit_budget(arch):
    ideas = fallback_ideas(arch, 5000, 10000)
    assert len(ideas) == 5 and all(5000 <= i["price"] <= 10000 for i in ideas)


def test_production_refuses_dev_jwt_secret():
    from app.core.config import DEV_JWT_SECRET, Settings, production_errors

    local = Settings(public_web_url="http://localhost:5173", jwt_secret=DEV_JWT_SECRET)
    assert production_errors(local) == []

    prod = {"public_web_url": "https://santa.example.com"}
    assert production_errors(Settings(**prod, jwt_secret=DEV_JWT_SECRET))
    assert production_errors(Settings(**prod, jwt_secret="short"))
    assert production_errors(Settings(**prod, jwt_secret="x" * 32)) == []

    # forgot PUBLIC_WEB_URL, but runs on Postgres: still production
    pg = Settings(database_url="postgresql+psycopg://u:p@db/santa", jwt_secret=DEV_JWT_SECRET)
    assert production_errors(pg)


def test_link_title_entities_are_decoded():
    from app.integrations.linkpreview import parse_html

    page = '<script type="application/ld+json">{"@type":"Product","name":"iPhone 15 NanoSIM&#43;eSIM"}</script>'
    assert parse_html(page, "https://kaspi.kz/p/1")["title"] == "iPhone 15 NanoSIM+eSIM"
