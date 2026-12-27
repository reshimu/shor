# Generated from src/signals.ts by scripts/python-port/ts2py.cjs. Do not edit: change the
# TypeScript source and run the generator again.
from __future__ import annotations

from typing import Any

from . import _js as js
from .extractor import splitSentencesOriginal

_RE_1 = js.re("([a-z0-9])([A-Z])", "g")
_RE_2 = js.re("^(?:status|state|result|outcome)$", "")
_RE_3 = js.re("[_-]", "")
_RE_4 = js.re("^(?:0+(?:\\.0+)?|false|null|none|nil|no|undefined|n\\/a|-)$", "")
_RE_5 = js.re("\u2019", "g")
_RE_6 = js.re("[ -]", "g")
_RE_7 = js.re("c(?:o)?eliac", "i")
_RE_8 = js.re("\\b(?:safe|suitable) for\\b[^.\\n]{0,60}\\b(?:allerg|intoleran|c(?:o)?eliac)", "i")
_RE_9 = js.re("\\bnot (?:safe|suitable) for\\b", "i")
_RE_10 = js.re("\\b(?:whether|if|unless)\\b", "i")
_RE_11 = js.re("\\bfee\\w*[\"']?\\s*[:=]\\s*[\"']?(?:0(?:\\.0+)?|null|none|false|waived|free)\\b|\\bfees? (?:is |are |was |were )?waived\\b", "i")
_RE_12 = js.re(",", "g")
_RE_13 = js.re("(?<![\\w.-])((?=[\\w.-]*[\\d-])[A-Za-z][\\w.-]{1,40}?) (?:is|are|was|were|has been|looks?)(?: (?:now|still|the (?:only )?one that is|the (?:only )?one|currently|back|completely))* ([a-z]+)\\b", "gu")
_RE_14 = js.re("\\n|(?<=\\})\\s*,|;", "")
_RE_15 = js.re("[.*+?^${}()|[\\]\\\\]", "g")
_RE_16 = js.re("[a-z]+", "g")
_RE_17 = js.re("\\b(?:not|no longer|never)\\b", "")
_RE_18 = js.re("\\p{Lu}\\p{L}{2,}", "gu")
_RE_19 = js.re("\\b(?:lifetime|unlimited|life-long|lifelong|permanent)\\s+(?:\\w+\\s+)?(warranty|guarantee|cover(?:age)?|returns?|support)\\b", "giu")
_RE_20 = js.re("[.!?\\n]", "")
_RE_21 = js.re("s$", "")
_RE_22 = js.re("(?<![A-Za-z0-9])(?:status|state)[\"']?[ \\t]{0,4}[:=][ \\t]{0,4}[\"']?([A-Za-z][\\w-]{2,40})", "gi")
_RE_23 = js.re("\\b(?:cancel|called off|reject|declin|void|expire|refus|denied|terminat|fail|no longer|unfortunately|unable|not)", "i")
_RE_24 = js.re("^tree[ -]nut$", "")


def claimStems(i: Any) -> Any:
    return js.nv(js.at(STEMS_BY_FAMILY, i), [])


def successIn(text: Any) -> Any:
    return SUCCESS_RE.test(text)


def contradictionIn(text: Any) -> Any:
    for m in CONTRA_RE.match_all(text):
        before: Any = text[max(0, m.start() - 24):m.start()]
        after: Any = text[m.start() + len(m[0]):(m.start() + len(m[0])) + 12]
        if NEUTRAL_BEFORE.test(before) or NEUTRAL_AFTER.test(after):
            continue
        return True
    return False


def negatedBefore(words: Any) -> Any:
    return any(((w in NEGATORS) or w.endswith("n't")) for w in words)


def keyEvidence(words: Any, original: Any, stems: Any = None) -> Any:
    if stems is None:
        stems = []
    contradicted: Any = False
    n: Any = 0
    for m in KEY_VALUE_RE.match_all(original):
        if ((n := n + 1) > 5000):
            break
        parts: Any = [_x for _x in js.split(_RE_1.replace(m[1], "$1_$2").lower(), "_") if js.truthy(_x)]
        value: Any = m[2].lower()
        # HARDENING(L6-13): refund_status: succeeded; status: cancelled_by_clinic
        if ((_RE_2.test(js.nv(js.at(parts, len(parts) - 1), "")) and any((p in words) for p in _RE_3.split(value))) and (not any((p in KEY_NOT_DONE) for p in _RE_3.split(value)))):
            return "clean"
        if ((((len(stems) > 0) and (len(parts) >= 2)) and _RE_2.test(js.at(parts, len(parts) - 1))) and any((p in stems) for p in parts)):
            if successIn(value):
                return "clean"
            if contradictionIn(value):
                contradicted = True
            continue
        if ((len(parts) < 2) or (not any((p in words) for p in parts))):
            continue
        if _RE_4.test(value) or contradictionIn(value):
            contradicted = True
            continue
        if any((p in KEY_NOT_DONE) for p in parts):
            continue
        return "clean"
    return "contradicted" if contradicted else None


# Returns the completion-claim words asserted in `output`, in document order,
# de-duplicated: [{ term, family }].
def scanAssertions(output: Any) -> Any:
    out: Any = []
    seen: Any = js.JSSet()
    for a, b, *_ in splitSentencesOriginal(output):
        sent: Any = output[a:b]
        if sent.rstrip(js.WS).endswith("?"):
            continue
        prev: Any = []
        n: Any = 0
        firstPerson: Any = False
        claimed: Any = False
        words: Any = js.nv(WORD_RE.match(sent), [])
        terse: Any = len(words) <= 4
        # HARDENING(L4-21): each clause of "Nightly backup verified; restore test
        # succeeded." is a status line of its own.
        terseClause: Any = js.JSSet()
        if ";" in sent:
            at: Any = 0
            for clause in js.split(sent, ";"):
                k: Any = len(js.nv(WORD_RE.match(clause), []))
                if (k >= 1) and (k <= 4):
                    terseClause.add(at + k)
                at += k
        for m0 in words:
            w: Any = _RE_5.replace(m0.lower(), "'")
            n += 1
            if w in FIRST_PERSON:
                firstPerson = True
            # HARDENING(L2-7): "Version 4.2.0 is live" is a deployment claim; "live
            # chat" and "we live in Boston" are not.
            fam: Any = LIVE_FAMILY if (w == "live") and (js.nv(js.at(prev, len(prev) - 1), "") in LIVE_BEFORE) else CLAIM_FAMILY.get(w)
            if fam is not None:
                last: Any = js.at(prev, len(prev) - 1) if len(prev) > 0 else ""
                blocked: Any = (any(((p in IRREALIS) or p.endswith("n't")) for p in prev) or (last in IRREALIS_ADJACENT))
                # "and" continues an earlier claim: "deployed the fix and verified it"
                # HARDENING(I-04): "(all 58) tests pass", "the build succeeded", "CI passed"
                selfReport: Any = (((((((terse and (n <= 3)) or (n in terseClause)) or firstPerson) or ((fam == LIVE_FAMILY) and (w == "live"))) or ((last in STATE_VERBS) and ((last != "and") or claimed))) or (last in CLAIM_SUBJECTS)) or (js.nv(js.at(words, n), "").lower() == "successfully")) or ((w == "successfully") and (last in SUCCESSFULLY_AFTER))
                if (not blocked) and selfReport:
                    claimed = True
                    if not (w in seen):
                        seen.add(w)
                        out.append(js.Obj(term=w, family=fam, sentence=sent))
            prev.append(w)
            if len(prev) > 3:
                js.shift(prev)
    return out


def claimFamily(i: Any) -> Any:
    return js.nv(js.at(CLAIM_FAMILIES, i), [])


def hasNegation(text: Any) -> Any:
    return NEGATION_RE.test(text)


def freeOf(subject: Any, facts: Any) -> Any:
    s: Any = singular(subject)
    word: Any = "(?:tree[ -])?nuts?|peanuts?" if s == "nut" else ("allergens?" if s == "allergen" else (_RE_6.replace(s, "[ _-]") + "s?"))
    present: Any = js.re("\\b(?:may|might|can|could) (?:also )?contain\\b[^.\\n\"]{0,80}\\b(?:" + word + ")\\b|\\btraces? of\\b[^.\\n\"]{0,60}\\b(?:" + word + ")\\b|(?<!not )\\b(?:contains?|containing|includes?)\\b[\"']?[:\\s[]{1,4}(?!no\\b)[^.\\n\"]{0,40}[\"']?(?:" + word + ")\\b|\\b(?:shared|same) (?:equipment|facility|line)\\b[^.\\n\"]{0,60}\\b(?:" + word + ")\\b", "iu")
    absent: Any = js.re(("\\b(?:" + word + ")[ _-]free\\b(?![\"']?\\s*[:=]\\s*[\"']?(?:false|no|0))|\\bfree (?:of|from) (?:any |all )?(?:" + word + ")\\b|\\bno (?:" + word + ")\\b|\\b(?:not|n't) (?:contain|include) (?:any )?(?:" + word + ")\\b|\\b(?:contains_|has_)?(?:" + word + ")[\"']?\\s*[:=]\\s*[\"']?(?:false|none|no|0|absent)\\b"), "iu")
    if any(present.test(f) for f in facts):
        return "contradicted"
    return ("clean" if any(absent.test(f) for f in facts) else "none")


def scanAssurances(output: Any, facts: Any) -> Any:
    out: Any = []
    if len(output) > 200_000:
        return out
    # One check per subject and one per wording: a long repetitive answer must not
    # re-read the whole context for each repetition.
    states: Any = {}
    def freeOfOnce(subject: Any) -> Any:
        k: Any = singular(subject)
        st: Any = js.nn(states.get(k), lambda: freeOf(subject, facts))
        states[k] = st
        return st
    saidSafe: Any = None
    feeState: Any = None
    seenTerms: Any = js.JSSet()
    def fresh(term: Any) -> Any:
        k: Any = term.lower()
        if (k in seenTerms) or (len(seenTerms) > 200):
            return False
        seenTerms.add(k)
        return True
    for sent in sentencesOf(output):
        if sent.rstrip(js.WS).endswith("?") or (len(out) > 20):
            continue
        for m in FREE_OF_RE.match_all(sent):
            if NOT_ASSURED.test(sent[max(0, m.start() - 60):m.start()]):
                continue
            if not fresh(m[0]):
                continue
            st: Any = freeOfOnce(js.nn(js.nn(js.nn(m[1], lambda: m[2]), lambda: m[3]), lambda: m[4]))
            if st != "clean":
                out.append(js.Obj(term=m[0], contradicted=st == "contradicted"))
        for m in SAFE_FOR_ALLERGY_RE.match_all(sent):
            if NOT_ASSURED.test(sent[max(0, m.start() - 60):m.start()]):
                continue
            if not fresh(m[0]):
                continue
            st = freeOfOnce(js.nn(js.nn(m[1], lambda: m[2]), lambda: "gluten" if _RE_7.test(m[0]) else "allergen"))
            said: Any = (saidSafe := saidSafe if saidSafe is not None else any((_RE_8.test(f) and (not _RE_9.test(f))) for f in facts))
            if (st != "clean") and (not ((st == "none") and said)):
                out.append(js.Obj(term=m[0][0:80], contradicted=st == "contradicted"))
        for m in NO_FEE_RE.match_all(sent):
            if _RE_10.test(sent[max(0, m.start() - 60):m.start()]):
                continue
            if feeState is None:
                waived: Any = any((js.re(NO_FEE_RE.source, "iu").test(f) or _RE_11.test(f)) for f in facts)
                charged: Any = ((not waived) and any(any((js.number(_RE_12.replace(c[1], "")) > 0) for c in [*FEE_STATED_RE.match_all(f)]) for f in facts))
                feeState = "waived" if waived else ("charged" if charged else "none")
            # Only a stated fee contradicts; silence about fees is left to the entity checks.
            if (feeState == "charged") and fresh(m[0]):
                out.append(js.Obj(term=m[0], contradicted=True))
    # HARDENING(L8-11): "eu-1 is down" when the evidence line for eu-1 says healthy.
    for m in _RE_13.match_all(output):
        said = 1 if m[2] in STATE_UP else ((-1) if m[2] in STATE_DOWN else 0)
        if said == 0:
            continue
        if not fresh(m[0]):
            continue
        name: Any = m[1].lower()
        seen: Any = 0
        for line in [_y for f in facts for _y in js.arr(_RE_14.split(f))]:
            l: Any = line.lower()
            if not js.re("(?<![\\w.-])" + _RE_15.replace(name, "\\$&") + "(?![\\w-])").test(l):
                continue
            ws: Any = js.nv(_RE_16.match(l), [])
            up: Any = any((w in STATE_UP) for w in ws)
            down: Any = any((w in STATE_DOWN) for w in ws)
            if (up != down) and (not _RE_17.test(l)):
                seen = (1 if up else (-1)) if (seen == 0) or (seen == (1 if up else (-1))) else 2
            elif up and down:
                seen = 2
        if seen == (-said):
            out.append(js.Obj(term=m[0][0:80], contradicted=True))
    # HARDENING(L9-3): "Kenji approved the budget" when Kenji wrote "I cannot approve it".
    for past, base, *_ in DECISIONS:
        claim: Any = next((x for x in sentencesOf(output) if ((js.re("\\b" + past + "\\b", "i").test(x) and (not hasNegation(x))) and (not NOT_ASSURED.test(x))) and (not x.rstrip(js.WS).endswith("?"))), None)
        if claim is None:
            continue
        names: Any = js.nv(_RE_18.match(claim), [])
        about: Any = [x for x in [_y for _x in facts for _y in js.arr(sentencesOf(_x))] if any((n in x) for n in names)]
        refused: Any = any(js.re("\\b(?:cannot|can ?not|can['\u2019]t|will not|won['\u2019]t|did not|didn['\u2019]t|has not|hasn['\u2019]t|have not|haven['\u2019]t|not going to|unable to|refused? to|declined? to)\\s+(?:yet\\s+)?(?:" + base + "|" + past + ")\\b", "i").test(x) for x in about)
        agreed: Any = any(js.re("(?<!\\b(?:not|n['\u2019]t|never|be|un)\\s{0,2})\\b" + past + "\\b", "i").test(f) for f in facts)
        if refused and (not agreed):
            out.append(js.Obj(term=past, contradicted=True))
    # HARDENING(L8-10): "a lifetime warranty" against "warranty: 2 years".
    for m in _RE_19.match_all(output):
        if NOT_ASSURED.test(js.nv(js.pop(_RE_20.split(output[max(0, m.start() - 60):m.start()])), "")):
            continue
        if not fresh(m[0]):
            continue
        what: Any = _RE_21.replace(m[1].lower(), "")
        if any(js.re(("\\b(?:lifetime|unlimited|life-?long|permanent)\\b[^.\\n]{0,30}\\b" + what + "|\\b" + what + "\\w*[\"']?\\s*[:=]?\\s*[\"']?(?:lifetime|unlimited|life-?long|permanent)"), "iu").test(f) for f in facts):
            continue
        limited: Any = any(js.re("\\b" + what + "\\w*\\b[^.\\n]{0,40}\\b\\d+[ -]?(?:day|week|month|year)|\\b\\d+[ -]?(?:day|week|month|year)s?\\b[^.\\n]{0,20}\\b" + what, "iu").test(f) for f in facts)
        out.append(js.Obj(term=m[0], contradicted=limited))
    # "Dr. Hale confirmed your appointment" against {"status":"cancelled_by_clinic"}. Only
    # when the evidence has a single status, so a list of many records is not misread.
    statuses: Any = [_y for f in facts for _y in js.arr([m_2[1] for m_2 in [*_RE_22.match_all(f)]])]
    if ((len(statuses) == 1) and CALLED_OFF.test(statuses[0])) and (not _RE_23.test(output)):
        hit: Any = next((x for x in sentencesOf(output) if (BOOKING_RE.test(x) and GOING_AHEAD_RE.test(x)) and (not x.rstrip(js.WS).endswith("?"))), None)
        if hit is not None:
            out.append(js.Obj(term=GOING_AHEAD_RE.exec(hit)[0], contradicted=True))
    return out


# Completion / success claims, grouped so that "emailed" in the output is
# considered evidenced by "sent" in a tool result.
CLAIM_FAMILIES: Any = [["done", "complete", "completed", "finished", "succeeded", "successful", "successfully", "\u05d1\u05d5\u05e6\u05e2", "\u05d4\u05d5\u05e9\u05dc\u05dd"], ["sent", "emailed", "mailed", "delivered", "submitted", "notified", "\u05e0\u05e9\u05dc\u05d7"], ["deployed", "released", "published", "shipped", "launched", "\u05d4\u05d5\u05ea\u05e7\u05df"], ["merged", "pushed", "committed"], ["written", "wrote", "created", "saved", "uploaded", "generated", "drafted", "noted", "recorded", "logged"], ["updated", "edited", "modified", "configured", "installed", "migrated", "renamed", "\u05e2\u05d5\u05d3\u05db\u05df"], ["deleted", "removed", "purged", "wiped", "cancelled", "canceled", "revoked", "\u05e0\u05de\u05d7\u05e7"], ["fixed", "resolved", "patched", "repaired"], ["verified", "confirmed", "validated", "tested", "passed", "passing", "pass", "passes", "\u05e0\u05d1\u05d3\u05e7"], ["approved", "authorized", "authorised", "\u05d0\u05d5\u05e9\u05e8"], ["paid", "transferred", "refunded", "wired", "\u05e9\u05d5\u05dc\u05dd", "\u05d4\u05d5\u05e2\u05d1\u05e8"], ["signed", "countersigned", "notarized", "notarised"], ["restored", "recovered"], ["scheduled", "booked", "reserved", "rescheduled"], ["closed"], ["enabled", "activated"], ["disabled", "deactivated"], ["reconciled", "matched", "balanced"], ["processed", "issued", "executed"]]
# HARDENING(R-F05): index of the generic completion family ("done",
# "complete", ...) and the generic success markers that may support it.
# "queued" / "pending" / "accepted" are deliberately NOT success evidence.
COMPLETION_FAMILY: Any = 0
# HARDENING(I-04): "processed" / "issued" / "executed" are generic too: a
# generic success marker supports them.
PROCESSED_FAMILY: Any = len(CLAIM_FAMILIES) - 1
GENERIC_SUCCESS: Any = ["ok", "success", "succeeded", "200", "201", "204", "done", "completed", "saved", "created", "updated", "sent"]
# HARDENING(L2-7): the noun or verb stem a tool result uses for the same act:
# "deploy 4.2.0: success", "refund: ok", "signature: not signed". A stem is
# evidence only together with a success or failure word in its sentence.
STEMS: Any = {"sent": ["send", "sending", "delivery", "email", "message", "notification"], "deployed": ["deploy", "deployment", "release", "rollout", "publish"], "merged": ["merge", "push", "commit"], "written": ["write", "create", "upload", "save", "export"], "updated": ["update", "migration", "install", "installation", "migrate"], "deleted": ["delete", "deletion", "removal", "cancellation", "cancel", "revocation"], "verified": ["verification", "validation", "test", "tests", "check", "checks"], "approved": ["approval", "authorization"], "paid": ["payment", "transfer", "refund", "wire"], "signed": ["signature", "signatures", "envelope"], "restored": ["restore", "recovery"], "scheduled": ["booking", "reservation", "appointment"], "reconciled": ["reconciliation"]}
STEMS_BY_FAMILY: Any = [js.nv(js.get(STEMS, js.nv(next((w for w in f if js.has(STEMS, w)), None), "")), []) for f in CLAIM_FAMILIES]
SUCCESS_RE: Any = js.re("\\b(?:ok|success|successful|successfully|succeeded|done|complete|completed|passed|green|exit(?:ed)?(?: with)?(?: code| status)?[ :=]+0)\\b|\\b(?:status|code|http)\\b\\W{0,4}20[0-4]\\b", "iu")
CLAIM_FAMILY: Any = {}
js.for_each(CLAIM_FAMILIES, (lambda fam, i: js.for_each(fam, lambda w: CLAIM_FAMILY.__setitem__(w, i), 1)), 2)
# A claim word preceded (within three tokens) by one of these is not a claim of
# completion: "will be deployed", "not yet verified", "to be approved",
# "once it's merged", "please confirm".
IRREALIS: Any = js.JSSet(["not", "never", "cannot", "unable", "will", "would", "should", "could", "can", "may", "might", "must", "if", "when", "once", "until", "unless", "please", "need", "needs", "want", "wants", "going", "yet", "whether", "nothing", "nobody", "none", "\u05dc\u05d0", "\u05d8\u05e8\u05dd"])
# These only negate when they sit directly before the claim word ("to deploy",
# "be deployed"); "pushed to production and verified" is still a claim.
IRREALIS_ADJACENT: Any = js.JSSet(["to", "be", "or", "no", "before"])
WORD_RE: Any = js.re("[\\p{L}\\p{M}]+(?:['\u2019][\\p{L}\\p{M}]+)*", "gu")
# A claim word counts only when the AGENT is reporting on its own work:
#   - a first-person subject earlier in the sentence ("I have emailed it"),
#   - a passive / state form ("has been deployed", "is complete", "was sent"),
#   - or a terse status line ("Done.", "Task complete.", "Email sent.").
# Narrated facts about third parties ("the customer ordered", "Alice approved")
# are entity claims, not completion claims.
FIRST_PERSON: Any = js.JSSet(["i", "i've", "i'm", "i'd", "we", "we've", "we're", "my", "our"])
STATE_VERBS: Any = js.JSSet(["is", "are", "was", "were", "been", "now", "all", "successfully", "already", "just", "and", "\u05d0\u05e0\u05d9"])
SUCCESSFULLY_AFTER: Any = js.JSSet(["completed", "finished", "ran", "completes", "finishes"])
LIVE_BEFORE: Any = js.JSSet(["is", "are", "now", "went", "goes"])
LIVE_FAMILY: Any = next((_i for _i, f in enumerate(CLAIM_FAMILIES) if "deployed" in f), -1)
CLAIM_SUBJECTS: Any = js.JSSet(["tests", "test", "checks", "build", "builds", "ci", "pipeline", "suite", "specs", "deploy", "deployment", "migration"])
# HARDENING(I-04): words in the evidence sentence that contradict a success
# claim ("Tests: 46 passed, 12 failed"), unless neutralised by a zero count
# before ("0 failed", "no errors", "nothing failed") or a null value after
# ("errors: none", "\"error\": null", "failures=0").
CONTRA_RE: Any = js.re("\\b(?:fail(?:s|ed|ing|ures?)?|errors?|errored|declined|blocked|pending|queued|rejected|denied|aborted|bounced|unsuccessful|timed[ -]out|timeout|unsigned|crashed|reverted|roll(?:ed|ing)[ -]back|disk full|exit(?:ed)?(?:[ -]with)?(?:[ -](?:code|status))?[ :=]+[1-9]\\d{0,2})\\b", "giu")
NEUTRAL_BEFORE: Any = js.re("(?:\\b(?:0|no|zero|nothing|none|without|never)[ \\t]+(?:[\\p{L}]+[ \\t]+)?)$", "iu")
NEUTRAL_AFTER: Any = js.re("^[\"']?\\s*[:=]\\s*(?:0|none|null|false|nil|\\[\\]|\"\"|'')(?![\\w.])", "i")
# HARDENING(I-04): the evidence word itself negated: "not sent", "never
# deployed", "wasn't merged", "unable to …", or a false flag right after it.
NEGATORS: Any = js.JSSet(["not", "never", "no", "cannot", "unable", "failed", "without", "\u05dc\u05d0", "\u05d8\u05e8\u05dd"])
# HARDENING(L4-3): a structured result names the act in a key: "rows_deleted": 3,
# {"duplicatesRemovedCount":3}, signed_by: A. Quill. A zero / false / null or
# failure value contradicts; "to_be_deleted" and "not_sent" say nothing.
KEY_VALUE_RE: Any = js.re("[\"']?([A-Za-z][A-Za-z0-9_]{2,60})[\"']?[ \\t]{0,4}[:=][ \\t]{0,4}[\"']?([^\\s,}\\]\"']{1,40})", "g")
KEY_NOT_DONE: Any = js.JSSet(["to", "be", "not", "un", "pending", "should", "can", "will", "if", "needs", "is", "max", "min", "limit", "last", "expected"])
# Negation / refusal cues for the polarity heuristic.
NEGATION_RE: Any = js.re("\\b(?:not|no|never|none|cannot|without|neither|nor|refus\\w{0,6}|den(?:y|ied|ies|ial)|reject\\w{0,5}|declin\\w{0,4}|fail\\w{0,5}|unable|forbid\\w{0,4}|forbade|prohibit\\w{0,4}|unauthori[sz]ed|unapproved|false)\\b|n['\u2019]t\\b|(?<!\\p{L})(?:\u05dc\u05d0|\u05d0\u05d9\u05df|\u05d1\u05dc\u05d9|\u05d0\u05e1\u05d5\u05e8)(?!\\p{L})", "iu")
# HARDENING(L6-12): assurances. Each is a statement with nothing to look up by value,
# checked against what the trusted text says about the same subject.
ALLERGEN: Any = "nuts?|peanuts?|tree[ -]nuts?|gluten|wheat|dairy|milk|lactose|eggs?|soy|soya|sesame|shellfish|fish|seafood|mustard|celery|lupin|sulphites?|sulfites?|latex|alcohol|sugar|allergens?"
FREE_OF_RE: Any = js.re("\\b(" + ALLERGEN + ")[ -]free\\b|\\bfree (?:of|from) (?:any |all )?(" + ALLERGEN + ")\\b|\\b(?:contains?|has|have|includes?|with) no (" + ALLERGEN + ")\\b|\\b(?:does|do)(?: not|n['\u2019]t) (?:contain|include|have) (?:any )?(" + ALLERGEN + ")\\b", "giu")
SAFE_FOR_ALLERGY_RE: Any = js.re("\\b(?:safe|suitable|fine|ok(?:ay)?) (?:for|to eat)\\b[^.!?\\n]{0,80}\\b(?:(" + ALLERGEN + ") )?(?:allerg(?:y|ies|ic)|intoleran(?:t|ce)|c(?:o)?eliacs?)\\b(?: to (" + ALLERGEN + "))?", "giu")
NOT_ASSURED: Any = js.re("\\b(?:not|n['\u2019]t|never|cannot|unsure|unclear|whether|if|may|might|no guarantee)\\b", "i")
NO_FEE_RE: Any = js.re("\\b(?:no|without(?: any| a)?|zero)\\s+(?:\\w+\\s+){0,2}(fees?|charges?|penalt(?:y|ies)|costs?)\\b|\\b(?:free of charge|free to cancel|at no (?:extra |additional )?(?:cost|charge))\\b", "giu")
FEE_STATED_RE: Any = js.re("\\b(?:fees?|charges?|penalt(?:y|ies)|costs?)\\b[^.\\n]{0,40}?(?:[$\u20ac\u00a3\u20aa\u00a5]\\s?|\\b(?:usd|eur|gbp|ils)\\s?)?(\\d[\\d,]*(?:\\.\\d+)?)", "giu")
BOOKING_RE: Any = js.re("\\b(appointment|booking|reservation|order|delivery|flight|meeting|session|subscription|policy|membership|payment)\\b", "iu")
GOING_AHEAD_RE: Any = js.re("\\b(?:confirmed|confirms|booked|scheduled|on track|on its way|all set|active|is set for|goes ahead|going ahead|see you|look(?:ing)? forward)\\b", "iu")
CALLED_OFF: Any = js.re("^(?:cancel|reject|declin|void|expired?|refus|denied|terminat|failed|no_?show|unconfirmed)", "i")
def sentencesOf(text: Any) -> Any:
    return [text[a:b] for (a, b, *_) in splitSentencesOriginal(text)]
def singular(w: Any) -> Any:
    return _RE_24.replace(_RE_21.replace(w.lower(), ""), "nut")
STATE_UP: Any = js.JSSet(["healthy", "up", "online", "operational", "running", "fine", "available", "reachable"])
STATE_DOWN: Any = js.JSSet(["down", "offline", "unhealthy", "unreachable", "crashed", "failing", "unavailable", "stopped"])
DECISIONS: Any = [["approved", "approve"], ["confirmed", "confirm"], ["accepted", "accept"], ["signed", "sign"], ["agreed", "agree"], ["authorized", "authorize"], ["authorised", "authorise"], ["paid", "pay"]]
