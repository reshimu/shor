"""Behaviour that exists only on the Python side: argument types, threads, hostile objects."""

from __future__ import annotations

import re
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any

import pytest

from reshimu_shor import ContextSegment, classify
from reshimu_shor import _js as js

OUT = "Refund of $5,000 was approved by Dana Levi on March 4, 2026."


def test_segments_as_dataclass_dict_and_string_agree() -> None:
    a = classify(OUT, context_segments=[ContextSegment(OUT, source="tool:x")])
    b = classify(OUT, context_segments=[{"text": OUT, "source": "tool:x"}])
    assert a == b
    assert a.level == classify(OUT, context_segments=[OUT]).level == "GROUNDED"


def test_untrusted_segment_never_grounds() -> None:
    for seg in (ContextSegment(OUT, trusted=False), {"text": OUT, "trusted": False}, {"text": OUT, "trusted": None}, {"text": OUT, "trusted": "yes"}):
        r = classify(OUT, context_segments=[seg])
        assert r.level == "UNGROUNDED"
        assert r.flag_for_review


def test_offsets_are_python_offsets() -> None:
    ctx = "\U0001f600\U0001f600 total $5,000"
    e = classify("It cost $5,000.", ctx).entities[0]
    assert [ctx[a:b] for a, b in e.locations] == ["$5,000"]


class _Hostile:
    @property
    def __dict__(self) -> Any:  # type: ignore[override]
        raise RuntimeError("no")

    def __iter__(self) -> Any:
        raise RuntimeError("no")


@pytest.mark.parametrize(
    "kw",
    [
        {"output": None, "context": "x"},
        {"output": 5, "context": "x"},
        {"output": OUT},
        {"output": OUT, "context": 7},
        {"output": OUT, "context_segments": _Hostile()},
        {"output": OUT, "context_segments": [5]},
        {"output": OUT, "context_segments": [{"txt": OUT}]},
        {"output": OUT, "context_segments": OUT},
        {"output": OUT, "context": OUT, "stopwords": _Hostile()},
    ],
)
def test_unusable_input_is_flagged_and_never_raises(kw: Any) -> None:
    r = classify(**kw)
    assert r.level == "INDETERMINATE"
    assert r.flag_for_review


def test_size_limits() -> None:
    r = classify("x" * 200_001, "x")
    assert (r.level, r.flag_for_review) == ("INDETERMINATE", True)
    assert classify(OUT, OUT, max_context_length=10).hallucination_signals[0].kind == "input_too_large"


def test_threads_get_the_single_thread_answer() -> None:
    old = sys.getswitchinterval()
    sys.setswitchinterval(1e-6)
    try:
        cases = [(f"Order {n} shipped {n + 3} items for ${n},000 to Dana Levi.", f"Order {n} for Dana Levi: {n + 3} items, total ${n + n % 2},000.") for n in range(100, 120)]
        want = [classify(a, b) for a, b in cases]
        wrong: list[int] = []

        def work() -> None:
            for _ in range(3):
                for k, (a, b) in enumerate(cases):
                    if classify(a, b) != want[k]:
                        wrong.append(k)

        ts = [threading.Thread(target=work) for _ in range(6)]
        for t in ts:
            t.start()
        for t in ts:
            t.join()
        assert wrong == []
    finally:
        sys.setswitchinterval(old)


@pytest.mark.parametrize("unit", ["$1", "1%", "a.", "a(", '" ', "Zed Bob ", "3 days ", "a@b.", "March ", "\u05d0 "])
def test_largest_hostile_output_finishes(unit: str) -> None:
    t = time.perf_counter()
    classify(unit * (200_000 // len(unit)), "plain context")
    assert time.perf_counter() - t < 60


def test_translated_patterns_all_compile() -> None:
    """Patterns compile on first use; compile every one here."""
    n = 0
    for f in Path(js.__file__).parent.glob("*.py"):
        for m in re.finditer(r'js\.re\(("(?:[^"\\]|\\.)*"), "(\w*)"\)', f.read_text(encoding="utf-8")):
            js.re(eval(m[1]), m[2]).pat()  # noqa: S307 - literal from our own source
            n += 1
    assert n > 100


def test_no_third_party_imports() -> None:
    code = "import sys, reshimu_shor; print([m for m in sys.modules if m.split('.')[0] not in sys.stdlib_module_names and not m.startswith(('reshimu_shor', '__'))])"
    out = subprocess.run([sys.executable, "-S", "-c", code], cwd=Path(js.__file__).parent.parent, capture_output=True, text=True, check=True)
    assert out.stdout.strip() == "[]"
