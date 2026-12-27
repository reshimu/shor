"""The Python package must answer exactly as the TypeScript one, every field.

tests/data/port_golden.json is written by scripts/generate-golden.ts for the
inputs in tests/data/port_inputs.json.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from reshimu_shor import ClassifyResult, classify

_DATA = Path(__file__).resolve().parent.parent.parent / "tests" / "data"
_INPUTS = json.loads((_DATA / "port_inputs.json").read_text(encoding="utf-8"))
_GOLDEN = json.loads((_DATA / "port_golden.json").read_text(encoding="utf-8"))

_KW = {
    "strict": "strict",
    "minEntities": "min_entities",
    "entityTypes": "entity_types",
    "stopwords": "stopwords",
    "extraStopwords": "extra_stopwords",
    "flagIndeterminate": "flag_indeterminate",
    "indeterminateFlagLength": "indeterminate_flag_length",
    "maxInputLength": "max_input_length",
    "maxContextLength": "max_context_length",
    "maxEntities": "max_entities",
    "maxSegments": "max_segments",
    "strictSignals": "strict_signals",
    "claimFlag": "claim_flag",
    "dateOrder": "date_order",
}


def call(i: dict[str, Any]) -> ClassifyResult:
    opts = i.get("options")
    kw = {_KW[k]: v for k, v in opts.items() if k in _KW} if isinstance(opts, dict) else {}
    if i.get("contextSegments") is not None:
        kw["context_segments"] = i["contextSegments"]
    return classify(i.get("output"), i.get("context"), **kw)  # type: ignore[arg-type]


def plain(r: ClassifyResult) -> dict[str, Any]:
    ents = []
    for e in r.entities:
        d: dict[str, Any] = {
            "text": e.text,
            "normalized": e.normalized,
            "type": e.type,
            "found": e.found,
            "locations": [list(x) for x in e.locations],
        }
        if e.matched_by is not None:
            d["matchedBy"] = e.matched_by
        if e.source_ref is not None:
            d["sourceRef"] = {"index": e.source_ref.index, "trusted": e.source_ref.trusted}
            if e.source_ref.source is not None:
                d["sourceRef"]["source"] = e.source_ref.source
        ents.append(d)
    return {
        "level": r.level,
        "score": r.score,
        "entities": ents,
        "explanation": r.explanation,
        "flagForReview": r.flag_for_review,
        "noLlmUsed": r.no_llm_used,
        "hallucinationSignals": [{"kind": s.kind, "text": s.text} for s in r.hallucination_signals],
        "assertionSignals": list(r.assertion_signals),
        "cooccurrenceScore": r.cooccurrence_score,
    }


def test_same_number_of_cases() -> None:
    assert len(_INPUTS) == len(_GOLDEN) >= 690


@pytest.mark.parametrize("i", range(len(_INPUTS)))
def test_same_answer_as_typescript(i: int) -> None:
    assert plain(call(_INPUTS[i])) == _GOLDEN[i]
