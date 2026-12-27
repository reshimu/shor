# reshimu-shor

Deterministic, non-LLM grounding and hallucination classifier for agent loops.
It checks the names, numbers, dates, links, quotes and identifiers in a model's
output against the context the model was given.

The Python package of [@reshimu/shor](https://github.com/reshimu/shor). The
rules are generated from the TypeScript source, and both give the same answer
for the same input. No dependencies.

```bash
pip install reshimu-shor
```

```python
from reshimu_shor import classify

r = classify(
    output="Q3 revenue was $4.2M from 47 customers.",
    context="Q3 numbers: 47 customers signed up, but revenue was not disclosed.",
)
r.level            # 'PARTIAL'  (GROUNDED | PARTIAL | UNGROUNDED | INDETERMINATE)
r.flag_for_review  # True
r.explanation      # "number '$4.2M' not found in context."
```

Mark text the agent wrote itself as untrusted, so it cannot support its own claims:

```python
from reshimu_shor import ContextSegment, classify

classify(
    "The refund of $500 was sent.",
    context_segments=[
        ContextSegment('{"refund": "pending", "amount": 500}', source="tool:billing"),
        ContextSegment("I sent the refund.", trusted=False),
    ],
)
```

`classify()` never raises. Input it cannot read, or that is over a size limit,
returns `INDETERMINATE` with `flag_for_review=True`.

## Changed in 0.2.0

0.1.x is missing the 0.2.0 fixes; upgrade before using this as a gate.

- `INDETERMINATE` can now set `flag_for_review`. `flag_indeterminate="never"` restores 0.1.x.
- Numbers, dates and links match by value (`$4.2M` = `$4,200,000`), and a name or number must match as a whole.
- New: `context_segments`, `extra_stopwords`, size limits, `claim_flag`, `date_order`, `strict_signals`.
- New result fields: `hallucination_signals`, `assertion_signals`, `cooccurrence_score`, and `matched_by` / `source_ref` on each entity.
- The internal modules (`extractor`, `lookup`, `utils`) are generated and their names changed. Import from `reshimu_shor` only.

Lengths and offsets are counted in characters. The TypeScript package counts
UTF-16 units, so they differ for text with emoji.

The first call compiles the patterns and takes a few hundred milliseconds. After
that a typical message takes 1 to 2 ms. Very large input takes longer: about 130 ms for a
100,000-character context, and a few seconds for 200,000 characters of hostile
output. Lower `max_input_length` if that matters to you.

All options and the full rules: [project README](https://github.com/reshimu/shor#readme).

MIT
