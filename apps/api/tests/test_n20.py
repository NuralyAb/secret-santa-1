"""Acceptance criteria for N20 living tree (034): counts for every member, never who."""

import json

from app.core.db import SessionLocal, utcnow
from app.models import Assignment, Membership, Rescue
from conftest import login
from test_n14_n16 import make_group_of
from test_n17_n18 import drawn_of


def tree(client, gid, h):
    r = client.get(f"/groups/{gid}/tree", headers=h)
    assert r.status_code == 200
    return r.json()


def test_open_group_counts_playing_members(client):
    g, members = make_group_of(client, 4, "tree-open")
    with SessionLocal() as db:  # one member sits this year out (N16)
        m = db.query(Membership).filter_by(group_id=g["id"]).order_by(Membership.joined_at.desc()).first()
        m.sitting_out = True
        db.commit()
    t = tree(client, g["id"], members[1])
    assert t == {"status": "open", "total": 3, "bought": 0, "wrapped": 0, "received": 0}  # AC 1


def test_bought_wrapped_received_counts(client):
    g, by_id, pairs = drawn_of(client, 4, "tree")
    gid = g["id"]
    santa, other = list(pairs)[:2]
    any_member = by_id[list(by_id)[3]]
    assert tree(client, gid, any_member) == {"status": "drawn", "total": 4, "bought": 0, "wrapped": 0, "received": 0}

    assert client.post(f"/groups/{gid}/status/bought", headers=by_id[santa]).status_code in (200, 204)
    assert tree(client, gid, any_member)["bought"] == 1  # AC 2
    assert client.post(f"/groups/{gid}/status/wrapped", headers=by_id[santa]).status_code == 204
    t = tree(client, gid, any_member)
    assert (t["bought"], t["wrapped"]) == (1, 1)  # AC 2: not counted twice

    assert client.post(f"/groups/{gid}/status/wrapped", headers=by_id[other]).status_code == 204
    t = tree(client, gid, any_member)
    assert (t["bought"], t["wrapped"]) == (2, 2)  # AC 3: wrapped without bought still lights

    receiver = pairs[santa]
    assert client.post(f"/groups/{gid}/status/received", headers=by_id[receiver]).status_code in (200, 204)
    assert tree(client, gid, any_member)["received"] == 1  # AC 4


def test_rescued_pair_uses_backup_marks(client):
    g, by_id, pairs = drawn_of(client, 4, "tree-rescue")
    gid = g["id"]
    santa = list(pairs)[0]
    backup = list(pairs)[1]
    assert client.post(f"/groups/{gid}/status/bought", headers=by_id[santa]).status_code in (200, 204)
    with SessionLocal() as db:
        a = db.query(Assignment).filter_by(group_id=gid, giver_id=santa).one()
        a.orphaned = True
        db.add(Rescue(group_id=gid, assignment_id=a.id, backup_id=backup))
        db.commit()
    assert tree(client, gid, by_id[backup])["bought"] == 0  # AC 5: the old Santa's mark no longer counts
    with SessionLocal() as db:
        db.query(Rescue).filter_by(group_id=gid).one().wrapped_at = utcnow()
        db.commit()
    t = tree(client, gid, by_id[backup])
    assert (t["bought"], t["wrapped"]) == (1, 1)


def test_counts_only_and_members_only(client):
    g, by_id, _ = drawn_of(client, 3, "tree-anon")
    gid = g["id"]
    body = json.dumps(tree(client, gid, by_id[list(by_id)[1]]))
    assert not any(uid in body for uid in by_id)  # AC 6
    names = [m["name"] for m in client.get(f"/groups/{gid}", headers=by_id[list(by_id)[0]]).json()["members"]]
    assert not any(n in body for n in names)

    stranger = login(client, "stranger-tree@example.com")
    assert client.get(f"/groups/{gid}/tree", headers=stranger).status_code in (403, 404)  # AC 7


def test_progress_stays_organizer_only(client):
    g, by_id, _ = drawn_of(client, 3, "tree-prog")
    member = by_id[list(by_id)[1]]
    assert client.get(f"/groups/{g['id']}/progress", headers=member).status_code == 403
