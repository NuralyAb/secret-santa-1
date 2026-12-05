"""Acceptance criteria for N14 backup Santa (028), N15 leave after draw (029), N16 sit out (030)."""

import json
import random
from datetime import timedelta

from conftest import login, make_group
from test_anonymity import group_get_routes, strip_member_lists

from app.services import care
from app.core.db import SessionLocal, utcnow
from app.services.draw import DrawInput, plan_leave
from app.models import Assignment, Exclusion, Group, Membership, Message, NotificationLog, Rescue, User


# ---------- helpers ----------

def ids_of(client, members):
    ids = [client.get("/me", headers=h).json()["id"] for h in members]
    return ids, dict(zip(ids, members))


def pair_map(gid):
    with SessionLocal() as db:
        return {a.giver_id: a.receiver_id for a in db.query(Assignment).filter_by(group_id=gid).all()}


def set_gift_in(gid, hours):
    with SessionLocal() as db:
        db.get(Group, gid).gift_at = utcnow() + timedelta(hours=hours)
        db.commit()


def insights(client, gid, org):
    r = client.get(f"/groups/{gid}/insights", headers=org)
    assert r.status_code == 200, r.text
    return r.json()


def crawl(client, gid, headers, forbidden: list[str]):
    """Every GET route for this member: none may contain the forbidden ids outside member lists.
    The member's own receiver (my-recipient) may legitimately be that person, so it is skipped."""
    routes = group_get_routes(gid) + [f"/groups/{gid}/chat/santa", f"/groups/{gid}/chat/recipient"]
    for path in routes:
        if path.endswith("/my-recipient"):
            continue
        r = client.get(path, headers=headers)
        if r.status_code != 200:
            continue
        dumped = json.dumps(strip_member_lists(r.json()), ensure_ascii=False)
        for f in forbidden:
            assert f not in dumped, f"{path} leaks {f}"


def make_group_of(client, n, prefix="m"):
    org = login(client, f"{prefix}org@example.com")
    g = make_group(client, org)
    members = [org]
    for i in range(n - 1):
        h = login(client, f"{prefix}{i}@example.com")
        assert client.post(f"/invites/{g['invite']['code']}/join", headers=h).status_code == 200
        members.append(h)
    return g, members


# ---------- N14 backup Santa ----------

def test_give_up_puts_pair_at_risk(client, drawn_group):
    g, members = drawn_group
    gid, org = g["id"], members[0]
    h = members[1]
    client.post(f"/groups/{gid}/status/bought", headers=h)
    r = client.post(f"/groups/{gid}/status/give-up", headers=h)
    assert r.status_code == 200 and "запасного" in r.json()["message"]
    assert insights(client, gid, org)["at_risk"] == 1
    assert client.get(f"/groups/{gid}/my-recipient", headers=h).json()["bought"] is False


def test_late_pairs_are_at_risk_within_48_hours(client, drawn_group):
    g, members = drawn_group
    gid, org = g["id"], members[0]
    assert insights(client, gid, org)["at_risk"] == 0
    set_gift_in(gid, 24)
    for h in members[:2]:
        client.post(f"/groups/{gid}/status/bought", headers=h)
    assert insights(client, gid, org)["at_risk"] == 4


def _setup_rescue(client, drawn_group, give_up=2, backups=3):
    g, members = drawn_group
    gid = g["id"]
    ids, by_id = ids_of(client, members)
    quitters = ids[1:1 + give_up]
    for uid in quitters:
        assert client.post(f"/groups/{gid}/status/give-up", headers=by_id[uid]).status_code == 200
    helpers = [u for u in ids if u not in quitters][:backups]
    for uid in helpers:
        assert client.put(f"/groups/{gid}/backup", json={"on": True}, headers=by_id[uid]).status_code == 200
    return gid, ids, by_id, quitters, helpers


def test_rescue_property_distinct_backups_respect_rules(client, drawn_group):
    gid, ids, by_id, quitters, helpers = _setup_rescue(client, drawn_group)
    pairs = pair_map(gid)
    with SessionLocal() as db:  # an exclusion between a backup and one receiver at risk
        db.add(Exclusion(group_id=gid, user_a=helpers[0], user_b=pairs[quitters[0]]))
        db.commit()
    for seed in range(200):
        with SessionLocal() as db:
            db.query(Rescue).delete()
            db.query(Assignment).filter_by(group_id=gid).update({"rescued_at": None})
            db.commit()
            g = db.get(Group, gid)
            rescued, unrescued = care.run_rescue(db, g, random.Random(seed))
            db.commit()
            rows = db.query(Rescue).all()
            inp = care.draw_input(db, g, with_previous=False)
            used = [r.backup_id for r in rows]
            assert rescued == len(rows) == 2 and unrescued == 0
            # distinct backups whenever the rules allow it; a random draw can leave both pairs one shared option
            options = [[b for b in care.backups(db, g)
                        if b not in (a.receiver_id, a.giver_id) and inp.allowed(b, a.receiver_id)]
                       for a in (db.get(Assignment, r.assignment_id) for r in rows)]
            distinct_possible = any(x != y for x in options[0] for y in options[1])
            assert len(set(used)) == (2 if distinct_possible else 1)
            for r in rows:
                a = db.get(Assignment, r.assignment_id)
                assert r.backup_id not in (a.receiver_id, a.giver_id)
                assert inp.allowed(r.backup_id, a.receiver_id)


def test_one_backup_takes_three_pairs(client, drawn_group):
    g, members = drawn_group
    gid = g["id"]
    ids, by_id = ids_of(client, members)
    pairs = pair_map(gid)
    fine = ids[0]
    quitters = [gv for gv, r in pairs.items() if fine not in (gv, r)][:3]
    for q in quitters:
        client.post(f"/groups/{gid}/status/give-up", headers=by_id[q])
    client.put(f"/groups/{gid}/backup", json={"on": True}, headers=by_id[fine])
    r = client.post(f"/groups/{gid}/rescue", headers=drawn_group[1][0])
    assert r.json() == {"rescued": 3, "unrescued": 0}
    assert len(client.get(f"/groups/{gid}/my-rescues", headers=by_id[fine]).json()) == 3


def test_no_backups_rescues_nothing(client, drawn_group):
    gid, ids, by_id, quitters, helpers = _setup_rescue(client, drawn_group, give_up=2, backups=0)
    before = pair_map(gid)
    r = client.post(f"/groups/{gid}/rescue", headers=drawn_group[1][0])
    assert r.json() == {"rescued": 0, "unrescued": 2}
    assert pair_map(gid) == before


def test_rescue_permissions_and_timing(client, drawn_group):
    g, members = drawn_group
    gid = g["id"]
    assert client.post(f"/groups/{gid}/rescue", headers=members[1]).status_code == 403
    set_gift_in(gid, -1)
    assert client.post(f"/groups/{gid}/rescue", headers=members[0]).status_code == 409
    org = login(client, "solo@example.com")
    open_g = make_group(client, org)
    assert client.post(f"/groups/{open_g['id']}/rescue", headers=org).status_code == 409


def test_old_santa_loses_the_pair_and_backup_takes_over(client, drawn_group):
    gid, ids, by_id, quitters, helpers = _setup_rescue(client, drawn_group, give_up=1, backups=3)
    org = drawn_group[1][0]
    old = quitters[0]
    receiver = pair_map(gid)[old]
    rname = client.get(f"/groups/{gid}", headers=org).json()["members"]
    rname = next(m["name"] for m in rname if m["user_id"] == receiver)
    assert client.post(f"/groups/{gid}/rescue", headers=org).json()["rescued"] == 1

    r = client.get(f"/groups/{gid}/my-recipient", headers=by_id[old])
    assert r.status_code == 409 and r.json()["detail"]["code"] == "rescued"
    assert rname not in r.text and receiver not in r.text
    assert client.get(f"/groups/{gid}/chat/recipient", headers=by_id[old]).status_code == 403
    assert client.post(f"/groups/{gid}/status/give-up", headers=by_id[old]).status_code == 409

    with SessionLocal() as db:
        backup = db.query(Rescue).one().backup_id
    cards = client.get(f"/groups/{gid}/my-rescues", headers=by_id[backup]).json()
    assert cards[0]["name"] == rname
    # backup marks the rescue, progress counts it once
    rid = cards[0]["rescue_id"]
    assert client.post(f"/groups/{gid}/status/bought?rescue_id={rid}", headers=by_id[backup]).status_code == 204
    assert client.post(f"/groups/{gid}/status/wrapped?rescue_id={rid}", headers=by_id[backup]).status_code == 204
    p = client.get(f"/groups/{gid}/progress", headers=org).json()
    assert p["total"] == 6 and p["bought"] == 1
    # someone else cannot use that rescue id
    other = next(u for u in ids if u not in (backup,))
    assert client.post(f"/groups/{gid}/status/bought?rescue_id={rid}", headers=by_id[other]).status_code == 404

    # attacker: backup, organizer and receiver never see the old Santa outside member lists
    for uid in (backup, ids[0], receiver):
        crawl(client, gid, by_id[uid], [old])
    with SessionLocal() as db:
        old_name = db.get(User, old).name
        for n in db.query(NotificationLog).filter(NotificationLog.kind == "backup_needed").all():
            assert old_name not in n.text and old not in n.text

    # repeated rescue changes nothing
    with SessionLocal() as db:
        before = [(r.assignment_id, r.backup_id) for r in db.query(Rescue).all()]
    assert client.post(f"/groups/{gid}/rescue", headers=org).json() == {"rescued": 0, "unrescued": 0}
    with SessionLocal() as db:
        assert [(r.assignment_id, r.backup_id) for r in db.query(Rescue).all()] == before

    # reveal: the backup is the giver on that edge, the old Santa is no giver at all
    with SessionLocal() as db:
        g = db.get(Group, gid)
        g.status = "revealed"
        db.commit()
    edges = client.get(f"/groups/{gid}/reveal", headers=org).json()
    edge = next(e for e in edges if e["receiver"]["user_id"] == receiver)
    assert edge["giver"]["user_id"] == backup and edge["backup"] is True
    assert old not in [e["giver"]["user_id"] for e in edges]
    feed = client.get(f"/groups/{gid}/feed", headers=org).json()
    assert old not in [i["giver"]["user_id"] for i in feed["items"]] and old not in [i["key"] for i in feed["items"]]
    item = next(i for i in feed["items"] if i["receiver"]["user_id"] == receiver)
    assert client.post(f"/groups/{gid}/feed/{item['key']}/reactions/heart", headers=org).status_code == 204
    assert client.put(f"/groups/{gid}/feed/best", json={"giver_id": item["key"]}, headers=by_id[backup]).status_code == 422


def test_bought_before_rescue_takes_pair_out_of_risk(client, drawn_group):
    gid, ids, by_id, quitters, helpers = _setup_rescue(client, drawn_group, give_up=1, backups=2)
    client.post(f"/groups/{gid}/status/bought", headers=by_id[quitters[0]])
    assert insights(client, gid, drawn_group[1][0])["at_risk"] == 0


def test_alert_organizer_once(client, drawn_group):
    gid, ids, by_id, quitters, helpers = _setup_rescue(client, drawn_group, give_up=1, backups=0)
    set_gift_in(gid, 30)
    with SessionLocal() as db:
        assert care.alert_at_risk(db) == 1
        assert care.alert_at_risk(db) == 0


# ---------- N15 leave after draw ----------

def _random_case(rng: random.Random):
    n = rng.randint(4, 9)
    people = [f"u{i}" for i in range(n)]
    fams = {p: rng.choice([None, None, "a", "b"]) for p in people}
    excl = [tuple(rng.sample(people, 2)) for _ in range(rng.randint(0, 3))]
    inp = DrawInput(participants=people, exclusions=excl, families=fams)
    from app.services.draw import DrawImpossible, draw

    try:
        pairs = draw(inp, rng)
    except DrawImpossible:
        return None
    return people, inp, pairs


def test_leave_plan_property_500():
    rng = random.Random(7)
    done = 0
    while done < 500:
        case = _random_case(rng)
        if case is None:
            continue
        people, inp, pairs = case
        leaver = rng.choice(people)
        movable = {p for p in people if rng.random() < 0.7}
        plan = plan_leave(pairs, leaver, movable, inp.allowed, rng)
        result = {g: r for g, r in pairs.items() if g != leaver and r != leaver}
        for g in plan.reassigned:
            result.pop(g, None)
        result.update(plan.new_pairs)
        if plan.kind == "orphan":
            result[plan.giver_of_leaver] = plan.receiver_of_leaver  # placeholder, at risk
        rest = [p for p in people if p != leaver]
        assert sorted(result) == sorted(rest)
        assert sorted(result.values()) == sorted(rest)
        for g, r in result.items():
            if plan.kind == "orphan" and g == plan.giver_of_leaver:
                continue  # placeholder row of an orphaned receiver, nobody gives through it
            assert g != r
            assert inp.allowed(g, r)
        # pairs that could not move did not move
        for g in people:
            if g not in movable and g not in (leaver, plan.giver_of_leaver):
                assert result[g] == pairs[g]
        if plan.kind == "shuffle":
            for g in plan.reassigned:
                assert result[g] != pairs[g]  # AC 3: nobody keeps their old receiver
        done += 1


def test_leave_after_draw_mends_pairs(client, drawn_group):
    g, members = drawn_group
    gid, org = g["id"], members[0]
    ids, by_id = ids_of(client, members)
    pairs = pair_map(gid)
    leaver = ids[3]
    santa_of_leaver = next(gv for gv, r in pairs.items() if r == leaver)
    receiver_of_leaver = pairs[leaver]
    # a pair with bought_at must stay as is (AC 2)
    keeper = next(u for u in ids if u not in (leaver, santa_of_leaver))
    client.post(f"/groups/{gid}/status/bought", headers=by_id[keeper])
    # messages in both pairs of the leaver (AC 9)
    client.post(f"/groups/{gid}/chat/recipient", json={"body": "Привет", "force": True}, headers=by_id[santa_of_leaver])
    client.post(f"/groups/{gid}/chat/santa", json={"body": "Привет, Санта"}, headers=by_id[receiver_of_leaver])
    with SessionLocal() as db:
        old_ids = [a.id for a in db.query(Assignment).filter(
            Assignment.group_id == gid, (Assignment.giver_id == leaver) | (Assignment.receiver_id == leaver)).all()]
        leaver_name = db.get(User, leaver).name

    prev = client.get(f"/groups/{gid}/leave-preview", headers=by_id[leaver]).json()
    assert prev["allowed"] is True
    assert client.post(f"/groups/{gid}/leave", headers=by_id[leaver]).status_code == 204

    after = pair_map(gid)
    rest = [u for u in ids if u != leaver]
    assert sorted(after) == sorted(rest) and sorted(after.values()) == sorted(rest)
    assert all(gv != r for gv, r in after.items())
    assert after[keeper] == pairs[keeper]
    with SessionLocal() as db:
        assert db.query(Message).filter(Message.assignment_id.in_(old_ids)).count() == 0
        for n in db.query(NotificationLog).filter(NotificationLog.kind.like("receiver_%")).all():
            assert leaver_name not in n.text
    assert client.get(f"/groups/{gid}/my-recipient", headers=by_id[santa_of_leaver]).status_code == 200
    assert insights(client, gid, org)["reassigned"] >= 1
    for uid in rest:  # AC 7: the leaver's id is gone from every response
        crawl(client, gid, by_id[uid], [leaver])


def test_leave_limits(client):
    g, members = make_group_of(client, 3, "t")
    gid = g["id"]
    assert client.post(f"/groups/{gid}/draw", headers=members[0]).status_code == 200
    assert client.post(f"/groups/{gid}/leave", headers=members[1]).status_code == 409  # AC 4
    assert client.get(f"/groups/{gid}/leave-preview", headers=members[1]).json()["allowed"] is False
    assert client.post(f"/groups/{gid}/leave", headers=members[0]).status_code == 409  # AC 5


def test_delete_account_in_drawn_group_is_a_leave(client, drawn_group):
    g, members = drawn_group
    gid = g["id"]
    ids, by_id = ids_of(client, members)
    victim = ids[2]
    assert client.delete("/me", headers=by_id[victim]).status_code == 204
    after = pair_map(gid)
    rest = [u for u in ids if u != victim]
    assert sorted(after) == sorted(rest) and sorted(after.values()) == sorted(rest)
    with SessionLocal() as db:
        u = db.get(User, victim)
        assert u.email is None and u.name == "Удаленный участник"
        assert db.query(Membership).filter_by(group_id=gid, user_id=victim).count() == 0


def test_no_glue_leaves_receiver_at_risk(client, drawn_group):
    g, members = drawn_group
    gid, org = g["id"], members[0]
    ids, by_id = ids_of(client, members)
    pairs = pair_map(gid)
    leaver = ids[4]
    santa = next(gv for gv, r in pairs.items() if r == leaver)
    receiver = pairs[leaver]
    if santa == receiver:  # a two-person loop cannot be glued anyway; pick another leaver
        leaver = ids[5]
        santa = next(gv for gv, r in pairs.items() if r == leaver)
        receiver = pairs[leaver]
    with SessionLocal() as db:
        db.add(Exclusion(group_id=gid, user_a=santa, user_b=receiver))
        for a in db.query(Assignment).filter_by(group_id=gid).all():
            if a.giver_id not in (santa, leaver):
                a.bought_at = utcnow()  # nothing else can move
        db.commit()
    assert client.post(f"/groups/{gid}/leave", headers=by_id[leaver]).status_code == 204
    assert insights(client, gid, org)["at_risk"] == 1
    r = client.get(f"/groups/{gid}/my-recipient", headers=by_id[santa])
    assert r.status_code == 409 and r.json()["detail"]["code"] == "left"
    assert receiver not in r.text
    with SessionLocal() as db:
        assert db.query(Membership).filter_by(group_id=gid, user_id=santa).one().backup_ready is True


def test_glue_only_warns_leaver():
    # 4 people in a cycle, nothing movable: only the direct glue is possible
    pairs = {"a": "b", "b": "c", "c": "d", "d": "a"}
    plan = plan_leave(pairs, "b", set(), lambda g, r: g != r, random.Random(1))
    assert plan.kind == "glue" and plan.new_pairs == {"a": "c"}


# ---------- N16 sit out ----------

def test_sit_out_flow(client):
    g, members = make_group_of(client, 5, "s")
    gid, org = g["id"], members[0]
    ids, by_id = ids_of(client, members)
    sitter = ids[1]
    assert client.put(f"/groups/{gid}/sit-out", json={"on": True}, headers=org).status_code == 409  # AC 5
    assert client.put(f"/groups/{gid}/sit-out", json={"on": True}, headers=by_id[sitter]).json() == {"on": True}

    seen = client.get(f"/groups/{gid}", headers=members[2]).json()
    assert sitter not in [m["user_id"] for m in seen["members"]]  # AC 3
    assert seen["sitting_out_count"] is None
    org_view = client.get(f"/groups/{gid}", headers=org).json()
    assert sitter not in [m["user_id"] for m in org_view["members"]] and org_view["sitting_out_count"] == 1
    mine = client.get(f"/groups/{gid}", headers=by_id[sitter]).json()
    assert mine["my_sitting_out"] is True and sitter in [m["user_id"] for m in mine["members"]]

    # AC 6: no nudges for the one who sits out
    client.post(f"/groups/{gid}/nudge", json={"kind": "wishlist"}, headers=org)
    with SessionLocal() as db:
        assert db.query(NotificationLog).filter_by(user_id=sitter, kind="nudge_wishlist").count() == 0
        assert db.query(NotificationLog).filter_by(kind="nudge_wishlist").count() >= 1

    # AC 8: back in
    client.put(f"/groups/{gid}/sit-out", json={"on": False}, headers=by_id[sitter])
    assert sitter in [m["user_id"] for m in client.get(f"/groups/{gid}", headers=members[2]).json()["members"]]
    client.put(f"/groups/{gid}/sit-out", json={"on": True}, headers=by_id[sitter])

    # AC 1: no pair for the one who sits out
    assert client.post(f"/groups/{gid}/draw", headers=org).status_code == 200
    pairs = pair_map(gid)
    assert sitter not in pairs and sitter not in pairs.values() and len(pairs) == 4
    assert client.put(f"/groups/{gid}/sit-out", json={"on": False}, headers=by_id[sitter]).status_code == 409  # AC 4
    with SessionLocal() as db:
        assert db.query(NotificationLog).filter_by(user_id=sitter, kind="drawn").count() == 0

    # AC 7: repeat carries them over without the mark
    new = client.post(f"/groups/{gid}/repeat", json={}, headers=org).json()
    with SessionLocal() as db:
        m = db.query(Membership).filter_by(group_id=new["id"], user_id=sitter).one()
        assert m.sitting_out is False


def test_too_few_players_after_sitting_out(client):
    g, members = make_group_of(client, 4, "f")
    gid = g["id"]
    for h in members[1:3]:
        client.put(f"/groups/{gid}/sit-out", json={"on": True}, headers=h)
    r = client.post(f"/groups/{gid}/draw", headers=members[0])
    assert r.status_code == 422
    assert r.json()["detail"]["message"] == "Нужно минимум 3 участника, сейчас 2."  # AC 2


def test_join_but_sit_out(client):
    org = login(client, "jo@example.com")
    g = make_group(client, org)
    h = login(client, "jm@example.com")
    r = client.post(f"/invites/{g['invite']['code']}/join", json={"sit_out": True}, headers=h)
    assert r.status_code == 200
    assert client.get(f"/groups/{g['id']}", headers=h).json()["my_sitting_out"] is True
    assert client.get(f"/invites/{g['invite']['code']}").json()["members_count"] == 1
