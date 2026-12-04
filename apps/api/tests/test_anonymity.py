"""Spec 005-anonymity: the attacker test.

After the draw, every member (organizer included) calls every GET route for the
group. No response may contain the id or name of that member's own Santa.
"""

import json

from app.main import app

FORBIDDEN_FIELDS = {"giver_id", "assignment_id", "sender_user_id"}
# Fields that legitimately list every member of the group, not pairs.
MEMBER_LISTS = {"members", "families", "pairs", "no_wishlist", "no_profile"}


def strip_member_lists(obj):
    if isinstance(obj, dict):
        return {k: strip_member_lists(v) for k, v in obj.items() if k not in MEMBER_LISTS}
    if isinstance(obj, list):
        return [strip_member_lists(v) for v in obj]
    return obj


def group_get_routes(group_id: str) -> list[str]:
    """All GET paths from the OpenAPI schema that need only the group id."""
    paths = []
    for path, ops in app.openapi()["paths"].items():
        if "get" not in ops or "{group_id}" not in path:
            continue
        if "{" in path.replace("{group_id}", ""):
            continue  # needs another id; covered by targeted tests
        paths.append(path.replace("{group_id}", group_id))
    return paths


def test_nobody_learns_their_santa(client, drawn_group):
    g, members = drawn_group
    gid = g["id"]
    me_ids = [client.get("/me", headers=h).json()["id"] for h in members]
    names = {m["user_id"]: m["name"] for m in client.get(f"/groups/{gid}", headers=members[0]).json()["members"]}
    santa_of = {}
    for h, uid in zip(members, me_ids):
        rec = client.get(f"/groups/{gid}/my-recipient", headers=h).json()["user_id"]
        santa_of[rec] = uid

    # messages and statuses so chat and progress have data
    for h in members:
        client.post(f"/groups/{gid}/chat/recipient", json={"body": "Привет от Санты"}, headers=h)
        client.post(f"/groups/{gid}/chat/santa", json={"body": "Спасибо"}, headers=h)
        client.post(f"/groups/{gid}/status/bought", headers=h)

    routes = group_get_routes(gid)
    assert len(routes) >= 6, routes
    routes += [f"/groups/{gid}/chat/santa", f"/groups/{gid}/chat/recipient"]
    checked = 0
    for h, uid in zip(members, me_ids):
        santa = santa_of[uid]
        santa_name = names[santa]
        for path in routes:
            r = client.get(path, headers=h)
            if r.status_code != 200:
                continue
            payload = strip_member_lists(r.json())
            dumped = json.dumps(payload, ensure_ascii=False)
            assert santa not in dumped, f"{path} leaks santa id to {uid}"
            for field in FORBIDDEN_FIELDS:
                assert f'"{field}"' not in dumped, f"{path} exposes {field}"
            if path.endswith("/chat/santa"):
                assert santa_name not in dumped
            checked += 1
    assert checked > 20


def test_progress_is_numbers_only(client, drawn_group):
    g, members = drawn_group
    p = client.get(f"/groups/{g['id']}/progress", headers=members[0]).json()
    assert set(p) == {"total", "bought", "received"}
    assert all(isinstance(v, int) for v in p.values())


def test_reveal_forbidden_before_vote(client, drawn_group):
    g, members = drawn_group
    assert client.get(f"/groups/{g['id']}/reveal", headers=members[0]).status_code == 403
    # vote cannot start before gift day
    assert client.post(f"/groups/{g['id']}/reveal/vote-start", headers=members[0]).status_code == 409


def test_other_group_member_cannot_read_chat(client, drawn_group):
    from conftest import login

    g, _ = drawn_group
    stranger = login(client, "stranger@example.com")
    assert client.get(f"/groups/{g['id']}/chat/santa", headers=stranger).status_code == 404
    assert client.get(f"/groups/{g['id']}/my-recipient", headers=stranger).status_code == 404
