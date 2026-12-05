"""Acceptance criteria for N19 live event (033): vote progress for the shared screen."""

import json

from test_n17_n18 import drawn_of, set_group


def test_vote_state_closed_counts_then_majority(client):
    g, by_id, _ = drawn_of(client, 3, "live")
    gid = g["id"]
    users = list(by_id)
    org = by_id[users[0]]
    st = client.get(f"/groups/{gid}/reveal/vote", headers=org).json()
    assert st == {"open": False, "yes": 0, "no": 0, "total": 3, "needed": 2, "revealed": False}  # AC 6

    set_group(gid, reveal_vote_open=True)
    assert client.post(f"/groups/{gid}/reveal/vote", json={"vote": True}, headers=by_id[users[1]]).status_code == 200
    assert client.post(f"/groups/{gid}/reveal/vote", json={"vote": False}, headers=by_id[users[2]]).status_code == 200
    st = client.get(f"/groups/{gid}/reveal/vote", headers=by_id[users[2]]).json()  # any member
    assert (st["open"], st["yes"], st["no"], st["revealed"]) == (True, 1, 1, False)
    # AC 5: counts only
    body = json.dumps(st)
    assert not any(uid in body for uid in users)

    assert client.post(f"/groups/{gid}/reveal/vote", json={"vote": True}, headers=org).status_code == 200
    st = client.get(f"/groups/{gid}/reveal/vote", headers=org).json()
    assert (st["yes"], st["revealed"]) == (2, True)


def test_vote_state_members_only(client):
    from conftest import login

    g, _, _ = drawn_of(client, 3, "live2")
    stranger = login(client, "stranger-live@example.com")
    assert client.get(f"/groups/{g['id']}/reveal/vote", headers=stranger).status_code in (403, 404)
