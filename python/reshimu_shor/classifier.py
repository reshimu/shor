"""Public entry point. The rules live in _core.py, generated from the TypeScript source."""

from __future__ import annotations

import threading
from collections.abc import Iterable, Sequence
from typing import Any, Literal

from . import _core
from . import _js as js
from .types import ClassifyResult, Entity, HallucinationSignal, Segment, SourceRef

# The core keeps per-call caches in module state, so calls take turns.
_LOCK = threading.RLock()


def _words(v: Any) -> Any:
    return [v] if v is None or isinstance(v, str) else list(v)


def _segment(v: Any) -> Any:
    rec = js.from_python(v)
    # an explicit "trusted": None is not True: the segment is untrusted, with a signal
    if isinstance(rec, js.Rec) and "trusted" in rec and rec["trusted"] is None:
        rec["trusted"] = js.NULL
    return rec


def _entity(e: Any) -> Entity:
    ref = e.sourceRef
    return Entity(
        text=e.text,
        normalized=e.normalized,
        type=e.type,
        found=e.found,
        locations=tuple((a, b) for a, b in e.locations),
        matched_by=e.matchedBy,
        source_ref=None if ref is None else SourceRef(index=ref.index, trusted=ref.trusted, source=ref.source),
    )


def classify(
    output: str,
    context: str | None = None,
    *,
    context_segments: Sequence[Segment] | None = None,
    strict: bool = False,
    min_entities: int = 1,
    entity_types: Sequence[str] | None = None,
    stopwords: Iterable[str] | None = None,
    extra_stopwords: Iterable[str] | None = None,
    flag_indeterminate: Literal["auto", "never", "always"] | None = None,
    indeterminate_flag_length: int | None = None,
    max_input_length: int | None = None,
    max_context_length: int | None = None,
    max_entities: int | None = None,
    max_segments: int | None = None,
    strict_signals: bool = False,
    claim_flag: Literal["flag", "advisory"] | None = None,
    date_order: Literal["mdy", "dmy", "either"] | None = None,
) -> ClassifyResult:
    """Check the facts in ``output`` against ``context``. Never raises.

    Give ``context``, ``context_segments`` or both. Input that cannot be read
    or is over a size limit returns INDETERMINATE with ``flag_for_review=True``.
    Lengths and offsets are counted in characters (code points).
    """
    try:
        options = js.Rec(
            strict=strict,
            minEntities=min_entities,
            flagIndeterminate=flag_indeterminate,
            indeterminateFlagLength=indeterminate_flag_length,
            maxInputLength=max_input_length,
            maxContextLength=max_context_length,
            maxEntities=max_entities,
            maxSegments=max_segments,
            strictSignals=strict_signals,
            claimFlag=claim_flag,
            dateOrder=date_order,
        )
        for key, value in (("entityTypes", entity_types), ("stopwords", stopwords), ("extraStopwords", extra_stopwords)):
            if value is not None:
                options[key] = js.from_python(_words(value))
        data = js.Rec(output=js.from_python(output), context=js.from_python(context), options=options)
        if context_segments is not None:
            segs = context_segments
            data["contextSegments"] = [_segment(v) for v in segs] if isinstance(segs, (list, tuple)) else js.NULL
    except Exception:
        data = js.Rec()
    with _LOCK:
        r = _core.classify(data)
    return ClassifyResult(
        level=r.level,
        score=float(r.score),
        entities=tuple(_entity(e) for e in r.entities),
        explanation=r.explanation,
        flag_for_review=r.flagForReview,
        hallucination_signals=tuple(HallucinationSignal(x.kind, x.text) for x in r.hallucinationSignals),
        assertion_signals=tuple(r.assertionSignals),
        cooccurrence_score=None if r.cooccurrenceScore is None else float(r.cooccurrenceScore),
    )
