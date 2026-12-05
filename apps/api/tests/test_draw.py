"""Spec 004-draw, acceptance criteria 1-6."""

import itertools
import random
import time
from collections import Counter

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.services.draw import DrawImpossible, DrawInput, check, draw


def assert_valid(inp: DrawInput, result: dict[str, str]) -> None:
    people = set(inp.participants)
    assert set(result) == people, "every participant gives"
    assert sorted(result.values()) == sorted(people), "every participant receives exactly once"
    for g, r in result.items():
        assert g != r
        assert inp.allowed(g, r), f"{g} -> {r} violates exclusions"


def brute_force_possible(inp: DrawInput) -> bool:
    ppl = list(inp.participants)
    return any(all(inp.allowed(g, r) for g, r in zip(ppl, perm)) for perm in itertools.permutations(ppl))


@st.composite
def draw_inputs(draw_, min_n=3, max_n=60):
    n = draw_(st.integers(min_value=min_n, max_value=max_n))
    ids = [f"u{i}" for i in range(n)]
    pairs = draw_(st.lists(st.tuples(st.sampled_from(ids), st.sampled_from(ids)), max_size=n))
    fam = draw_(st.dictionaries(st.sampled_from(ids), st.sampled_from(["a", "b", "c"]), max_size=n // 2))
    return DrawInput(participants=ids, exclusions=pairs, families=fam)


@settings(max_examples=300, deadline=None)
@given(draw_inputs())
def test_any_success_is_valid(inp):
    try:
        result = draw(inp, random.Random(1))
    except DrawImpossible:
        return
    assert_valid(inp, result)


@settings(max_examples=300, deadline=None)
@given(draw_inputs(min_n=1, max_n=7))
def test_impossible_iff_brute_force_finds_nothing(inp):
    possible = len(inp.participants) >= 3 and brute_force_possible(inp)
    try:
        result = draw(inp, random.Random(2))
    except DrawImpossible:
        assert not possible
        return
    assert possible
    assert_valid(inp, result)


@pytest.mark.parametrize("n", [3, 4, 10, 50, 200])
def test_no_exclusions_is_single_cycle(n):
    inp = DrawInput(participants=[f"u{i}" for i in range(n)])
    result = draw(inp)
    assert_valid(inp, result)
    seen, cur = set(), "u0"
    while cur not in seen:
        seen.add(cur)
        cur = result[cur]
    assert len(seen) == n


def test_two_participants_message():
    with pytest.raises(DrawImpossible) as e:
        draw(DrawInput(participants=["a", "b"]))
    assert e.value.code == "too_few"
    assert "минимум 3" in e.value.message


def test_excluded_with_everyone_names_person():
    inp = DrawInput(
        participants=["a", "b", "c"],
        names={"a": "Айгерим"},
        exclusions=[("a", "b"), ("c", "a")],
    )
    with pytest.raises(DrawImpossible) as e:
        draw(inp)
    assert e.value.code == "no_options"
    assert "Айгерим" in e.value.message


def test_three_people_one_exclusion_is_impossible():
    inp = DrawInput(participants=["a", "b", "c"], exclusions=[("a", "b")])
    with pytest.raises(DrawImpossible):
        # a cannot give b and b cannot give a: a->c, b->c collide. Impossible.
        draw(inp)
    assert not brute_force_possible(inp)


def test_family_bigger_than_half():
    fam = {"a": "Ivanov", "b": "Ivanov", "c": "Ivanov", "d": "Ivanov"}
    inp = DrawInput(participants=list("abcdef"), families=fam)
    with pytest.raises(DrawImpossible) as e:
        draw(inp)
    assert e.value.code == "family_too_big"
    assert "Ivanov" in e.value.message


def test_family_exactly_half_is_possible():
    fam = {"a": "x", "b": "x", "c": "x"}
    inp = DrawInput(participants=list("abcdef"), families=fam)
    assert_valid(inp, draw(inp))


def test_hall_violation_message_lists_group():
    # a, b, c can only give to d and e (two receivers for three givers)
    ids = list("abcdefg")
    excl = [(x, y) for x in "abc" for y in "abcfg" if x != y]
    inp = DrawInput(participants=ids, exclusions=excl, names={"a": "Аня", "b": "Борис", "c": "Вика"})
    with pytest.raises(DrawImpossible) as e:
        check(inp)
    assert e.value.code == "hall"
    assert set(e.value.user_ids) >= {"a", "b", "c"}
    assert not brute_force_possible(inp)


def test_distribution_is_uniform_for_five():
    ids = list("abcde")
    inp = DrawInput(participants=ids)
    rng = random.Random(42)
    runs = 10_000
    counts = Counter()
    for _ in range(runs):
        for g, r in draw(inp, rng).items():
            counts[(g, r)] += 1
    for g in ids:
        for r in ids:
            if g != r:
                share = counts[(g, r)] / runs
                assert abs(share - 0.25) < 0.03, (g, r, share)


def test_performance_500_with_50_exclusions():
    ids = [f"u{i}" for i in range(500)]
    rng = random.Random(7)
    excl = [tuple(rng.sample(ids, 2)) for _ in range(50)]
    inp = DrawInput(participants=ids, exclusions=excl)
    t = time.perf_counter()
    result = draw(inp)
    assert time.perf_counter() - t < 1.0
    assert_valid(inp, result)


def test_exclusion_is_symmetric():
    inp = DrawInput(participants=list("abcd"), exclusions=[("a", "b")])
    for _ in range(200):
        result = draw(inp)
        assert result["a"] != "b" and result["b"] != "a"
