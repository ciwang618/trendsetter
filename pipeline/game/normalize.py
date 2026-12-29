"""Alias keys, the letter hint and the autocomplete shard key. Mirrors packages/core/src/normalize.ts."""

import re
import unicodedata

# Unicode White_Space, listed out to match JavaScript's \p{White_Space}.
_WS = "\u0009-\u000d\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000"
_RUNS = re.compile(f"[{_WS}]+")
_EDGES = re.compile(f"^[{_WS}]+|[{_WS}]+$")


def normalize(text: str) -> str:
    """NFKC, underscores to spaces, trim, collapse whitespace, lowercase."""
    text = unicodedata.normalize("NFKC", text).replace("_", " ")
    return _RUNS.sub(" ", _EDGES.sub("", text)).lower()


def _is_mark(ch: str) -> bool:
    return unicodedata.category(ch).startswith("M")


def _is_letter(ch: str) -> bool:
    return unicodedata.category(ch).startswith("L")


def _pattern_word(word: str) -> str:
    # Keep everything up to and including the first letter, with that letter's combining marks.
    i = 0
    while i < len(word) and not _is_letter(word[i]):
        i += 1
    if i < len(word):
        i += 1
    while i < len(word) and _is_mark(word[i]):
        i += 1
    out = [word[:i]]
    while i < len(word):
        if _is_letter(word[i]):
            out.append("_")
            i += 1
            while i < len(word) and _is_mark(word[i]):  # a letter's marks go with it
                i += 1
        else:
            out.append(word[i])
            i += 1
    return "".join(out)


def letter_pattern(title: str) -> str:
    """Lowercased; each space-separated word keeps its first letter, later letters become "_"."""
    return " ".join(_pattern_word(w) for w in title.lower().split(" "))


def suggest_prefix(text: str) -> str | None:
    """Autocomplete shard key: the first two code points of the normalized text."""
    key = normalize(text)
    return key[:2] if len(key) >= 2 else None
