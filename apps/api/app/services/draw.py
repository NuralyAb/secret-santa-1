"""Secret Santa draw with exclusions (spec 004-draw).

Pure module: no database, no framework. The draw is a perfect matching in the
bipartite graph givers x receivers whose edges are the allowed pairs. We prefer
one big cycle (nicer reveal, no "A gives B, B gives A") and fall back to any
perfect matching. If none exists we explain why using Hall's theorem.
"""

from __future__ import annotations

import random
import secrets
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field

CYCLE_STEP_LIMIT = 20_000


class DrawImpossible(Exception):
    def __init__(self, code: str, message: str, user_ids: Sequence[str] = ()):
        super().__init__(message)
        self.code = code
        self.message = message
        self.user_ids = list(user_ids)


@dataclass
class DrawInput:
    participants: Sequence[str]
    names: Mapping[str, str] = field(default_factory=dict)
    exclusions: Iterable[tuple[str, str]] = ()
    families: Mapping[str, str | None] = field(default_factory=dict)
    forbidden: Iterable[tuple[str, str]] = ()  # directed (giver, receiver), e.g. last year's pairs (N8)

    def __post_init__(self) -> None:
        self.participants = list(dict.fromkeys(self.participants))
        self._excluded = {frozenset(p) for p in self.exclusions if p[0] != p[1]}
        self._forbidden = set(self.forbidden)

    def name(self, uid: str) -> str:
        return self.names.get(uid, uid)

    def allowed(self, giver: str, receiver: str) -> bool:
        if giver == receiver:
            return False
        if frozenset((giver, receiver)) in self._excluded or (giver, receiver) in self._forbidden:
            return False
        fam_g, fam_r = self.families.get(giver), self.families.get(receiver)
        return not (fam_g and fam_g == fam_r)

    def adjacency(self) -> dict[str, list[str]]:
        return {g: [r for r in self.participants if self.allowed(g, r)] for g in self.participants}


def _quick_checks(inp: DrawInput, adj: Mapping[str, list[str]]) -> None:
    n = len(inp.participants)
    if n < 3:
        raise DrawImpossible("too_few", f"Нужно минимум 3 участника, сейчас {n}.")

    families = Counter(t for uid in inp.participants if (t := inp.families.get(uid)))
    for tag, k in families.most_common():
        if k > n - k:
            members = [u for u in inp.participants if inp.families.get(u) == tag]
            raise DrawImpossible(
                "family_too_big",
                f'Семья "{tag}" ({k} чел.) больше половины группы из {n}. '
                "Добавьте участников или разделите семью.",
                members,
            )

    for uid in inp.participants:
        if not adj[uid]:
            raise DrawImpossible(
                "no_options",
                f"{inp.name(uid)}: некому дарить, участник исключен со всеми. Уберите одно из исключений.",
                [uid],
            )


def _random_cycle(inp: DrawInput, adj: Mapping[str, list[str]], rng: random.Random) -> dict[str, str] | None:
    """Randomized DFS for a Hamiltonian cycle; None if not found within the step limit."""
    order = list(inp.participants)
    rng.shuffle(order)
    start = order[0]
    n = len(order)
    allowed_sets = {g: set(rs) for g, rs in adj.items()}

    path = [start]
    visited = {start}
    # stack of candidate lists, one per path position
    candidates: list[list[str]] = []

    def options(node: str) -> list[str]:
        opts = [r for r in adj[node] if r not in visited]
        rng.shuffle(opts)
        return opts

    candidates.append(options(start))
    steps = 0
    while path:
        steps += 1
        if steps > CYCLE_STEP_LIMIT:
            return None
        if len(path) == n:
            if start in allowed_sets[path[-1]]:
                return {path[i]: path[(i + 1) % n] for i in range(n)}
            # dead end: backtrack
            visited.discard(path.pop())
            candidates.pop()
            continue
        opts = candidates[-1]
        if not opts:
            visited.discard(path.pop())
            candidates.pop()
            continue
        nxt = opts.pop()
        path.append(nxt)
        visited.add(nxt)
        candidates.append(options(nxt))
    return None


def _max_matching(inp: DrawInput, adj: Mapping[str, list[str]], rng: random.Random) -> dict[str, str]:
    """Kuhn's algorithm on shuffled adjacency. Returns giver -> receiver for matched givers."""
    givers = list(inp.participants)
    rng.shuffle(givers)
    shuffled = {g: rng.sample(adj[g], len(adj[g])) for g in givers}
    match_r: dict[str, str] = {}  # receiver -> giver

    # greedy start
    for g in givers:
        for r in shuffled[g]:
            if r not in match_r:
                match_r[r] = g
                break

    matched_g = set(match_r.values())

    def try_augment(g: str, seen: set[str]) -> bool:
        for r in shuffled[g]:
            if r in seen:
                continue
            seen.add(r)
            if r not in match_r or try_augment(match_r[r], seen):
                match_r[r] = g
                return True
        return False

    for g in givers:
        if g not in matched_g:
            if try_augment(g, set()):
                matched_g.add(g)
    return {g: r for r, g in match_r.items()}


def _hall_violator(inp: DrawInput, adj: Mapping[str, list[str]], matching: Mapping[str, str]) -> tuple[list[str], set[str]]:
    """From an unmatched giver, collect givers reachable by alternating paths.
    That set S has |N(S)| < |S| (Hall's theorem)."""
    match_r = {r: g for g, r in matching.items()}
    unmatched = next(g for g in inp.participants if g not in matching)
    s_set, n_set = {unmatched}, set()
    queue = [unmatched]
    while queue:
        g = queue.pop()
        for r in adj[g]:
            if r in n_set:
                continue
            n_set.add(r)
            g2 = match_r.get(r)
            if g2 and g2 not in s_set:
                s_set.add(g2)
                queue.append(g2)
    ordered = [u for u in inp.participants if u in s_set]
    return ordered, n_set


def check(inp: DrawInput, rng: random.Random | None = None) -> None:
    """Raise DrawImpossible with a human message if the draw cannot succeed."""
    rng = rng or random.Random(0)  # noqa: S311  feasibility check only; real draws use SystemRandom
    adj = inp.adjacency()
    _quick_checks(inp, adj)
    matching = _max_matching(inp, adj, rng)
    if len(matching) < len(inp.participants):
        _raise_hall(inp, adj, matching)


def _raise_hall(inp: DrawInput, adj, matching) -> None:
    group, targets = _hall_violator(inp, adj, matching)
    names = ", ".join(inp.name(u) for u in group)
    raise DrawImpossible(
        "hall",
        f"Участникам {names} ({len(group)} чел.) можно дарить только {len(targets)} людям. "
        "Уберите часть исключений между ними и остальными.",
        group,
    )


def draw(inp: DrawInput, rng: random.Random | None = None) -> dict[str, str]:
    """Return giver -> receiver. Raises DrawImpossible."""
    rng = rng or secrets.SystemRandom()
    adj = inp.adjacency()
    _quick_checks(inp, adj)

    cycle = _random_cycle(inp, adj, rng)
    if cycle is not None:
        return cycle

    matching = _max_matching(inp, adj, rng)
    if len(matching) < len(inp.participants):
        _raise_hall(inp, adj, matching)
    return matching


# ---------- generic matching (N14 rescue, N15 leave) ----------

def max_match(left: Sequence[str], adj: Mapping[str, Sequence[str]], rng: random.Random) -> dict[str, str]:
    """Maximum bipartite matching left -> right (Kuhn) on shuffled lists. May be partial."""
    order = list(left)
    rng.shuffle(order)
    shuffled = {x: rng.sample(list(adj.get(x, ())), len(adj.get(x, ()))) for x in order}
    match_r: dict[str, str] = {}

    def augment(x: str, seen: set[str]) -> bool:
        for y in shuffled[x]:
            if y in seen:
                continue
            seen.add(y)
            if y not in match_r or augment(match_r[y], seen):
                match_r[y] = x
                return True
        return False

    for x in order:
        augment(x, set())
    return {x: y for y, x in match_r.items()}


@dataclass
class LeavePlan:
    """N15: how to mend the pairs after `leaver` quits.

    kind: shuffle (movable Santas reshuffled), glue (G now gives R), orphan (R has nobody yet).
    new_pairs: giver -> receiver rows to write (G included). reassigned: other givers whose receiver changed.
    """

    kind: str
    giver_of_leaver: str
    receiver_of_leaver: str
    new_pairs: dict[str, str]
    reassigned: list[str]


def plan_leave(
    pairs: Mapping[str, str],
    leaver: str,
    movable: Iterable[str],
    allowed,
    rng: random.Random | None = None,
) -> LeavePlan:
    """Spec 029, steps 2-5. `pairs` is giver -> receiver for the whole group, `allowed(g, r)` checks
    exclusions and families. Pure: the caller writes the result in one transaction."""
    rng = rng or secrets.SystemRandom()
    g_of_l = next(g for g, r in pairs.items() if r == leaver)
    r_of_l = pairs[leaver]
    others = [g for g in movable if g not in (g_of_l, leaver) and pairs.get(g) not in (None, leaver)]
    if len(others) >= 2:
        old = {g: pairs[g] for g in others}
        givers = others + [g_of_l]
        receivers = [old[g] for g in others] + [r_of_l]
        adj = {g: [r for r in receivers if r != g and allowed(g, r) and old.get(g) != r] for g in givers}
        m = max_match(givers, adj, rng)
        if len(m) == len(givers):
            return LeavePlan("shuffle", g_of_l, r_of_l, m, others)
    if g_of_l != r_of_l and allowed(g_of_l, r_of_l):
        return LeavePlan("glue", g_of_l, r_of_l, {g_of_l: r_of_l}, [])
    return LeavePlan("orphan", g_of_l, r_of_l, {}, [])
