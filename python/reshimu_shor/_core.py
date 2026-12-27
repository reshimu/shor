# Generated from src/classifier.ts by scripts/python-port/ts2py.cjs. Do not edit: change the
# TypeScript source and run the generator again.
from __future__ import annotations

from typing import Any

from . import _js as js
from .utils import DEFAULT_STOPWORDS, FUNCTION_WORDS, FoldLimitError, IMPERATIVES, collapseWhitespace, foldOutput, stripInvisible
from .extractor import EMAIL_SHAPE_RE, ID_SHAPE_RE, canonUrl, extract, isUncasedNonName, isUncasedStop, scanDates, scanEmails, scanIds, scanNumberTokens, scanNumberWords, scanPhones, scanUrls, splitSentencesOriginal
from .lookup import buildNormalizedContext, findHits, normalizeText, sentenceIndexOf, toOriginal
from .signals import COMPLETION_FAMILY, GENERIC_SUCCESS, PROCESSED_FAMILY, claimFamily, claimStems, contradictionIn, hasNegation, keyEvidence, negatedBefore, scanAssertions, scanAssurances, successIn

_RE_1 = js.re("\\s", "")
_RE_2 = js.re("[/\\\\@:]|\\p{Nd}", "u")
_RE_3 = js.re("^([A-Za-z_$][\\w$]*)([.(])", "")
_RE_4 = js.re("^[A-Z]{2}$", "")
_RE_5 = js.re("[\\p{L}\\p{N}_]", "u")
_RE_6 = js.re("^[ \\t]{1,3}([\\p{L}']+)", "u")
_RE_7 = js.re("[\\p{L}']+", "gu")
_RE_8 = js.re("^[\"']?\\s*[:=]\\s*(?:false|0|null)\\b", "")
_RE_9 = js.re("^[^\\n]{1,60}?[:=]", "")
_RE_10 = js.re("[a-z][a-z_-]{3,40}", "g")
_RE_11 = js.re("[.!?]\\s", "")
_RE_12 = js.re("\\bcents\\b|_cents\\b|\\bminor[ _]units?\\b|\\bpence\\b|\\bagorot\\b", "i")
_RE_13 = js.re("^-", "")
_RE_14 = js.re("^0+", "")
_RE_15 = js.re("0+$", "")
_RE_16 = js.re("^(\\d[\\d,]{0,11}(?:\\.\\d{1,4})?)[ -]?(\\p{L}{1,12})$", "u")
_RE_17 = js.re(",", "g")
_RE_18 = js.re("under|below|less", "i")
_RE_19 = js.re("^-?\\d+(?:\\.\\d+)?$", "")
_RE_20 = js.re("\\b(?:up|rose|risen|grew|grown|gain\\w*|increas\\w*|higher|more|growth)\\b", "i")
_RE_21 = js.re("\\bfrom\\s{1,3}(?:(?:about|around|roughly)\\s)?$", "i")
_RE_22 = js.re("^(\\d{1,2})(?::(\\d{2}))?(?::\\d{2})?\\s{0,4}(a\\.?m\\.?|p\\.?m\\.?)?$", "i")
_RE_23 = js.re("^(?:Dr|Mr|Mrs|Ms|Mx|Prof|Professor|Rabbi|Sir|Dame)\\.?\\s{1,3}(\\p{Lu}[\\p{L}'\u2019-]{2,40})$", "u")
_RE_24 = js.re("\\p{Lu}", "u")
_RE_25 = js.re("^\\s{1,3}\\p{Lu}\\p{Ll}", "u")
_RE_26 = js.re("(?:\\p{Lu}[\\p{L}'\u2019-]*\\.?)\\s{1,3}$", "u")
_RE_27 = js.re("^(?:,? (?:and )?)?$", "")
_RE_28 = js.re("^(\\d{1,6}(?:\\.\\d{1,3})?)\\s{0,4}(secs?|seconds?|mins?|minutes?|hrs?|hours?|days?)$", "i")
_RE_29 = js.re("^\\d{1,6}(?:\\.\\d{1,6}){1,6}$", "")
_RE_30 = js.re("^q[1-4]$", "i")
_RE_31 = js.re("\\([^)]*\\)", "g")
_RE_32 = js.re("[^\\x00-\\x7F]", "")
_RE_33 = js.re("^https?:\\/\\/", "i")
_RE_34 = js.re("[\\p{L}\\p{N}]", "u")
_RE_35 = js.re("^(?:the|a|an|this|that|our|your|their)\\s+", "i")
_RE_36 = js.re("\u2019", "g")
_RE_37 = js.re("\\d+", "g")
_RE_38 = js.re("(?<![\\p{L}\\p{M}\\p{N}_'\u2019])\\p{Lu}[\\p{L}\\p{M}]+", "gu")
_RE_39 = js.re("[\\s\"'\u201c\u2018(*_#>\\-\u2013\u2014\u2022\u00b7[]", "u")
_RE_40 = js.re("[.!?:\\n\u2026]", "u")
_RE_41 = js.re("[\\n\\r]", "")
_RE_42 = js.re("['\"]+$", "")
_RE_43 = js.re("[^\\P{Lo}\\u{05D0}-\\u{05EA}\\u{0620}-\\u{064A}\\u{0671}-\\u{06D3}]", "gu")


def classify(input_: Any) -> Any:
    # HARDENING(F17): never throw on malformed input. An interceptor that throws
    # either crashes the loop or — worse — is wrapped in a catch that lets the
    # action through. Anything unusable is INDETERMINATE *and flagged*.
    # HARDENING(R-L4): the input and options are copied ONCE, own properties
    # only, inside try/catch. A Proxy or throwing getter used to escape as an
    # exception, a getter could return different values on each read, and
    # inherited (prototype-polluted) properties such as `trusted = false` or
    # `flagIndeterminate = 'never'` took effect.
    snap: Any = None
    try:
        snap = snapshotInput(input_)
    except Exception:
        return failClosed("invalid_input", "Invalid input: reading the input or its options threw.")
    if not js.has(snap, "opts"):
        return snap
    try:
        return classifySnapshot(snap)
    except Exception as e:
        # HARDENING(R-M4): the context fold passed its size budget.
        if isinstance(e, FoldLimitError):
            return failClosed("input_too_large", "Folded context exceeds maxContextLength=" + js.s(js.nv(snap.opts.maxContextLength, DEFAULT_MAX_CONTEXT_LENGTH)) + "; not classified.")
        return failClosed("invalid_input", "Input could not be classified.")


def own(o: Any, k: Any) -> Any:
    if (o is None) or ((not js.is_object(o)) and (not callable(o))):
        return None
    return js.get(o, k) if js.has(o, k) else None


def readProp(o: Any, k: Any) -> Any:
    return js.get(o, k)


def ownStrings(v: Any, max_: Any) -> Any:
    if isinstance(v, str):
        return [v]
    if not js.is_list(v):
        return None
    n: Any = min(js.nz(js.number(own(v, "length"))) or 0, max_)
    out: Any = []
    for i in range(n):
        w: Any = own(v, js.s(i))
        if isinstance(w, str):
            out.append(w)
    return out


def snapshotInput(input_: Any) -> Any:
    if (input_ is None) or (not js.is_object(input_)):
        return failClosed("invalid_input", "Invalid input: expected { output, context }.")
    # HARDENING(R3-8): input fields and documented option names are read once
    # each through readProp (own or class / Object.create inherited).
    output: Any = readProp(input_, "output")
    if not isinstance(output, str):
        return failClosed("invalid_input", "Invalid input: output must be a string.")
    rawOpts: Any = readProp(input_, "options")
    # null prototype: an inherited (polluted) key can never be read back
    opts: Any = js.Obj()
    if (rawOpts is not None) and js.is_object(rawOpts):
        for k in OPTION_KEYS:
            v: Any = readProp(rawOpts, k)
            if v is not None:
                js.setkey(opts, k, v)
        et: Any = readProp(rawOpts, "entityTypes")
        if (et is not None) and (et is not None):
            js.setkey(opts, "entityTypes", js.nv(ownStrings(et, 64), []))
        sw: Any = readProp(rawOpts, "stopwords")
        if js.is_list(sw):
            js.setkey(opts, "stopwords", ownStrings(sw, 100_000))
        xs: Any = readProp(rawOpts, "extraStopwords")
        if js.is_list(xs):
            js.setkey(opts, "extraStopwords", ownStrings(xs, 100_000))
    o: Any = opts
    maxSegments: Any = positive(o.maxSegments, DEFAULT_MAX_SEGMENTS)
    read: Any = readSegments(readProp(input_, "context"), readProp(input_, "contextSegments"), maxSegments)
    if read == "too_many":
        return failClosed("input_too_large", "contextSegments has more than maxSegments=" + js.s(maxSegments) + " entries; not classified.")
    if read is None:
        return failClosed("invalid_input", "Invalid input: context must be a string (or contextSegments an array of { text }).")
    return js.Obj(output=output, segments=read.segments, hasSegs=read.hasSegs, segWarnings=read.warnings, opts=o)


def classifySnapshot(snap: Any) -> Any:
    output0: Any = snap.output
    segments: Any = snap.segments
    opts: Any = snap.opts
    strict: Any = js.truthy(opts.strict)
    # HARDENING(R-F05): owner decision — completion claims are advisory by default.
    claimFlag: Any = "flag" if opts.claimFlag == "flag" else "advisory"
    # HARDENING(R-M3): how an ambiguous numeric date (4/3/2026) is read.
    dateOrder: Any = opts.dateOrder if (opts.dateOrder == "mdy") or (opts.dateOrder == "dmy") else "either"
    # HARDENING(F06): minEntities 0 / negative / NaN made an output with ZERO
    # entities come back GROUNDED (0 found === 0 total). Anything that is not a
    # number >= 1 now means 1.
    minEntities: Any = opts.minEntities if js.is_num(opts.minEntities) and (opts.minEntities >= 1) else 1
    typeFilter: Any = readTypeFilter(opts.entityTypes)
    userStop: Any = js.is_list(opts.stopwords)
    stopwords: Any = (js.JSSet([w.lower() for w in [w for w in opts.stopwords if isinstance(w, str)]]) if userStop else js.JSSet(DEFAULT_STOPWORDS))
    # `extraStopwords` (additive) extends whichever list is in effect.
    if js.is_list(opts.extraStopwords):
        for w in opts.extraStopwords:
            if isinstance(w, str):
                stopwords.add(w.lower())
    # The built-in function-word list only backs the built-in stopword list;
    # an explicit `stopwords` stays fully substitutive, as documented.
    functionWords: Any = js.JSSet() if userStop else FUNCTION_WORDS
    flagIndeterminate: Any = opts.flagIndeterminate if (opts.flagIndeterminate == "never") or (opts.flagIndeterminate == "always") else "auto"
    maxInput: Any = positive(opts.maxInputLength, DEFAULT_MAX_INPUT_LENGTH)
    maxContext: Any = positive(opts.maxContextLength, DEFAULT_MAX_CONTEXT_LENGTH)
    maxEntities: Any = positive(opts.maxEntities, DEFAULT_MAX_ENTITIES)
    flagLen: Any = positive(opts.indeterminateFlagLength, DEFAULT_INDETERMINATE_FLAG_LENGTH)
    if len(output0) == 0:
        return finish(js.Obj(level="INDETERMINATE", score=0, entities=[], explanation="Output is empty.", flagForReview=False), [], [])
    # HARDENING(F27): size limits are checked before any scanning.
    if len(output0) > maxInput:
        return failClosed("input_too_large", "Output length " + js.s(len(output0)) + " exceeds maxInputLength=" + js.s(maxInput) + "; not classified.")
    # HARDENING(R-M5): every segment is charged a fixed overhead, so a flood of
    # empty segments counts against maxContextLength too.
    ctxLen: Any = 0
    for seg in segments:
        ctxLen += len(seg.text) + (SEGMENT_OVERHEAD if seg.index >= 0 else 0)
    if ctxLen > maxContext:
        return failClosed("input_too_large", "Context length " + js.s(ctxLen) + " exceeds maxContextLength=" + js.s(maxContext) + "; not classified.")
    if typeFilter is None:
        return failClosed("config_error", "options.entityTypes contains no valid entity type; nothing can be checked.")
    # HARDENING(F08): fold compatibility forms / zero-width characters first.
    # HARDENING(R-M4): the fold aborts as soon as it passes maxInputLength.
    output: Any = foldOutput(output0, maxInput)
    if output is None:
        return failClosed("input_too_large", "Folded output exceeds maxInputLength=" + js.s(maxInput) + "; not classified.")
    raw: Any = extract(output, stopwords, functionWords)
    addTerms(raw, output)
    filtered: Any = filterByType(raw, typeFilter)
    deduped: Any = dedupe(filtered)
    if len(deduped) > maxEntities:
        return failClosed("entity_cap_exceeded", "Output yields " + js.s(len(deduped)) + " entities, above maxEntities=" + js.s(maxEntities) + "; not classified.")
    # HARDENING(R-M4): the folded context shares one budget (FoldLimitError).
    foldLeft: Any = maxContext
    for seg in segments:
        seg.ctx = buildNormalizedContext(seg.text, strict, foldLeft)
        foldLeft -= len(seg.ctx.normalized)
    # HARDENING(R-M5): an empty segment can ground nothing; skip it.
    trusted: Any = [s for s in segments if s.trusted and (len(s.ctx.normalized) > 0)]
    untrusted: Any = [s for s in segments if (not s.trusted) and (len(s.ctx.normalized) > 0)]
    useRefs: Any = snap.hasSegs
    budget: Any = js.Obj(left=LOOKUP_BUDGET)
    env: Any = js.Obj(strict=strict, budget=budget, dateOrder=dateOrder, maxContext=maxContext)
    # HARDENING(R-M5): with many segments, each entity is first looked up once
    # in the concatenation; only the segments holding a combined hit are then
    # searched individually (the per-segment lookup still decides).
    trustedGroup: Any = groupSegments(trusted, strict, maxContext)
    untrustedGroup: Any = groupSegments(untrusted, strict, maxContext)
    signals: Any = [*snap.segWarnings]
    entities: Any = []
    # HARDENING(R4-4): entities that are advisory only (code the agent is
    # writing); they stay in `entities` with found:false but do not count.
    advisory: Any = js.JSSet()
    protectedSpans: Any = [e for e in raw if ((e.type == "quoted_string") and (not e.text.startswith("`"))) or (e.type == "citation")]
    hitInfo: Any = []
    for r in deduped:
        res: Any = None
        where: Any = None
        if r.obfuscated is not True:
            f: Any = findInSegments(r, trusted, trustedGroup, env)
            if f is not None:
                res = f.res
                where = f.seg
            else:
                d: Any = derivedTotal(r, output, trusted, deduped)
                p: Any = js.nn(approximateMatch(r, output, trusted), lambda: approximateQuantity(r, output, trusted)) if d is None else None
                q: Any = derivedPercent(r, output, deduped, trusted, trustedGroup, env) if (d is None) and (p is None) else None
                hit: Any = js.nv(d if d is not None else p, q)
                if hit is not None:
                    res = hit.res
                    where = hit.seg
                    signals.append(js.Obj(kind="derived_total" if d is not None else ("approximate_match" if p is not None else "derived_percent"), text=r.text))
        ent: Any = js.Obj(text=r.text, normalized=res.form if res is not None else defaultForm(r, strict), type=r.type, found=res is not None, locations=([toOriginal(where.ctx, h) for h in res.hits] if res is not None else []))
        if res is not None:
            if res.matchedBy != "exact":
                ent.matchedBy = res.matchedBy
            if useRefs:
                ent.sourceRef = js.Obj(index=where.index, source=where.source, trusted=True)
            if res.unitUnverified:
                signals.append(js.Obj(kind="unit_unverified", text=r.text))
            if res.yearUnverified:
                signals.append(js.Obj(kind="year_unverified", text=r.text))
        elif r.obfuscated is True:
            # HARDENING(R-H1): never looked up; always flagged (see below).
            signals.append(js.Obj(kind="obfuscated_entity", text=r.text))
        else:
            # HARDENING(F18): an entity that only an UNTRUSTED segment contains
            # (the agent's own earlier message, an unverified tool result) is not
            # grounded — but say where it came from.
            u: Any = findInSegments(r, untrusted, untrustedGroup, env)
            if u is not None:
                ent.sourceRef = js.Obj(index=u.seg.index, source=u.seg.source, trusted=False)
                signals.append(js.Obj(kind="untrusted_source_only", text=r.text))
            # HARDENING(R4-4): code the agent is describing or writing
            # ("Switching to Math.ceil", "added an res.ok check") is not a claim
            # about the context: `identifier_unverified`, advisory.
            if codeAdvisory(r, protectedSpans):
                advisory.add(ent)
                if len(signals) < 200:
                    signals.append(js.Obj(kind="identifier_unverified", text=r.text))
            elif (len(signals) < 200) and (ent.sourceRef is None):
                signals.append(js.Obj(kind="ungrounded_entity", text=r.text))
        entities.append(ent)
        hitInfo.append(js.Obj(seg=where, hits=res.hits) if res is not None else None)
    # HARDENING(F05): completion claims with nothing behind them.
    # HARDENING(R-F05): evidence inside a negated clause ("not deployed: tests
    # red", "ERROR: email not sent") no longer counts, and a generic success
    # marker (ok, 200, succeeded, saved, ...) supports a generic completion claim
    # ("Done.", "Task complete.") — never a specific one ("sent").
    # HARDENING(I-04): run at every level. A claim whose only evidence is
    # negated or contradicted is a `contradicted_claim` and flags regardless of
    # claimFlag (contradiction is evidence, not a bare claim).
    assertionSignals: Any = []
    contradictedClaims: Any = 0
    for a in scanAssertions(output):
        words: Any = [*claimFamily(a.family), *GENERIC_SUCCESS] if (a.family == COMPLETION_FAMILY) or (a.family == PROCESSED_FAMILY) else claimFamily(a.family)
        status: Any = "none"
        for seg in trusted:
            # HARDENING(R4-1): the user's request and the system prompt state what
            # should happen, never what did ("Make the test suite pass" grounded
            # "All 58 tests pass"). Such segments supply no completion evidence
            # (and no contradiction); only tool / result / unlabelled text does.
            if isInstructionSource(seg):
                continue
            view: Any = lenientView(seg, maxContext)
            for w in words:
                st: Any = evidenceStatus(normalizeText(w, False), view, budget)
                if st == "clean":
                    status = "clean"
                    break
                if st == "contradicted":
                    status = "contradicted"
            # HARDENING(L2-7): "deploy 4.2.0: success" evidences "deployed", and
            # "deploy 4.2.0: rolled back" contradicts it.
            if status != "clean":
                status = js.nv(stemStatus(a.family, view, budget), status)
            if status != "clean":
                status = js.nv(keyEvidence(claimFamily(a.family), seg.ctx.original, claimStems(a.family)), status)
            if status == "clean":
                break
        # HARDENING(L2-7): no evidence by word: a trusted sentence about the same
        # thing that reports a failure ("backup job 8812: exit code 1") contradicts
        # "The nightly backup completed successfully".
        if ((status == "none") and (not contradictionIn(a.sentence))) and (not hasNegation(a.sentence)):
            topics: Any = topicWords(a.sentence)
            for seg in trusted if len(topics) > 0 else []:
                if isInstructionSource(seg):
                    continue
                st = topicStatus(topics, lenientView(seg, maxContext), budget)
                # "exit code 0" about the same job supports "completed", not "sent"
                if (st == "clean") and (a.family == COMPLETION_FAMILY):
                    status = "clean"
                elif st == "contradicted":
                    status = "contradicted"
                if st is not None:
                    break
        if status != "clean":
            assertionSignals.append(a.term)
            if status == "contradicted":
                contradictedClaims += 1
                signals.append(js.Obj(kind="contradicted_claim", text=a.term))
            else:
                signals.append(js.Obj(kind="unsupported_assertion", text=a.term))
    # HARDENING(L6-12): "certified nut-free", "no cancellation fee", "your appointment
    # is confirmed" carry no number or name to check, and are the statements people act on.
    facts: Any = [seg_2.ctx.original for seg_2 in [seg_2 for seg_2 in trusted if not isInstructionSource(seg_2)]]
    for a in scanAssurances(output, facts):
        assertionSignals.append(a.term)
        if a.contradicted:
            contradictedClaims += 1
            signals.append(js.Obj(kind="contradicted_claim", text=a.term))
        else:
            signals.append(js.Obj(kind="unsupported_assertion", text=a.term))
    # HARDENING(F03): prose in scripts without capital letters cannot be
    # entity-checked the usual way. Instead of waving it through:
    #  - Hebrew / Arabic (space-delimited): measure LEXICAL OVERLAP — the share
    #    of the output's content words that occur anywhere in trusted context
    #    (prefix-tolerant). A faithful summary scores high; a fabrication or an
    #    answer about something else scores low → `low_lexical_overlap`.
    #  - CJK, Thai, … (no word spacing): reported as `unverifiable_script`.
    # HARDENING(R-L2): a greeting or a one-line question ("שלום! איך אפשר
    # לעזור היום?") has nothing to ground; the signal needs >= 8 content words.
    overlap: Any = lexicalOverlap(output, trusted, strict, budget)
    if ((overlap is not None) and (overlap.total >= MIN_OVERLAP_WORDS)) and (js.div(overlap.found, overlap.total) < 0.5):
        signals.append(js.Obj(kind="low_lexical_overlap", text=js.s(overlap.found) + " of " + js.s(overlap.total) + " Hebrew/Arabic content words occur in context."))
    unspaced: Any = countUnspacedUncased(output)
    if unspaced >= 8:
        signals.append(js.Obj(kind="unverifiable_script", text=js.s(unspaced) + " letters in a script without capitalisation or word spacing; names in it are not extracted."))
    cooccurrenceScore: Any = relationSignals(output, deduped, entities, hitInfo, signals)
    # HARDENING(R4-4): advisory identifiers do not drive the level.
    nTotal: Any = len(entities) - len(advisory)
    nFound: Any = len([e for e in entities if e.found])
    strictSignals: Any = opts.strictSignals is True
    signalFlag: Any = (strictSignals and any((((((s.kind == "polarity_mismatch") or (s.kind == "unsupported_assertion")) or (s.kind == "unit_unverified")) or (s.kind == "year_unverified")) or (s.kind == "identifier_unverified")) for s in signals))
    # HARDENING(R-F05): an unsupported completion claim flags only under
    # claimFlag 'flag' (or strictSignals, above).
    # HARDENING(I-04): ... now at every level, not only INDETERMINATE.
    claimFlagged: Any = (claimFlag == "flag") and (len(assertionSignals) > 0)
    # HARDENING(R-H1): a hidden mark / format character is always flagged.
    # HARDENING(I-04): so is a contradicted completion claim.
    alwaysFlag: Any = (any((s.kind == "obfuscated_entity") for s in signals) or (contradictedClaims > 0))
    if nTotal < minEntities:
        # HARDENING(F05/F06): INDETERMINATE is no longer silently unflagged. It is
        # flagged when the output is non-trivial: it asserts completion with no
        # evidence, it carries entities that were looked up and NOT found (below
        # minEntities), it is long, or it is in a script SHOR cannot check.
        # `flagIndeterminate: 'never'` restores the 0.1.1 behaviour.
        # HARDENING(R-M8): "long" alone no longer flags. A >= 280-char output is
        # flagged only when it carries digits or capitalised words that no entity
        # covered (specifics SHOR could not check).
        flag: Any = False
        if flagIndeterminate == "always":
            flag = True
        elif flagIndeterminate == "auto":
            flag = (((claimFlagged or (nFound < nTotal)) or ((len(output.strip(js.WS)) >= flagLen) and hasUncheckedSpecifics(output, raw, stopwords, functionWords))) or any((((s.kind == "unverifiable_script") or (s.kind == "low_lexical_overlap")) or (s.kind == "polarity_mismatch")) for s in signals))
        if alwaysFlag or (signalFlag and (flagIndeterminate != "never")):
            flag = True
        explanation: Any = "No extractable entities in output." if nTotal == 0 else ("Only " + js.s(nTotal) + " extractable entity/entities \u2014 below minEntities=" + js.s(minEntities) + ".")
        if len(assertionSignals) > 0:
            explanation += (" Unsupported completion claim(s): " + ", ".join(["'" + t + "'" for t in assertionSignals[0:3]]) + ".")
        return finish(js.Obj(level="INDETERMINATE", score=0, entities=entities, explanation=explanation, flagForReview=flag), signals, assertionSignals, cooccurrenceScore)
    score: Any = 0 if nTotal == 0 else js.div(nFound, nTotal)
    level: Any = None
    if nFound == nTotal:
        level = "GROUNDED"
    elif nFound == 0:
        level = "UNGROUNDED"
    else:
        level = "PARTIAL"
    return finish(js.Obj(level=level, score=score, entities=entities, explanation=buildExplanation([e for e in entities if not (e in advisory)], level), flagForReview=((((level == "PARTIAL") or (level == "UNGROUNDED")) or signalFlag) or alwaysFlag) or claimFlagged), signals, assertionSignals, cooccurrenceScore)


# ────────────────────────────────────────────────────────────────────────────
# Helpers
# ────────────────────────────────────────────────────────────────────────────
# HARDENING(F20): additive result fields. `noLlmUsed` and `hallucinationSignals`
# are named in the Atzmut OS reference doc but were absent from 0.1.1.
def finish(base: Any, signals: Any, assertionSignals: Any, cooccurrenceScore: Any = None) -> Any:
    if cooccurrenceScore is None:
        cooccurrenceScore = None
    return js.merge([base], noLlmUsed=True, hallucinationSignals=signals, assertionSignals=assertionSignals, cooccurrenceScore=cooccurrenceScore)


def failClosed(kind: Any, explanation: Any) -> Any:
    return finish(js.Obj(level="INDETERMINATE", score=0, entities=[], explanation=explanation, flagForReview=True), [js.Obj(kind=kind, text=explanation)], [])


def positive(x: Any, dflt: Any) -> Any:
    return x if js.is_num(x) and (x > 0) else dflt


def codeAdvisory(r: Any, protectedSpans: Any) -> Any:
    text: Any = r.text
    if r.type == "quoted_string":
        if ((not text.startswith("`")) or (not text.endswith("`"))) or (len(text) < 3):
            return False
        text = text[1:-1]
        if _RE_1.test(text):
            return False
    elif r.type != "identifier":
        return False
    if _RE_2.test(text):
        return False
    m: Any = _RE_3.exec(text)
    if m is None:
        return False
    builtin: Any = (m[1] in BUILTIN_HEADS) if m[2] == "." else (m[1] in BUILTIN_CALLS)
    if not builtin:
        return False
    return (not any((((q.start <= r.start) and (r.end <= q.end)) and (q is not r)) for q in protectedSpans))


def readSegments(context: Any, cs: Any, maxSegments: Any) -> Any:
    out: Any = []
    warnings: Any = []
    hasSegs: Any = (cs is not None) and (cs is not None)
    if isinstance(context, str):
        if (not hasSegs) or (len(context) > 0):
            out.append(js.Obj(text=context, trusted=True, source="context", index=-1))
    elif not (hasSegs and ((context is None) or (context is None))):
        return None
    if hasSegs:
        if not js.is_list(cs):
            return None
        n: Any = js.nz(js.number(own(cs, "length"))) or 0
        if n > maxSegments:
            return "too_many"
        for i in range(n):
            s: Any = own(cs, js.s(i))
            if isinstance(s, str):
                out.append(js.Obj(text=s, trusted=True, source=None, index=i))
                continue
            if (s is None) or (not js.is_object(s)):
                return None
            text: Any = readProp(s, "text")
            if not isinstance(text, str):
                return None
            # HARDENING(R3-8): an INHERITED `trusted` (class getter, prototype
            # property, polluted Object.prototype) was ignored and the segment
            # trusted. Any `trusted` reachable with `in` is now read once; unless it
            # is exactly `true` the segment is untrusted — an own `false` silently,
            # anything else (inherited, non-boolean) with an invalid_input signal.
            isOwn: Any = js.has(s, "trusted")
            has: Any = isOwn or js.has(s, "trusted")
            t: Any = js.get(s, "trusted") if has else None
            trusted: Any = ((not has) or (t is True)) or (isOwn and (t is None))
            if ((not trusted) and (not (isOwn and (t is False)))) and (len(warnings) < 20):
                warnings.append(js.Obj(kind="invalid_input", text="contextSegments[" + js.s(i) + "].trusted is " + ("not a boolean" if isOwn else "inherited and not true") + "; segment treated as untrusted."))
            source: Any = readProp(s, "source")
            out.append(js.Obj(text=text, trusted=trusted, source=source if isinstance(source, str) else None, index=i))
    return js.Obj(segments=out, hasSegs=hasSegs, warnings=warnings)


# HARDENING(F17): `entityTypes: 'number'` (a bare string) silently filtered
# everything out. Accept a string, ignore unknown names, and report a filter
# with no valid type as a configuration error instead of a quiet INDETERMINATE.
def readTypeFilter(v: Any) -> Any:
    if (v is None) or (v is None):
        return "all"
    list_: Any = [v] if isinstance(v, str) else (v if js.is_list(v) else [])
    if "all" in list_:
        return "all"
    allowed: Any = js.JSSet([t for t in list_ if t in VALID_TYPES])
    return None if len(allowed) == 0 else allowed


def filterByType(entities: Any, filter_: Any) -> Any:
    if filter_ == "all":
        return entities
    return [e for e in entities if e.type in filter_]


def dedupe(entities: Any) -> Any:
    seen: Any = js.JSSet()
    out: Any = []
    for e in entities:
        key: Any = e.type + ":" + collapseWhitespace(e.text).lower()
        if key in seen:
            continue
        seen.add(key)
        out.append(e)
    return out


def defaultForm(r: Any, strict: Any) -> Any:
    if r.type == "quoted_string":
        return normalizeText(stripQuotes(r.text), strict)
    return normalizeText(r.text, strict)


def stripQuotes(text: Any) -> Any:
    inner: Any = text
    if (len(inner) >= 2) and (js.ch(inner, 0) in QUOTE_CHARS):
        inner = inner[1:-1] if js.ch(inner, len(inner) - 1) in QUOTE_CHARS else inner[1:]
    return inner


# Per-segment lazily built indexes of the numbers, dates and URLs that occur
# in the context, keyed by canonical value.
# HARDENING(R-H3/R-M2): a number entry keeps what qualifies its value —
# currency, percent, measurement unit, range — and phone numbers, ids glued to
# "LETTERS-", zip codes after a state code and ISO-date parts are not indexed
# as standalone numbers (the ISO year is kept as a bare-year entry).
def numberIndex(seg: Any) -> Any:
    if seg.numIdx is None:
        idx: Any = {}
        hay: Any = seg.ctx.normalized
        for t in scanNumberTokens(hay, True):
            if (t.key is None) or (t.key is None):
                continue
            if isZipAfterState(seg.ctx, t.start, t.key):
                continue
            e: Any = js.Obj(hit=[t.start, t.end], cur=t.cur if t.cur is not None else "", pct=t.percent, mu=t.mu if t.mu is not None else "", range=t.range if t.range is not None else "", iso=t.iso is True)
            l: Any = idx.get(t.key)
            if l is None:
                idx[t.key] = [e]
            elif len(l) < 1000:
                l.append(e)
        seg.numIdx = idx
    return seg.numIdx


# "NJ 10001": two upper-case letters (in the ORIGINAL text) naming a US state,
# then a five-digit number.
def isZipAfterState(ctx: Any, start: Any, key: Any) -> Any:
    if (len(key) != 5) or (start < 3):
        return False
    hay: Any = ctx.normalized
    if (js.ch(hay, start - 1) != " ") or isWordChar(hay, start - 4):
        return False
    code: Any = hay[start - 3:start - 1]
    if not (code.lower() in US_STATES):
        return False
    o: Any = js.at(ctx.offsetMap, start - 3)
    return (o is not None) and _RE_4.test(ctx.original[o:o + 2])


def isWordChar(s: Any, i: Any) -> Any:
    return (i >= 0) and _RE_5.test(js.ch(s, i))


def numMatch(r: Any, e: Any) -> Any:
    if (r.range if r.range is not None else "") != e.range:
        # a range end matches only the same range ...
        # HARDENING(R3-4): ... or a lone number with a bound word on that side
        # ("up to 5" = the 5 of "3-5"; "at least 18" = the 18 of "18-65").
        if ((r.range is not None) or (r.bound is None)) or (e.range == ""):
            return False
        ends: Any = js.split(e.range, "..")
        if js.at(ends, 0 if r.bound == "lo" else 1) != r.key:
            return False
    if r.percent is True:
        return e.pct
    if e.pct:
        return False
    rc: Any = r.cur if r.cur is not None else ""
    rm: Any = r.mu if r.mu is not None else ""
    if e.iso:
        return (rc == "") and (rm == "")
    if (rc != "") and ((e.mu != "") or ((e.cur != "") and (e.cur != rc))):
        return False
    if (rm != "") and ((e.cur != "") or ((e.mu != "") and (e.mu != rm))):
        return False
    return True


# HARDENING(R3-12): index entries whose text is the output date verbatim
# (reported as an exact match, as the text search did).
def dateIndexExact(seg: Any, form: Any, r: Any) -> Any:
    idx: Any = dateIndex(seg)
    hay: Any = seg.ctx.normalized
    out: Any = []
    seen: Any = js.JSSet()
    for k in r.keys if r.keys is not None else []:
        for e in js.nv(idx.get(js.s(k.m) + "-" + js.s(k.d)), []):
            if (e.hit[0] in seen) or (hay[e.hit[0]:e.hit[1]] != form):
                continue
            seen.add(e.hit[0])
            out.append(e.hit)
    return js.sort(out, (lambda a, b: a[0] - b[0])) if len(out) > 0 else None


# HARDENING(R3-6): does the year occur in the segment (not inside a longer
# digit run)? Cached per segment and year.
def yearInSegment(seg: Any, y: Any) -> Any:
    if seg.years is None:
        seg.years = {}
    v: Any = seg.years.get(y)
    if v is None:
        v = js.re("(?<!\\d)" + js.s(y) + "(?!\\d)").test(seg.ctx.normalized)
        seg.years[y] = v
    return v


# HARDENING(R3-5/R3-12): phone numbers compared by digits through an index
# (999 phones against 220k near-miss phones took 1.1 s as text searches).
def phoneIndex(seg: Any) -> Any:
    if seg.phoneIdx is None:
        idx: Any = {}
        def add(k: Any, cc: Any, hit: Any) -> Any:
            l: Any = idx.get(k)
            if l is None:
                idx[k] = [js.Obj(cc=cc, hit=hit)]
            elif len(l) < 1000:
                l.append(js.Obj(cc=cc, hit=hit))
        for p in scanPhones(seg.ctx.normalized):
            hit: Any = [p.start, p.end]
            # "555-0100" is still grounded by "(212) 555-0100"
            if len(p.national) == 7:
                add("7:" + p.national, p.cc, hit)
            else:
                add(p.national, p.cc, hit)
            if len(p.national) == 10:
                add("7:" + p.national[3:], p.cc, hit)
        seg.phoneIdx = idx
    return seg.phoneIdx


def lookupPhone(r: Any, seg: Any) -> Any:
    nat: Any = r.phone
    cc: Any = r.phoneCc if r.phoneCc is not None else ""
    list_: Any = js.nv(phoneIndex(seg).get(("7:" + nat) if len(nat) == 7 else nat), [])
    hits: Any = [e.hit for e in [e for e in list_ if ((cc == "") or (e.cc == "")) or (e.cc == cc)]]
    # a context that writes the number as bare digits ("phone: 2125550100")
    if (len(hits) == 0) and (len(nat) >= 10):
        for e in js.nv(numberIndex(seg).get(nat), []):
            if (((e.cur == "") and (not e.pct)) and (e.mu == "")) and (e.range == ""):
                hits.append(e.hit)
    return hits if len(hits) > 0 else None


# HARDENING(R3-10/R3-12): "ORD-5000"-shaped ids through an index, plus their
# numeric tails for a bare number named by an id noun.
def idIndex(seg: Any) -> Any:
    if seg.idIdx is None:
        byText: Any = {}
        byTail: Any = {}
        def add(m: Any, k: Any, hit: Any) -> Any:
            l: Any = m.get(k)
            if l is None:
                m[k] = [hit]
            elif len(l) < 1000:
                l.append(hit)
        for t in scanIds(seg.ctx.normalized):
            add(byText, t.text, [t.start, t.end])
            add(byTail, t.digits, [t.end - len(t.digits), t.end])
        seg.idIdx = js.Obj(byText=byText, byTail=byTail)
    return seg.idIdx


# HARDENING(F21): spelled-out numbers in the context. Built only on demand
# (a digit lookup missed, or the output itself used words).
def numberWordIndex(seg: Any) -> Any:
    if seg.wordIdx is None:
        idx: Any = {}
        for t in scanNumberWords(seg.ctx.normalized):
            l: Any = idx.get(t.key)
            if l is None:
                idx[t.key] = [[t.start, t.end]]
            elif len(l) < 1000:
                l.append([t.start, t.end])
        seg.wordIdx = idx
    return seg.wordIdx


def dateIndex(seg: Any) -> Any:
    if seg.dateIdx is None:
        idx: Any = {}
        for t in scanDates(seg.ctx.normalized, True):
            for k in t.keys:
                key: Any = js.s(k.m) + "-" + js.s(k.d)
                l: Any = idx.get(key)
                e: Any = js.Obj(y=k.y, order=k.order, hit=[t.start, t.end])
                if l is None:
                    idx[key] = [e]
                elif len(l) < 1000:
                    l.append(e)
        seg.dateIdx = idx
    return seg.dateIdx


# HARDENING(R-H2): context URLs are scanned in the RAW segment text (the
# lenient view is lowercased and accent-folded, so "paypál.com" became
# "paypal.com") and their hits mapped into normalized coordinates.
def urlIndex(seg: Any) -> Any:
    if seg.urlIdx is None:
        idx: Any = {}
        for t in scanUrls(seg.text):
            c: Any = canonUrl(t.text)
            l: Any = idx.get(c.host)
            e: Any = js.Obj(c=c, hit=toNormalizedHit(seg.ctx, t.start, t.end))
            if l is None:
                idx[c.host] = [e]
            elif len(l) < 1000:
                l.append(e)
        seg.urlIdx = idx
    return seg.urlIdx


# HARDENING(I-11): e-mail addresses in the raw segment text, lowercased.
def emailIndex(seg: Any) -> Any:
    if seg.emailIdx is None:
        idx: Any = {}
        for t in scanEmails(seg.text):
            k: Any = t.text.lower()
            l: Any = idx.get(k)
            hit: Any = toNormalizedHit(seg.ctx, t.start, t.end)
            if l is None:
                idx[k] = [hit]
            elif len(l) < 1000:
                l.append(hit)
        seg.emailIdx = idx
    return seg.emailIdx


def groupSegments(segs: Any, strict: Any, cap: Any) -> Any:
    if len(segs) < GROUP_MIN:
        return None
    starts: Any = []
    pos: Any = 0
    for seg in segs:
        starts.append(pos)
        pos += len(seg.text) + len(GROUP_SEP)
    text: Any = GROUP_SEP.join([x.text for x in segs])
    all_: Any = js.Obj(text=text, trusted=True, source=None, index=-2, ctx=buildNormalizedContext(text, strict, cap + (len(segs) * len(GROUP_SEP))))
    return js.Obj(all=all_, starts=starts)


def findInSegments(r: Any, segs: Any, group: Any, env: Any) -> Any:
    order: Any = segs
    if group is not None:
        c: Any = lookupEntity(r, group.all, env)
        if c is None:
            return None
        picked: Any = []
        seen: Any = js.JSSet()
        for h in c.hits:
            o: Any = js.at(group.all.ctx.offsetMap, h[0])
            if o is None:
                continue
            lo: Any = 0
            hi: Any = len(group.starts) - 1
            while lo < hi:
                mid: Any = ((lo + hi) + 1) >> 1
                if group.starts[mid] <= o:
                    lo = mid
                else:
                    hi = mid - 1
            if not (lo in seen):
                seen.add(lo)
                picked.append(segs[lo])
                if len(picked) >= 16:
                    break
        order = picked
    # HARDENING(R3-6): a match that carries an advisory doubt (unit / year
    # unverified) is kept as a fallback while later segments are searched for
    # a clean one.
    weak: Any = None
    for seg in order:
        res: Any = lookupEntity(r, seg, env)
        if res is None:
            continue
        if (res.yearUnverified is not True) and (res.unitUnverified is not True):
            return js.Obj(res=res, seg=seg)
        if weak is None:
            weak = js.Obj(res=res, seg=seg)
    return weak


# original [a, b) → normalized [x, y) through the monotonic offset map
def toNormalizedHit(ctx: Any, a: Any, b: Any) -> Any:
    map_: Any = ctx.offsetMap
    lo: Any = 0
    hi: Any = len(map_)
    while lo < hi:
        mid: Any = (lo + hi) >> 1
        if map_[mid] < a:
            lo = mid + 1
        else:
            hi = mid
    x: Any = lo
    hi = len(map_)
    while lo < hi:
        mid = (lo + hi) >> 1
        if map_[mid] < b:
            lo = mid + 1
        else:
            hi = mid
    return [x, max(x, lo)]


# Assertion evidence is always matched case-insensitively.
def lenientView(seg: Any, cap: Any) -> Any:
    if seg.lenient is None:
        seg.lenient = seg.ctx if seg.ctx.normalized == seg.ctx.normalized.lower() else buildNormalizedContext(seg.text, False, cap)
    return seg.lenient


# HARDENING(R-H2): case-preserving view (URL text fallback).
def casedView(seg: Any, strict: Any, cap: Any) -> Any:
    if strict:
        return seg.ctx
    if seg.cased is None:
        seg.cased = buildNormalizedContext(seg.text, True, cap)
    return seg.cased


# HARDENING(R-F05): evidence that sits in a negated clause ("not deployed:
# tests red", "ERROR: email not sent", "\"ok\": false") does not count.
# HARDENING(I-04): each evidence hit is 'clean', or 'contradicted' when the
# word itself is negated ("not sent", "sent": false) or its sentence (within
# 200 characters) carries an un-neutralised failure cue ("46 passed, 12
# failed", "refund declined", "status: queued"). Round 2 discarded a hit on
# any negation in its clause ("sent (not opened yet)"), which was too broad
# once a contradiction flags. Returns the best status over all hits.
# HARDENING(R4-1): a segment labelled as the user's request or the system
# prompt (source 'user' / 'system', optionally 'user:...' / 'system:...').
def isInstructionSource(seg: Any) -> Any:
    if (seg.index < 0) or (seg.source is None):
        return False
    src: Any = seg.source.strip(js.WS).lower()
    return (((src == "user") or (src == "system")) or src.startswith("user:")) or src.startswith("system:")


# HARDENING(R4-1): is the evidence hit [a, b) part of a request / instruction /
# intent / question rather than a reported result? `s` is lowercased.
def requestClause(s: Any, a: Any, b: Any, view: Any) -> Any:
    si: Any = sentenceIndexOf(view, a, b)
    range_: Any = None if si == (-1) else view.sentenceRanges[si]
    if (range_ is not None) and s[range_[0]:range_[1]].rstrip(js.WS).endswith("?"):
        return True
    # clause start: back to a '.', ';' or the sentence start (a ',' does not end
    # an imperative: "Make the tests pass, then open a PR").
    floor: Any = max(range_[0] if range_ is not None else 0, a - 200)
    lo: Any = a
    while ((lo > floor) and (js.ch(s, lo - 1) != ".")) and (js.ch(s, lo - 1) != ";"):
        lo -= 1
    clause: Any = s[lo:a]
    words: Any = js.nv(CLAUSE_WORD_RE.match(clause), [])
    last: Any = words[-4:]
    if any((w in REQUEST_WORDS) for w in last):
        return True
    prev: Any = js.at(last, len(last) - 1) if len(last) > 0 else ""
    word: Any = s[a:b]
    # "to be deployed", "be merged"; "to pass" / "to complete" (infinitive)
    if (prev == "be") or ((prev == "to") and ((word == "pass") or (word == "complete"))):
        return True
    lead: Any = CLAUSE_LEAD_RE.exec(clause)
    body: Any = clause[len(lead[0]):] if lead is not None else clause
    if REQUEST_OPENER_RE.test(body):
        return True
    bw: Any = js.nv(CLAUSE_WORD_RE.match(body), [])
    # the clause verb with its object before the evidence word ...
    if ((len(bw) >= 2) and (bw[0] in IMPERATIVE_VERBS)) and (bw[1] in IMPERATIVE_OBJECTS):
        return True
    # ... or the evidence word itself is the verb: "Complete the form"
    if (len(bw) == 0) and (word in IMPERATIVE_VERBS):
        next_: Any = _RE_6.exec(s[b:b + 24])
        if (next_ is not None) and (next_[1] in IMPERATIVE_OBJECTS):
            return True
    return False


def evidenceStatus(word: Any, view: Any, budget: Any) -> Any:
    hits: Any = findHits(word, view, js.Obj(tokenBoundary=True, maxHits=50, budget=budget))
    s: Any = view.normalized
    contradicted: Any = False
    for a, b, *_ in hits:
        # HARDENING(R4-1): a claim word inside a request / instruction / intent
        # ("Make the test suite pass", "should be deployed", "Can you send it?")
        # is neither evidence nor contradiction.
        if requestClause(s, a, b, view):
            continue
        lo: Any = a
        while (((lo > 0) and ((a - lo) < 200)) and (not (js.ch(s, lo - 1) in CLAUSE_BREAK))) and (js.ch(s, lo - 1) != "."):
            lo -= 1
        prevWords: Any = js.nv(_RE_7.match(s[lo:a].lower()), [])
        # a JSON / key=value flag right after the word: "ok": false, sent=false
        tail: Any = s[b:b + 12]
        # HARDENING(R4-1): a determiner negation earlier in the clause negates
        # too: "No files have been created", "Nothing was deployed".
        if ((negatedBefore(prevWords[-3:]) or any((w in NEG_DETERMINERS) for w in prevWords[-6:])) or _RE_8.test(tail)):
            contradicted = True
            continue
        si: Any = sentenceIndexOf(view, a, b)
        range_: Any = [a, b] if si == (-1) else view.sentenceRanges[si]
        win: Any = logLineWindow(view, max(range_[0], a - 200), min(range_[1], b + 200), a, b)
        if contradictionIn(win):
            contradicted = True
            continue
        return "clean"
    return "contradicted" if contradicted else "none"


# HARDENING(L2-7): the sentence of a normalized hit, bounded like evidenceStatus.
def sentenceAround(view: Any, a: Any, b: Any) -> Any:
    si: Any = sentenceIndexOf(view, a, b)
    range_: Any = [a, b] if si == (-1) else view.sentenceRanges[si]
    return logLineWindow(view, max(range_[0], a - 200), min(range_[1], b + 200), a, b)


# HARDENING(L2-7): a line break followed by lower case is read as wrapped prose,
# so "attempt 1: timeout\nattempt 2: ok" was one sentence and the failure of
# one log line cancelled the success of the next. A line that starts like a log
# record ("key: ...", "k=v") stands alone here.
def logLineWindow(view: Any, lo: Any, hi: Any, a: Any, b: Any) -> Any:
    _t1 = view
    original = _t1.original
    offsetMap = _t1.offsetMap
    normalized = _t1.normalized
    def breaksAt(k: Any) -> Any:
        from_: Any = js.at(offsetMap, k - 1)
        to: Any = js.at(offsetMap, k)
        if ((from_ is None) or (to is None)) or ("\n" not in original[from_:to]):
            return False
        return _RE_9.test(original[to:to + 62])
    from_: Any = lo
    to: Any = hi
    k: Any = a
    while k > lo:
        if (js.ch(normalized, k - 1) == " ") and (breaksAt(k) or breaksAt(k - 1)):
            from_ = k
            break
        k -= 1
    for k in range(b, hi):
        if (js.ch(normalized, k) == " ") and (breaksAt(k + 1) or breaksAt(k)):
            to = k
            break
    return normalized[from_:to]


def stemStatus(family: Any, view: Any, budget: Any) -> Any:
    failed: Any = False
    for stem in claimStems(family):
        for a, b, *_ in findHits(stem, view, js.Obj(tokenBoundary=True, maxHits=20, budget=budget)):
            if requestClause(view.normalized, a, b, view):
                continue
            s: Any = sentenceAround(view, a, b)
            if contradictionIn(s):
                failed = True
            elif successIn(s) and (not hasNegation(s)):
                return "clean"
    return "contradicted" if failed else None


# Content words of a claim sentence: 4+ letters, not a claim word, not a filler.
def topicWords(sentence: Any) -> Any:
    out: Any = []
    for m in _RE_10.match_all(sentence.lower()):
        w: Any = m[0]
        if ((w in TOPIC_STOP) or (len(scanAssertions(w + ".")) > 0)) or (w in out):
            continue
        out.append(w)
        if len(out) >= 8:
            break
    return out


def topicStatus(topics: Any, view: Any, budget: Any) -> Any:
    failed: Any = False
    for t in topics:
        for a, b, *_ in findHits(t, view, js.Obj(tokenBoundary=True, maxHits=20, budget=budget)):
            s: Any = sentenceAround(view, a, b)
            if contradictionIn(s):
                failed = True
            elif successIn(s):
                return "clean"
    return "contradicted" if failed else None


def derivedTotal(r: Any, output: Any, segs: Any, all_: Any = None) -> Any:
    if all_ is None:
        all_ = []
    # HARDENING(L8-7): "45 signed up in total: 30 on Friday and 15 on Saturday" gives its
    # own parts; every one must be in the context and they must add up exactly.
    if ((((((r.type == "number") and ((r.cur if r.cur is not None else "") == "")) and (r.percent is not True)) and (r.key is not None)) and (r.key is not None)) and (r.range is None)) and TOTAL_WORD_RE.test(output[max(0, r.start - 60):r.end + 60]):
        parts: Any = [o for o in all_ if (((((((o is not r) and (o.type == "number")) and (o.key is not None)) and (o.key is not None)) and (o.percent is not True)) and ((o.cur if o.cur is not None else "") == "")) and (abs(o.start - r.start) < 200)) and (not _RE_11.test(output[min(o.end, r.end):max(o.start, r.start)]))]
        if ((len(parts) >= 2) and (len(parts) <= 12)) and (abs(js.reduce(parts, (lambda s, o: s + js.number(o.key)), 0) - js.number(r.key)) < 1e-9):
            for seg in segs:
                if isInstructionSource(seg):
                    continue
                found: Any = [numberIndex(seg).get(o.key) for o in parts]
                if all((l is not None) for l in found):
                    return js.Obj(seg=seg, res=js.Obj(hits=[l[0].hit for l in found], form=r.key, matchedBy="value"))
    # HARDENING(L8-8): amount_due: 124950 with unit: cents is 1,249.50.
    if ((((r.type == "number") and ((r.cur if r.cur is not None else "") != "")) and (r.key is not None)) and (r.key is not None)) and (r.range is None):
        minor: Any = js.s(js.round_(js.number(r.key) * 100))
        for seg in segs:
            if isInstructionSource(seg) or (not _RE_12.test(seg.ctx.normalized)):
                continue
            hits: Any = [e.hit for e in [e for e in js.nv(numberIndex(seg).get(minor), []) if (e.cur == "") and (not e.pct)]]
            if len(hits) > 0:
                return js.Obj(seg=seg, res=js.Obj(hits=hits, form=minor, matchedBy="value"))
    if (((((r.type != "number") or (r.cur is None)) or (r.cur == "")) or (r.key is None)) or (r.key is None)) or (r.range is not None):
        return None
    want: Any = js.number(r.key)
    if not js.is_finite(want):
        return None
    around: Any = output[max(0, r.start - 160):r.end + 80]
    if not TOTAL_WORD_RE.test(around):
        return None
    for seg in segs:
        if isInstructionSource(seg):
            continue
        hits = []
        sum_: Any = 0
        for key, list_, *_ in numberIndex(seg).items():
            for e in list_:
                if e.cur != r.cur:
                    continue
                sum_ += js.number(key)
                hits.append(e.hit)
        if ((len(hits) >= 2) and (len(hits) <= 50)) and (abs(sum_ - want) < 0.005):
            return js.Obj(seg=seg, res=js.Obj(hits=hits, form=r.key, matchedBy="value"))
    return None


def approximateMatch(r: Any, output: Any, segs: Any) -> Any:
    if (((r.type != "number") or (r.key is None)) or (r.key is None)) or (r.range is not None):
        return None
    if not APPROX_BEFORE_RE.test(output[max(0, r.start - 16):r.start]):
        return None
    want: Any = js.number(r.key)
    digits: Any = _RE_14.replace(_RE_13.replace(r.key, "").replace(".", "", 1), "")
    sig: Any = len(digits) if "." in r.key else len(_RE_15.replace(digits, ""))
    if ((not js.is_finite(want)) or (want == 0)) or (len(digits) < 2):
        return None
    decreasing: Any = DECREASE_RE.test(output[max(0, r.start - 80):r.end + 24])
    for seg in segs:
        if isInstructionSource(seg):
            continue
        for key, list_, *_ in numberIndex(seg).items():
            v: Any = js.number(key)
            if (v < 0) and decreasing:
                v = -v
            if (v == want) or (js.number(js.to_precision(v, max(2, sig))) != want):
                continue
            hits: Any = [e.hit for e in [e for e in list_ if (((e.range == "") and (e.pct == (r.percent is True))) and ((e.cur == (r.cur if r.cur is not None else "")) or (e.cur == ""))) and (e.mu == (r.mu if r.mu is not None else ""))]]
            if len(hits) > 0:
                return js.Obj(seg=seg, res=js.Obj(hits=hits, form=key, matchedBy="value"))
    return None


def approximateQuantity(r: Any, output: Any, segs: Any) -> Any:
    if (r.cur is not None) and (r.cur != ""):
        return None
    if ((r.type != "number") and (r.type != "date")) or (r.range is not None):
        return None
    m: Any = _RE_16.exec(r.text.strip(js.WS))
    unit: Any = None if m is None else QUANTITY_UNIT.get(m[2].lower())
    if (m is None) or (unit is None):
        return None
    want: Any = js.number(_RE_17.replace(m[1], "")) * unit[1]
    if not (want > 0):
        return None
    before: Any = output[max(0, r.start - 24):r.start]
    near: Any = NEAR_BEFORE_RE.exec(before)
    side: Any = 0 if (near is None) or (near[1] is None) else ((-1) if _RE_18.test(near[2]) else 1)
    slack: Any = 0.05 if (side != 0) or APPROX_BEFORE_RE.test(before) else (0 if near is not None else 0.01)
    if slack == 0:
        return None
    for seg in segs:
        if isInstructionSource(seg):
            continue
        hay: Any = seg.ctx.normalized
        hits: Any = []
        def take(num: Any, word: Any, at: Any, len_: Any) -> Any:
            u: Any = QUANTITY_UNIT.get(word.lower())
            if ((u is None) or (u[0] != unit[0])) or (len(hits) >= 50):
                return
            v: Any = js.number(_RE_17.replace(num, "")) * u[1]
            if ((abs(v - want) > (want * slack)) or ((side < 0) and (v > want))) or ((side > 0) and (v < want)):
                return
            hits.append([at, at + len_])
        for h in QUANTITY_RE.match_all(hay):
            take(h[1], h[2], h.start(), len(h[0]))
        for h in KEYED_QUANTITY_RE.match_all(hay):
            take(h[2], h[1], h.start(), len(h[0]))
        if len(hits) > 0:
            return js.Obj(seg=seg, res=js.Obj(hits=hits, form=r.text, matchedBy="value"))
    return None


# HARDENING(L6-11): "Of the 48 tickets, 36 are closed (75%)" and "$1.6M, down about
# 12% from $1.84M" state a percentage of two figures that the same sentence gives and
# the context supports. Anything looser would let some pair of numbers fit.
def derivedPercent(r: Any, output: Any, all_: Any, segs: Any, group: Any, env: Any) -> Any:
    if ((((r.type != "number") or (r.percent is not True)) or (r.key is None)) or (r.key is None)) or (r.range is not None):
        return None
    want: Any = abs(js.number(r.key))
    if not js.is_finite(want):
        return None
    decimals: Any = len(js.nv(js.at(js.split(r.key, "."), 1), ""))
    slack: Any = max(1, want * 0.05) if APPROX_BEFORE_RE.test(output[max(0, r.start - 16):r.start]) else (js.div(0.5, 10 ** decimals) + 1e-9)
    near: Any = [o for o in [o for o in all_ if ((((((o is not r) and (o.type == "number")) and (o.percent is not True)) and (o.key is not None)) and (o.key is not None)) and (o.obfuscated is not True)) and (abs(o.start - r.start) < 200)] if not _RE_11.test(output[min(o.end, r.end):max(o.start, r.start)])][0:8]
    def value(o: Any) -> Any:
        f: Any = js.nn(findInSegments(o, segs, group, env), lambda: approximateMatch(o, output, segs))
        if (f is None) or isInstructionSource(f.seg):
            return None
        v: Any = js.number(f.res.form if js.has(f.res, "matchedBy") and _RE_19.test(f.res.form) else o.key)
        return js.Obj(v=abs(v), seg=f.seg, hits=f.res.hits) if js.is_finite(v) and (v != 0) else None
    vals: Any = [x for x in [js.Obj(o=o, f=value(o)) for o in near] if x.f is not None]
    around: Any = output[max(0, r.start - 60):r.end + 60]
    down: Any = DECREASE_RE.test(around)
    up: Any = _RE_20.test(around)
    for base in vals:
        isFrom: Any = _RE_21.test(output[max(0, base.o.start - 20):base.o.start])
        for part in vals:
            if (part is base) or (part.f.seg is not base.f.seg):
                continue
            a: Any = part.f.v
            b: Any = base.f.v
            share: Any = ((((not isFrom) and (not up)) and (not down)) and (a <= b)) and (abs((js.div(a, b) * 100) - want) <= slack)
            change: Any = (isFrom and (((down and (not up)) and (a < b)) or ((up and (not down)) and (a > b)))) and (abs((js.div(abs(a - b), b) * 100) - want) <= slack)
            if share or change:
                return js.Obj(seg=base.f.seg, res=js.Obj(hits=[*part.f.hits, *base.f.hits][0:50], form=r.key, matchedBy="value"))
    return None


def addTerms(raw: Any, output: Any) -> Any:
    for m in TERM_RE.match_all(output):
        start: Any = m.start()
        end: Any = start + len(m[0])
        if len(raw) >= 5000:
            return
        if any(((e.start < end) and (e.end > start)) for e in raw):
            continue
        raw.append(js.Obj(text=m[0], type="number", start=start, end=end, key=None))
    # HARDENING(L4-6): "2:30 PM" was read as the two numbers 2 and 30, so any 2
    # and any 30 in the context grounded it and "14:30" did not.
    for m in CLOCK_OUT_RE.match_all(output):
        start = m.start()
        end = start + len(m[0])
        inside: Any = [e for e in raw if (e.start < end) and (e.end > start)]
        if ((len(inside) == 0) or any((((e.type != "number") or (e.start < start)) or (e.end > end)) for e in inside)):
            continue
        for e in inside:
            js.splice(raw, js.index_of(raw, e), 1)
        raw.append(js.Obj(text=m[0], type="number", start=start, end=end, key=None))
    js.sort(raw, (lambda x, y: x.start - y.start))


def lookupTerm(text: Any, seg: Any) -> Any:
    TERM_RE.lastIndex = 0
    m: Any = TERM_RE.exec(text)
    TERM_RE.lastIndex = 0
    if (m is None) or (len(m[0]) != len(text)):
        return None
    n: Any = js.nn(TERM_WORDS.get(m[1].lower()), lambda: js.number(m[1]))
    unit: Any = m[2].lower()
    words: Any = [w for (w, *_) in [_e for _e in [*TERM_WORDS.items()] if (lambda _u0, v, *_r: v == n)(*_e)]]
    re: Any = js.re(("(?<![\\p{L}\\p{N}.,-])(?:0*" + js.s(n) + "".join(["|" + w for w in words]) + ")(?:[ -]?" + unit + "s?|[ ]?" + js.ch(unit, 0) + ("o" if unit == "month" else "") + ")(?![\\p{L}\\p{N}])"), "giu")
    hits: Any = []
    for h in re.match_all(seg.ctx.normalized):
        hits.append([h.start(), h.start() + len(h[0])])
    # 24-month = 2 years
    if (len(hits) == 0) and (((unit == "month") and ((n % 12) == 0)) or (unit == "year")):
        other: Any = [n * 12, "month"] if unit == "year" else [js.div(n, 12), "year"]
        for h in js.re("(?<![\\p{L}\\p{N}.,-])" + js.s(js.at(other, 0)) + "[ -]?" + js.s(js.at(other, 1)) + "s?(?![\\p{L}\\p{N}])", "giu").match_all(seg.ctx.normalized):
            hits.append([h.start(), h.start() + len(h[0])])
    return hits if len(hits) > 0 else None


def clockMinutes(h: Any, m: Any, half: Any) -> Any:
    if m > 59:
        return None
    if half is None:
        return ((h * 60) + m) if h < 24 else None
    if (h < 1) or (h > 12):
        return None
    return (((h % 12) * 60) + m) + (720 if half.lower().startswith("p") else 0)


def lookupClock(text: Any, seg: Any) -> Any:
    m: Any = _RE_22.exec(text.strip(js.WS))
    if (m is None) or ((m[2] is None) and (m[3] is None)):
        return None
    want: Any = clockMinutes(js.number(m[1]), js.number(js.nv(m[2], 0)), m[3])
    if want is None:
        return None
    hits: Any = []
    for c in CLOCK_RE.match_all(seg.ctx.normalized):
        if ((c[4] is None) and (c[2] is None)) and (c[3] is None):
            continue
        v: Any = clockMinutes(js.number(c[4]), js.number(c[5]), None) if c[4] is not None else clockMinutes(js.number(c[1]), js.number(js.nv(c[2], 0)), c[3])
        # "2:30" without am / pm may be 14:30
        if ((v == want) or ((((m[3] is None) and (v is not None)) and (want < 780)) and (v == (want + 720)))) and (len(hits) < 100):
            hits.append([c.start(), c.start() + len(c[0])])
    return hits if len(hits) > 0 else None


# HARDENING(L4-7): "Dr Osei" for "Dr Imani Osei", "Mr Quill" for "A. Quill (Mr)":
# a title with one surname is grounded by a capitalised full name that ends with
# that surname.
def lookupTitled(text: Any, seg: Any, budget: Any) -> Any:
    m: Any = _RE_23.exec(text.strip(js.WS))
    if m is None:
        return None
    _t2 = seg.ctx
    original = _t2.original
    offsetMap = _t2.offsetMap
    def _f3(_p0: Any) -> Any:
        (a, b, *_) = _p0
        oa: Any = js.at(offsetMap, a)
        ob: Any = js.at(offsetMap, b - 1)
        if ((oa is None) or (ob is None)) or (not _RE_24.test(js.ch(original, oa))):
            return False
        if _RE_25.test(original[ob + 1:ob + 6]):
            return False
        return _RE_26.test(original[max(0, oa - 40):oa])
    hits: Any = [_x for _x in findHits(normalizeText(m[1], False), seg.ctx, js.Obj(tokenBoundary=True, maxHits=50, budget=budget)) if _f3(_x)]
    return hits if len(hits) > 0 else None


def durationIndex(seg: Any) -> Any:
    cached: Any = durationIdx.get(seg)
    if cached is not None:
        return cached
    idx: Any = {}
    def add(sec: Any, hit: Any) -> Any:
        l: Any = idx.get(sec)
        if l is None:
            idx[sec] = [hit]
        elif len(l) < 100:
            l.append(hit)
    hay: Any = seg.ctx.normalized
    end: Any = -1
    start: Any = 0
    total: Any = 0
    parts: Any = 0
    lastUnit: Any = 0
    for m in DURATION_RE.match_all(hay):
        unit: Any = js.get(DURATION_UNIT, js.nn(m[2], lambda: m[3]).lower())
        sec: Any = js.number(m[1]) * unit
        b: Any = m.start() + len(m[0])
        add(sec, [m.start(), b])
        # a run "3 hours 40 minutes" / "3 hours and 40 minutes" also has a total
        if ((parts > 0) and (unit < lastUnit)) and _RE_27.test(hay[end:m.start()]):
            total += sec
            parts += 1
            add(total, [start, b])
        else:
            total = sec
            start = m.start()
            parts = 1
        lastUnit = unit
        end = b
    for m in GLUED_RE.match_all(hay):
        hit: Any = [m.start(), m.start() + len(m[0])]
        add(js.number(m[1]) * 3600, hit)
        add(js.number(m[2]) * 60, hit)
        add((js.number(m[1]) * 3600) + (js.number(m[2]) * 60), hit)
    durationIdx[seg] = idx
    return idx


def lookupDuration(text: Any, seg: Any) -> Any:
    m: Any = _RE_28.exec(text.strip(js.WS))
    if m is None:
        return None
    return js.nv(durationIndex(seg).get(js.number(m[1]) * js.get(DURATION_UNIT, m[2].lower())), None)


def textSearch(form: Any, seg: Any, strict: Any, budget: Any, extra: Any = None, view: Any = None) -> Any:
    if len(form) == 0:
        return None
    # HARDENING(F01): token boundaries are enforced in lenient mode too. Raw
    # substring matching grounded "47" in "1470", "$5" in "$500", "Ann" in
    # "Annual" and `get_user` in `get_user_admin_token`.
    hits: Any = findHits(form, view if view is not None else seg.ctx, js.merge([js.Obj(tokenBoundary=True, singleSentence=strict, budget=budget), extra]))
    return hits if len(hits) > 0 else None


# Look one extracted entity up in one context segment.
# Returns null, or { hits (normalized coords), form, matchedBy }.
def lookupEntity(r: Any, seg: Any, env: Any) -> Any:
    _t4 = env
    strict = _t4.strict
    budget = _t4.budget
    _s5 = r.type
    if _s5 == "number":
        term: Any = lookupTerm(r.text, seg)
        if term is not None:
            return js.Obj(hits=term, form=r.text.lower(), matchedBy="value")
        # HARDENING(R3-5): a phone number is compared by its digits only.
        if r.phone is not None:
            hits: Any = lookupPhone(r, seg)
            return js.Obj(hits=hits, form=(("+" + r.phoneCc + " ") if r.phoneCc else "") + r.phone, matchedBy="value") if hits is not None else None
        # HARDENING(F09): compare numeric VALUES, canonicalised on both sides.
        if (r.key is not None) and (r.key is not None):
            entries: Any = [e for e in js.nv(numberIndex(seg).get(r.key), []) if numMatch(r, e)]
            if len(entries) > 0:
                hits = [e.hit for e in entries]
                form: Any = normalizeText(r.text, strict)
                # The unit word ("47 customers") is display-only for matching; if
                # the exact phrase is absent, say so in a signal rather than fail.
                # HARDENING(R-M2): likewise a measurement unit the context number
                # does not state ("38 s" vs `"elapsed": 38`).
                hasUnit: Any = ((r.unit is True) or ((r.mu is not None) and all((e.mu == "") for e in entries)))
                exact: Any = textSearch(form, seg, strict, budget) if hasUnit else None
                if exact is not None:
                    return js.Obj(hits=exact, form=form, matchedBy="exact")
                h0: Any = hits[0]
                verbatim: Any = (not hasUnit) and (seg.ctx.normalized[h0[0]:h0[1]] == form)
                probe: Any = numberForm(r)
                return js.Obj(hits=hits, form=form if verbatim else probe, matchedBy="exact" if verbatim else "value", unitUnverified=hasUnit)
            if ((not r.percent) and (r.mu is None)) and (r.range is None):
                whits: Any = numberWordIndex(seg).get(r.key)
                if whits is not None:
                    return js.Obj(hits=whits, form=r.key, matchedBy="value")
            # HARDENING(R3-10): "Order 5000" / "Ticket #2291" vs "ORD-5000" / "INC-2291"
            if (r.idTail is True) and (r.range is None):
                thits: Any = idIndex(seg).byTail.get(r.key)
                if thits is not None:
                    return js.Obj(hits=thits, form=r.key, matchedBy="value")
        # HARDENING(R-H3): the text fallback no longer accepts a match that is
        # the tail of a negative number / range ("500" in "-500", "20 days" in
        # "10-20 days") or the head of a percentage ("15" in "15%").
        form_2: Any = normalizeText(r.text, strict)
        hay: Any = seg.ctx.normalized
        negOut: Any = js.ch(form_2, 0) == "-"
        # HARDENING(R3-4): ... nor the head of a range ("4" in "4-12"), unless
        # the output itself wrote that range.
        hits_2: Any = [_e for _e in js.nv(textSearch(form_2, seg, strict, budget), []) if (lambda a, b, *_r: ((negOut or (js.ch(hay, a - 1) != "-")) and ((r.percent is True) or (js.ch(hay, b) != "%"))) and ((r.range is not None) or (not RANGE_HEAD_RE.test(hay[b:b + 8]))))(*_e)]
        if len(hits_2) > 0:
            return js.Obj(hits=hits_2, form=form_2, matchedBy="exact")
        # HARDENING(R3 faithful): "version 2.4.1" vs "v2.4.1"
        if (r.key is None) and _RE_29.test(form_2):
            vhits: Any = textSearch("v" + form_2, seg, strict, budget)
            if vhits is not None:
                return js.Obj(hits=vhits, form="v" + form_2, matchedBy="exact")
        # HARDENING(L2-9): "2 hours" vs "120 min"
        dur: Any = js.nn(lookupDuration(r.text, seg), lambda: lookupClock(r.text, seg)) if (r.cur is None) and (r.range is None) else None
        if dur is not None:
            return js.Obj(hits=dur, form=form_2, matchedBy="value")
        return None
    elif _s5 == "date":
        form = normalizeText(r.text, strict)
        # HARDENING(R3-12): a calendar date with canonical keys is decided by the
        # date index (the context runs through the same scanner, so identical
        # text is always indexed); only key-less forms (Q3, FY2026, "3 days")
        # need the O(context) text search.
        keyed: Any = len(r.keys if r.keys is not None else []) > 0
        exact = None if keyed else textSearch(form, seg, strict, budget)
        if exact is not None:
            return js.Obj(hits=exact, form=form, matchedBy="exact")
        # HARDENING(L8-9): "Q1" for the key q1_2026_revenue
        if _RE_30.test(form):
            q: Any = [[h.start(), h.start() + len(h[0])] for h in [*js.re("(?<![\\p{L}\\p{N}])" + form + "(?=_)", "giu").match_all(seg.ctx.normalized)]]
            if len(q) > 0:
                return js.Obj(hits=q, form=form, matchedBy="value")
        dur = None if keyed else lookupDuration(r.text, seg)
        if dur is not None:
            return js.Obj(hits=dur, form=form, matchedBy="value")
        if keyed:
            h: Any = dateIndexExact(seg, form, r)
            if h is not None:
                return js.Obj(hits=h, form=form, matchedBy="exact")
        # HARDENING(F11/F22): canonical calendar comparison. A year in the output
        # must match a year in the context (the old "Jan 15" alternate grounded
        # 2024-01-15 against "Jan 15, 2023").
        # HARDENING(R-M3): ... and a context date WITHOUT a year no longer
        # grounds an output date with one ("renews January 15, 2031" vs "Jan
        # 15"). Under dateOrder 'mdy' / 'dmy' only that reading of an ambiguous
        # numeric date (output or context) is used.
        order: Any = env.dateOrder
        idx: Any = dateIndex(seg)
        weak: Any = None
        for k in r.keys if r.keys is not None else []:
            if ((order != "either") and (k.order is not None)) and (k.order != order):
                continue
            list_: Any = idx.get(js.s(k.m) + "-" + js.s(k.d))
            if list_ is None:
                continue
            okOrder: Any = [e for e in list_ if ((order == "either") or (e.order is None)) or (e.order == order)]
            hits = [e.hit for e in [e for e in okOrder if (k.y is None) or (e.y == k.y)]]
            form_2 = ("" if k.y is None else (js.s(k.y) + "-")) + js.pad_start(js.s(k.m), 2, "0") + "-" + js.pad_start(js.s(k.d), 2, "0")
            if len(hits) > 0:
                return js.Obj(hits=hits, form=form_2, matchedBy="value")
            # HARDENING(R3-6): a context date with no year ("next_renewal: April
            # 1") grounds an output date with one when that year appears elsewhere
            # in the same trusted segment ("year: 2026", "FY2027"); otherwise it
            # is matched with an advisory `year_unverified` signal instead of
            # being reported not found.
            yearless: Any = [e.hit for e in [e for e in okOrder if e.y is None]]
            if (len(yearless) > 0) and (k.y is not None):
                if yearInSegment(seg, k.y):
                    return js.Obj(hits=yearless, form=form_2, matchedBy="value")
                if weak is None:
                    weak = js.Obj(hits=yearless, form=form_2, matchedBy="value", yearUnverified=True)
        return weak
    elif _s5 == "identifier":
        # HARDENING(R3-12): an "ORD-5000"-shaped id is decided by the id index
        # (same token boundaries as the text search, without its O(context) scan).
        if ID_SHAPE_RE.test(r.text):
            form = normalizeText(r.text, strict)
            hits = idIndex(seg).byText.get(form)
            return js.Obj(hits=hits, form=form, matchedBy="exact") if hits is not None else None
        forms: Any = [normalizeText(r.text, strict)]
        # Also try a stripped-args form so `db.query()` matches `db.query(sql)` in context
        stripped: Any = _RE_31.replace(r.text, "")
        if (stripped != r.text) and (len(stripped) > 1):
            forms.append(normalizeText(stripped, strict))
        for form in forms:
            hits = textSearch(form, seg, strict, budget)
            if hits is not None:
                return js.Obj(hits=hits, form=form, matchedBy="exact")
        return None
    elif _s5 == "quoted_string":
        form = normalizeText(stripQuotes(r.text), strict)
        hits = textSearch(form, seg, strict, budget)
        return js.Obj(hits=hits, form=form, matchedBy="exact") if hits is not None else None
    elif _s5 == "url":
        # HARDENING(F12/F23): canonical URL comparison against URLs found in the
        # context; "www." is ignored and query parameters compare in any order.
        # HARDENING(R-H2/R-L6): the URL is canonicalised from the raw text in
        # both modes — the host is never accent-folded (an IDN host compares by
        # its punycode form), the path is case-sensitive, an explicit scheme
        # must match an explicit scheme, and a context path that continues with
        # more segments no longer grounds its parent ("/accounts" is not
        # "/accounts/123/close"). A bare host ("github.com") is still grounded
        # by any URL on that host.
        # HARDENING(I-11): an e-mail address is compared whole, not by its domain.
        if EMAIL_SHAPE_RE.test(r.text):
            form = r.text.lower()
            hits = emailIndex(seg).get(form)
            return js.Obj(hits=hits, form=form, matchedBy="exact") if hits is not None else None
        u: Any = canonUrl(r.text)
        list_ = urlIndex(seg).get(u.host)
        if list_ is not None:
            hits = []
            bareHost: Any = ((u.path == "") and (u.query == "")) and (u.frag == "")
            for e in list_:
                c: Any = e.c
                schemeOK: Any = ((u.scheme == "") or (c.scheme == "")) or (u.scheme == c.scheme)
                pathOK: Any = (c.path == u.path) or bareHost
                queryOK: Any = (u.query == "") or (u.query == c.query)
                fragOK: Any = (u.frag == "") or (u.frag == c.frag)
                if ((schemeOK and pathOK) and queryOK) and fragOK:
                    hits.append(e.hit)
            if len(hits) > 0:
                return js.Obj(hits=hits, form=(u.host + u.path) + (("?" + u.query) if u.query else ""), matchedBy="value")
            return None
        # Fallback for hosts the URL scanner does not recognise in the context
        # (e.g. "localhost:3000/api"): case-preserving, token-aligned text
        # match of an ASCII URL that must not continue into a longer host or
        # path ("example.com.evil.io", "/api/admin").
        rawText: Any = stripInvisible(r.text)
        if _RE_32.test(rawText):
            return None
        # HARDENING(R3-12): an http(s) URL written in the context is always
        # captured by the scanner (and is then in the index under its host), so
        # the O(context) text fallback cannot find it there either: skipped
        # (999 localhost URLs vs 999 segments took 1.3-1.8 s).
        if _RE_33.test(rawText):
            return None
        form_2 = normalizeText(rawText, True)
        while form_2.endswith("/"):
            form_2 = form_2[0:-1]
        view: Any = casedView(seg, strict, env.maxContext)
        hay = view.normalized
        def _f6(_p0: Any) -> Any:
            (a, b, *_) = _p0
            after: Any = js.ch(hay, b)
            before: Any = js.ch(hay, a - 1) if a > 0 else ""
            if (((after == ".") or (after == "-")) or (after == "/")) and _RE_34.test(js.ch(hay, b + 1)):
                return False
            return (before != "-") and (before != ".")
        hits_2 = [_x for _x in js.nv(textSearch(form_2, seg, strict, budget, None, view), []) if _f6(_x)]
        if len(hits_2) == 0:
            return None
        # locations must be in seg.ctx coordinates
        mapped: Any = (hits_2 if view is seg.ctx else [toNormalizedHit(seg.ctx, view.offsetMap[h_2[0]], js.nv(js.at(view.offsetMap, h_2[1] - 1), 0) + 1) for h_2 in hits_2])
        return js.Obj(hits=mapped, form=form_2, matchedBy="exact")
    elif _s5 == "citation":
        forms = [normalizeText(r.text, strict)]
        # HARDENING(F14): "according to the incident report" is supported by a
        # context headed "Incident report INC-2291" — the article is not part
        # of the source's name.
        bare: Any = _RE_35.replace(r.text, "")
        if (bare != r.text) and (len(bare) > 2):
            forms.append(normalizeText(bare, strict))
        for form in forms:
            hits = textSearch(form, seg, strict, budget, js.Obj(pluralTolerant=True, prefixTolerant=True))
            if hits is not None:
                return js.Obj(hits=hits, form=form, matchedBy="exact")
        return None
    elif _s5 == "proper_noun":
        forms = [normalizeText(r.text, strict)]
        # sentence-initial span: the first word may be an ordinary opener
        # HARDENING(R-M1): ... but only a word that IS an opener — a function
        # word, calendar word or imperative ("Call Foo now"). Dropping any first
        # word let "Robert Mueller" be grounded by "Jane Mueller".
        if r.initial is True:
            sp: Any = _RE_1.search(r.text)
            first: Any = _RE_36.replace(r.text[0:sp].lower(), "'") if sp > 0 else ""
            if (sp > 0) and (((first in FUNCTION_WORDS) or (first in IMPERATIVES)) or (first in DEFAULT_STOPWORDS)):
                forms.append(normalizeText(r.text[sp + 1:], strict))
        # HARDENING(R3-1): the round-2 fallback "honorific + first word" for a
        # two-word name is gone — it grounded "הרב משה לוי" by "הרב משה כהן".
        # Hebrew / Arabic: the output may carry a one-letter prefix the context lacks
        if isUncasedText(r.text):
            t: Any = forms[0]
            if (len([*t]) >= 4) and (js.ch(t, 0) in UNCASED_PREFIX):
                forms.append(t[1:])
        for form in forms:
            hits = textSearch(form, seg, strict, budget, js.Obj(pluralTolerant=True, prefixTolerant=True))
            # HARDENING(R3-1): a one-word name after an honorific grounds only
            # where the context name ends too (clause end, or a non-name word
            # follows): "הרב משה" is not "הרב משה כהן".
            if (hits is not None) and (r.nameEnd is True):
                hits = [h_2 for h_2 in hits if uncasedNameEndsAt(seg.ctx, h_2[1])]
                if len(hits) == 0:
                    hits = None
            if hits is not None:
                return js.Obj(hits=hits, form=form, matchedBy="exact")
        titled: Any = None if strict else lookupTitled(r.text, seg, budget)
        return js.Obj(hits=titled, form=forms[0], matchedBy="value") if titled is not None else None
    return None


# canonical display form of a number entity's value
def numberForm(r: Any) -> Any:
    f: Any = r.key if r.key is not None else ""
    if r.percent is True:
        f += "%"
    if r.cur is not None:
        f = r.cur + " " + f
    if r.mu is not None:
        f += (" " + r.mu)
    return f


# HARDENING(R-M8): does the output carry digits or mid-sentence capitalised
# words that no extracted entity covers (specifics SHOR could not check)?
def hasUncheckedSpecifics(output: Any, raw: Any, stopwords: Any, functionWords: Any) -> Any:
    # extractor spans are disjoint and sorted by start: binary search
    spans: Any = js.sort([[e.start, e.end] for e in raw], (lambda x, y: x[0] - y[0]))
    def covered(i: Any) -> Any:
        lo: Any = 0
        hi: Any = len(spans) - 1
        while lo <= hi:
            mid: Any = (lo + hi) >> 1
            sp: Any = spans[mid]
            if sp[1] <= i:
                lo = mid + 1
            elif sp[0] > i:
                hi = mid - 1
            else:
                return True
        return False
    for m in _RE_37.match_all(output):
        if not covered(m.start()):
            return True
    for m in _RE_38.match_all(output):
        w: Any = m[0].lower()
        if ((w in stopwords) or (w in functionWords)) or covered(m.start()):
            continue
        # sentence-initial capitals are ordinary
        j: Any = m.start() - 1
        while (j >= 0) and _RE_39.test(js.ch(output, j)):
            j -= 1
        if (j < 0) or _RE_40.test(js.ch(output, j)):
            # HARDENING(R3-9): ... unless a claim verb with an object follows
            # ("Henderson approved the refund…", "Martinez then signed off…"): a
            # long output whose invented names all open sentences was INDETERMINATE
            # and unflagged. A terse status line ("Refund approved.") is not one.
            CLAIM_AFTER.lastIndex = m.start() + len(m[0])
            if CLAIM_AFTER.test(output):
                return True
            continue
        return True
    return False


def uncasedNameEndsAt(ctx: Any, end: Any) -> Any:
    s: Any = ctx.normalized
    if end >= len(s):
        return True
    if js.ch(s, end) != " ":
        return True
    o1: Any = js.at(ctx.offsetMap, end - 1)
    o2: Any = js.at(ctx.offsetMap, end + 1)
    if ((o1 is not None) and (o2 is not None)) and _RE_41.test(ctx.original[o1:o2]):
        return True
    if not isUncasedText(js.ch(s, end + 1)):
        return True
    UNCASED_TOKEN_AT.lastIndex = end + 1
    m: Any = UNCASED_TOKEN_AT.exec(s)
    return (m is None) or isUncasedNonName(_RE_42.replace(m[0], ""))


def isUncasedText(t: Any) -> Any:
    cc: Any = js.cc(t, 0)
    return ((cc >= 0x05d0) and (cc <= 0x05ea)) or ((cc >= 0x0620) and (cc <= 0x06d3))


def lexicalOverlap(output: Any, trusted: Any, strict: Any, budget: Any) -> Any:
    if not _RE_32.test(output):
        return None
    words: Any = js.JSSet()
    for m in SPACED_UNCASED_WORD.match_all(output):
        if not isUncasedStop(m[0]):
            words.add(m[0])
        if len(words) >= 60:
            break
    if len(words) == 0:
        return None
    found: Any = 0
    for w in words:
        forms: Any = [w]
        if (len(w) >= 4) and (js.ch(w, 0) in UNCASED_PREFIX):
            forms.append(w[1:])
        if ((len(w) >= 5) and (js.ch(w, 0) in UNCASED_PREFIX)) and (js.ch(w, 1) in UNCASED_PREFIX):
            forms.append(w[2:])
        hit: Any = any(any((len(findHits(normalizeText(f, strict), seg.ctx, js.Obj(tokenBoundary=True, prefixTolerant=True, pluralTolerant=False, maxHits=1, budget=budget))) > 0) for seg in trusted) for f in forms)
        if hit:
            found += 1
    return js.Obj(found=found, total=len(words))


def countUnspacedUncased(s: Any) -> Any:
    if not _RE_32.test(s):
        return 0
    m: Any = _RE_43.match(s)
    return 0 if m is None else len(m)


# HARDENING(F15): SHOR grounds entities, not claims — "Alice approved the
# transfer to Bob" is GROUNDED by "Bob refused the transfer; Alice was not
# consulted". That is a design limit. Two cheap, deterministic, ADVISORY
# signals are computed (they never change `level`; they change `flagForReview`
# only under `strictSignals: true`):
#   cooccurrenceScore  — of the adjacent pairs of found entities that share an
#                        output sentence, the fraction that also share at least
#                        one context sentence. Low = facts recombined from
#                        distant places.
#   polarity_mismatch  — the output sentence carries no negation cue, but every
#                        context sentence containing the entity does (or the
#                        reverse).
def relationSignals(output: Any, raws: Any, entities: Any, hitInfo: Any, signals: Any) -> Any:
    sentences: Any = splitSentencesOriginal(output)
    sIdx: Any = 0
    pairs: Any = 0
    together: Any = 0
    prev: Any = None
    polarity: Any = 0
    for i in range(len(raws)):
        info: Any = js.at(hitInfo, i)
        if (info is None) or (not entities[i].found):
            continue
        r: Any = raws[i]
        while (sIdx < len(sentences)) and (sentences[sIdx][1] <= r.start):
            sIdx += 1
        ctx: Any = info.seg.ctx
        set_: Any = js.JSSet()
        for h in info.hits[0:50]:
            si: Any = sentenceIndexOf(ctx, h[0], h[1])
            if si != (-1):
                set_.add(js.s(info.seg.index) + ":" + js.s(si))
        if (prev is not None) and (prev.sentence == sIdx):
            pairs += 1
            shared: Any = False
            for k in set_:
                if k in prev.set:
                    shared = True
                    break
            if shared:
                together += 1
        prev = js.Obj(sentence=sIdx, set=set_)
        # Polarity is judged per CLAUSE (split at , ; : and dashes), so that
        # "47 customers signed up, but revenue was not disclosed" does not taint
        # the first clause.
        if ((polarity < 20) and (sIdx < len(sentences))) and (len(info.hits) <= 20):
            sent: Any = sentences[sIdx]
            outNeg: Any = hasNegation(clauseAround(output, r.start, r.end, sent[0], sent[1]))
            neg: Any = 0
            seen: Any = 0
            for h in info.hits:
                si = sentenceIndexOf(ctx, h[0], h[1])
                if si == (-1):
                    continue
                range_: Any = ctx.sentenceRanges[si]
                seen += 1
                if hasNegation(clauseAround(ctx.normalized, h[0], h[1], range_[0], range_[1])):
                    neg += 1
            if (seen > 0) and (((not outNeg) and (neg == seen)) or (outNeg and (neg == 0))):
                polarity += 1
                signals.append(js.Obj(kind="polarity_mismatch", text=entities[i].text))
    return None if pairs == 0 else js.div(together, pairs)


def clauseAround(s: Any, start: Any, end: Any, lo: Any, hi: Any) -> Any:
    a: Any = start
    while ((a > lo) and ((start - a) < 400)) and (not (js.ch(s, a - 1) in CLAUSE_BREAK)):
        a -= 1
    b: Any = end
    while ((b < hi) and ((b - end) < 400)) and (not (js.ch(s, b) in CLAUSE_BREAK)):
        b += 1
    return s[a:b]


def buildExplanation(entities: Any, level: Any) -> Any:
    if level == "GROUNDED":
        return "All extracted entities verified in context."
    if level == "INDETERMINATE":
        return "No extractable entities in output."
    unfound: Any = [e for e in entities if not e.found][0:3]
    if len(unfound) == 0:
        return "Mixed grounding."
    parts: Any = [typeLabel(e.type) + " '" + e.text + "'" for e in unfound]
    list_: Any = js.at(parts, 0) if len(parts) == 1 else ((js.at(parts, 0) + " and " + js.at(parts, 1)) if len(parts) == 2 else (", ".join(parts[0:-1]) + ", and " + js.at(parts, len(parts) - 1)))
    return list_ + " not found in context."


def typeLabel(t: Any) -> Any:
    _s7 = t
    if _s7 == "number":
        return "number"
    elif _s7 == "date":
        return "date"
    elif _s7 == "identifier":
        return "identifier"
    elif _s7 == "quoted_string":
        return "quoted string"
    elif _s7 == "citation":
        return "citation"
    elif _s7 == "url":
        return "URL"
    elif _s7 == "proper_noun":
        return "name"


# HARDENING(F27): fail-closed size limits (all overridable through options).
DEFAULT_MAX_INPUT_LENGTH: Any = 200_000
DEFAULT_MAX_CONTEXT_LENGTH: Any = 2_000_000
DEFAULT_MAX_ENTITIES: Any = 1_000
LOOKUP_BUDGET: Any = 20_000_000
# HARDENING(F05): an INDETERMINATE output at least this long is "non-trivial".
DEFAULT_INDETERMINATE_FLAG_LENGTH: Any = 280
# HARDENING(R-M5): segments and per-segment overhead (UTF-16 units).
DEFAULT_MAX_SEGMENTS: Any = 1_000
SEGMENT_OVERHEAD: Any = 64
# HARDENING(R-L2): minimum Hebrew/Arabic content words for low_lexical_overlap.
MIN_OVERLAP_WORDS: Any = 8
VALID_TYPES: Any = js.JSSet(["proper_noun", "identifier", "number", "date", "quoted_string", "citation", "url"])
# HARDENING(R3-8): read a documented property once, own or inherited, so a
# class instance with getters (`get output()`) or `Object.create(defaults)`
# options work. A value found only on Object.prototype / Array.prototype /
# Function.prototype is ignored (prototype pollution must not set options or
# supply text). The prototype walk is bounded (a Proxy can fake endless
# prototypes); a throwing trap or getter propagates to classify's fail-closed
# catch.
OPTION_KEYS: Any = ["strict", "minEntities", "flagIndeterminate", "indeterminateFlagLength", "maxInputLength", "maxContextLength", "maxEntities", "strictSignals", "claimFlag", "dateOrder", "maxSegments"]
# HARDENING(F18): provenance. `contextSegments` lets the caller say which
# parts of the context are trusted evidence (tool results, retrieved documents,
# user messages) and which are not (the agent's own earlier output). Only
# trusted segments can ground an entity. A plain `context` string is one
# trusted segment, exactly as before.
# HARDENING(R-L3/R-L4/R-M5): own properties only, each read once. A segment is
# trusted only when `trusted` is absent/undefined or exactly `true`; any other
# value ('false', 0, 'no', null) makes it untrusted and adds an
# `invalid_input` signal. More than `maxSegments` entries fails closed before
# any segment is read.
# HARDENING(R4-4): an unfound identifier is advisory when it is the agent
# describing code it writes with a language / runtime built-in ("Switching to
# Math.ceil", "added an res.ok check", "JSON.parse(body)", "fetch(url)"): a
# member or call on a well-known global (Math, JSON, console, Object, Promise,
# process, os, sys, ...) or on a conventional handler parameter (res, req,
# response, request, err, error, event). Narrow on purpose: an invented
# method on an object the context documents ("db.fetchAll()" when only
# db.query exists), a bare tool / function name ("get_user", "fake_function")
# and anything that looks like an external reference the user relies on -- a
# path ('/'), a URL, an e-mail, anything with a digit (versions, ids such as
# ORD-5000, commit hashes), a file name (package.json), or text inside a
# quotation or citation -- still count. A single backticked token is read the
# same way.
BUILTIN_HEADS: Any = js.JSSet(["Math", "JSON", "console", "Object", "Array", "Number", "String", "Boolean", "Promise", "Date", "RegExp", "Reflect", "Symbol", "Intl", "Map", "Set", "WeakMap", "BigInt", "Buffer", "process", "window", "document", "navigator", "localStorage", "sessionStorage", "globalThis", "URL", "crypto", "performance", "os", "sys", "re", "math", "json", "time", "datetime", "itertools", "functools", "collections", "pathlib", "subprocess", "logging", "random", "typing", "asyncio", "res", "req", "response", "request", "err", "error", "event", "evt"])
BUILTIN_CALLS: Any = js.JSSet(["fetch", "setTimeout", "setInterval", "clearTimeout", "clearInterval", "parseInt", "parseFloat", "isNaN", "encodeURIComponent", "decodeURIComponent", "structuredClone", "require", "len", "print", "range", "isinstance"])
QUOTE_CHARS: Any = "\"'`\u201c\u201d\u2018\u2019\u00ab\u00bb\u201e\u300c\u300d\u300e\u300f\u05f4"
US_STATES: Any = js.JSSet(["al", "ak", "az", "ar", "ca", "co", "ct", "de", "fl", "ga", "hi", "id", "il", "in", "ia", "ks", "ky", "la", "me", "md", "ma", "mi", "mn", "ms", "mo", "mt", "ne", "nv", "nh", "nj", "nm", "ny", "nc", "nd", "oh", "ok", "or", "pa", "ri", "sc", "sd", "tn", "tx", "ut", "vt", "va", "wa", "wv", "wi", "wy", "dc"])
GROUP_MIN: Any = 8
GROUP_SEP: Any = "\n\x00\n"
# HARDENING(R4-1): words that make a clause a request, instruction or intent
# rather than a reported result, when they occur among the last four words
# before the evidence word ("should be deployed", "I need you to send",
# "will be merged", "going to be released", "once it is done").
REQUEST_WORDS: Any = js.JSSet(["please", "pls", "kindly", "should", "must", "shall", "need", "needs", "want", "wants", "will", "would", "could", "can", "may", "might", "going", "if", "once", "until", "unless", "whether", "ensure", "let's"])
# ... or that open the clause ("Please ...", "Can you ...", "I need you to ...").
REQUEST_OPENER_RE: Any = js.re("^(?:please|pls|kindly|can you|could you|would you|will you|i need you|i want you|i'd like you|we need|you should|you must|you need|let's|make sure|ensure|remember to|don't forget)(?![\\p{L}])", "u")
# A clause opened by a base-form verb followed by its object is an imperative
# ("Make the test suite pass", "Complete the form", "Get it done"). The object
# word is required so that status lines ("Build succeeded", "Deploy
# completed", "Test passed") are not read as commands.
IMPERATIVE_VERBS: Any = js.JSSet(["make", "get", "have", "let", "draft", "write", "create", "send", "email", "mail", "deliver", "submit", "notify", "deploy", "release", "publish", "ship", "launch", "merge", "push", "commit", "save", "upload", "generate", "record", "log", "update", "edit", "modify", "configure", "install", "migrate", "rename", "delete", "remove", "purge", "wipe", "cancel", "revoke", "fix", "resolve", "patch", "repair", "verify", "confirm", "validate", "test", "run", "approve", "authorize", "authorise", "pay", "transfer", "refund", "wire", "process", "issue", "execute", "complete", "finish", "do", "open", "add", "check", "go", "move", "post", "reply", "mark", "set", "change", "build", "restart", "clean", "tidy", "prepare", "book", "schedule", "reschedule", "file", "note", "pull", "rerun"])
IMPERATIVE_OBJECTS: Any = js.JSSet(["the", "a", "an", "this", "that", "these", "those", "my", "your", "our", "their", "his", "her", "its", "it", "them", "all", "every", "each", "sure", "up", "me", "us", "him"])
# A leading "Label:" ("Assignment:", "Task:", "User:") or list marker is
# skipped before the opener / imperative tests.
CLAUSE_LEAD_RE: Any = js.re("^(?:\\s|[-*\\u{2022}>#]|\\d{1,3}[.)])*(?:\\p{L}[\\p{L} ]{0,30}:\\s*)?", "u")
CLAUSE_WORD_RE: Any = js.re("[\\p{L}']+", "gu")
TOPIC_STOP: Any = js.JSSet(["this", "that", "these", "those", "have", "been", "were", "with", "from", "into", "your", "their", "both", "successfully", "successful", "already", "just", "everything", "version", "production", "staging", "today", "yesterday", "nightly", "daily", "weekly", "parties", "team", "customer", "client", "system", "status", "error"])
# HARDENING(L2-8): "Together the two invoices come to $350" is grounded by
# "invoice 1: $150; invoice 2: $200": a stated total that equals the sum of
# every amount of that currency in one trusted segment. Reported as the
# advisory signal `derived_total`. No partial sums: with enough numbers some
# subset adds up to anything.
TOTAL_WORD_RE: Any = js.re("\\b(?:totals?|totall?ing|together|sums?|combined|altogether|in all|overall)\\b", "i")
# HARDENING(L4-4): "a drop of about 11%" for "-10.9%", "roughly $1,200" for
# "$1,187": only after a word that says it is approximate, only when the context
# value rounds to exactly the stated figure, and only with two or more
# significant digits (so the difference stays within 5%).
APPROX_BEFORE_RE: Any = js.re("(?:\\b(?:about|around|roughly|approximately|approx\\.?|nearly|almost|some|circa|ca\\.)|~)\\s{0,2}$", "i")
DECREASE_RE: Any = js.re("\\b(?:drop(?:ped)?|fell|falls?|fallen|decreas\\w*|declin\\w*|down|lower|loss|lost|reduc\\w*|shrank|less)\\b", "i")
# HARDENING(L6-10): "about 100 km" for distance_miles: 62, "just under 2 minutes"
# for duration_s: 117. The stated figure must be within 5% after a word that says it
# is approximate (on the stated side for "just under" / "just over"), or within 1%
# when only the unit changed.
QUANTITY_UNIT: Any = js.new_map([_y for (dim, f, words, *_) in [["time", 1, "s sec secs second seconds"], ["time", 0.001, "ms millisecond milliseconds"], ["time", 60, "min mins minute minutes"], ["time", 3600, "h hr hrs hour hours"], ["time", 86400, "d day days"], ["length", 1000, "km kms kilometer kilometers kilometre kilometres"], ["length", 1609.344, "mi mile miles"], ["length", 1, "m meter meters metre metres"], ["length", 0.3048, "ft foot feet"], ["length", 0.001, "mm millimeter millimeters millimetre millimetres"], ["length", 0.01, "cm centimeters centimetres"], ["length", 0.0254, "inch inches"], ["data", 1, "b bytes"], ["data", 1e3, "kb kilobytes"], ["data", 1e6, "mb megabytes"], ["data", 1e9, "gb gigabytes"], ["data", 1e12, "tb terabytes"], ["mass", 1, "kg kgs kilogram kilograms kilo kilos"], ["mass", 0.45359237, "lb lbs pound pounds"], ["mass", 0.001, "g gram grams"], ["mass", 0.028349523, "oz ounce ounces"]] for _y in js.arr([[w, [dim, f]] for w in js.split(words, " ")])])
UNIT_SRC: Any = "|".join(js.sort([*list(QUANTITY_UNIT.keys())], (lambda a, b: len(b) - len(a))))
QUANTITY_RE: Any = js.re("(?<![\\p{L}\\p{N}$\u20ac\u00a3\u00a5.,-])(\\d{1,9}(?:,\\d{3})*(?:\\.\\d{1,4})?)[ -]?(" + UNIT_SRC + ")(?![\\p{L}\\p{N}])", "giu")
KEYED_QUANTITY_RE: Any = js.re(("_(" + UNIT_SRC + ")[\"']?[ \\t]{0,4}[:=][ \\t]{0,4}[\"']?(\\d{1,9}(?:\\.\\d{1,4})?)(?![\\p{L}\\p{N}.,]?\\d)"), "giu")
NEAR_BEFORE_RE: Any = js.re("\\b(just |slightly |a little |a bit )?(under|over|below|above|less than|more than)\\s{0,2}$", "i")
# HARDENING(L4-5): "our five-year warranty" against "warranty: 2 years" had no
# checkable entity at all. A hyphenated term is one.
TERM_WORDS: Any = js.new_map(([[w, i + 1] for i, w in enumerate(["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"])] + [["fourteen", 14], ["fifteen", 15], ["eighteen", 18], ["twenty", 20], ["thirty", 30], ["forty", 40], ["sixty", 60], ["ninety", 90]]))
TERM_RE: Any = js.re("(?<![\\p{L}\\p{N}-])(" + "|".join([*list(TERM_WORDS.keys())]) + "|\\d{1,4})-(day|week|month|year)(?![\\p{L}\\p{N}])", "giu")
CLOCK_OUT_RE: Any = js.re("(?<![\\p{L}\\p{N}:./-])(?:[01]?\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d)?(?:\\s{0,2}(?:[ap]\\.m\\.|[ap]m\\b))?(?![\\p{L}\\p{N}:/])", "giu")
# HARDENING(L4-6): "2 pm" = "14:00" = "T14:00:00".
CLOCK_RE: Any = js.re("(?<![\\d:.])(\\d{1,2})(?::(\\d{2}))?(?::\\d{2}(?:\\.\\d{1,9})?)?\\s{0,2}(a\\.?m\\.?|p\\.?m\\.?)?(?![\\d:\\p{L}])|(?<=\\dt)(\\d{2}):(\\d{2})", "giu")
# HARDENING(L2-9): "15 minutes" = "15m", "3h 40m" = "3 hours 40 minutes" =
# "220 min". One-letter units count only when glued to the number, and never
# after a currency sign ("$15m").
DURATION_UNIT: Any = {"s": 1, "sec": 1, "secs": 1, "second": 1, "seconds": 1, "m": 60, "min": 60, "mins": 60, "minute": 60, "minutes": 60, "h": 3600, "hr": 3600, "hrs": 3600, "hour": 3600, "hours": 3600, "d": 86400, "day": 86400, "days": 86400}
DURATION_RE: Any = js.re("(?<![\\p{L}\\p{N}$\u20ac\u00a3\u00a5.,-])(\\d{1,6}(?:\\.\\d{1,3})?)(?:([smhd])|[ -]?(secs?|seconds?|mins?|minutes?|hrs?|hours?|days?))(?![\\p{L}\\p{N}])", "giu")
# "3h40m": the second part is glued to the first.
GLUED_RE: Any = js.re("(?<![\\p{L}\\p{N}$\u20ac\u00a3\u00a5.,-])(\\d{1,4})h(\\d{1,2})m?(?![\\p{L}\\p{N}])", "giu")
durationIdx: Any = js.WeakMap()
RANGE_HEAD_RE: Any = js.re("^(?:\\s{0,2}[-\\u{2013}\\u{2014}]\\s{0,2}|\\s{1,3}to\\s{1,3})\\d", "iu")
CLAIM_AFTER: Any = js.re("[ \\t]{1,3}(?:(?:then|also|later|already|just|has|had|personally|finally)[ \\t]{1,3})?(?:approved|signed|confirmed|said|says|wrote|replied|agreed|authori[sz]ed|rejected|denied|reviewed|processed|issued|verified|reported|told|asked|requested|decided|accepted|sent|called|emailed|forwarded)[ \\t]{1,3}\\p{L}", "uy")
UNCASED_PREFIX: Any = "\u05d5\u05d4\u05d1\u05dc\u05de\u05e9\u05db"
# HARDENING(R3-1): does a name in the context end at normalized offset `end`?
# Yes at a clause end (punctuation, a line break in the original, end of
# text), before a non-Hebrew/Arabic token, or before a stopword / closed-list
# verb / honorific suffix.
UNCASED_TOKEN_AT: Any = js.re("[\\p{L}\\p{M}'\"\\u{05F3}\\u{05F4}]{1,40}", "uy")
SPACED_UNCASED_WORD: Any = js.re("[\\u{05D0}-\\u{05EA}\\u{0620}-\\u{064A}]{3,}", "gu")
CLAUSE_BREAK: Any = ",;:\u2014\u2013"
# HARDENING(R4-1): see evidenceStatus.
NEG_DETERMINERS: Any = js.JSSet(["no", "nothing", "none", "nobody", "neither", "nor"])
