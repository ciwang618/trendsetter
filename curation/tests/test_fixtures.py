"""The shared fixtures, which packages/core's Vitest suite also reads."""

import json
from pathlib import Path

import pytest

from game.normalize import letter_pattern, normalize, suggest_prefix
from game.score import score

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures"


def cases(name: str) -> list[dict]:
    return json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))["cases"]


@pytest.mark.parametrize("case", cases("scoring"), ids=lambda c: c["name"])
def test_score(case: dict) -> None:
    assert score(case["a"], case["b"]) == case["score"]


@pytest.mark.parametrize("case", cases("normalize"), ids=lambda c: repr(c["input"]))
def test_normalize(case: dict) -> None:
    assert normalize(case["input"]) == case["expected"]
    assert normalize(normalize(case["input"])) == case["expected"]


@pytest.mark.parametrize("case", cases("letter_pattern"), ids=lambda c: c["title"])
def test_letter_pattern(case: dict) -> None:
    assert letter_pattern(case["title"]) == case["expected"]


def test_suggest_prefix() -> None:
    # Same cases as normalize.test.ts.
    assert suggest_prefix("Squid Game") == "sq"
    assert suggest_prefix("  S") is None
    assert suggest_prefix("A b") == "a "
    assert suggest_prefix("😀😀x") == "😀😀"
    assert suggest_prefix("Ｓｑ") == "sq"
    assert suggest_prefix("") is None
