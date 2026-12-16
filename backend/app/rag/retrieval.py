from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

from sqlalchemy import text
from sqlalchemy.orm import Session

_TERM_RE = re.compile(r"[0-9A-Za-z\u0900-\u097F]+")
_HYPHEN_COMPOUND_RE = re.compile(
    r"\b([0-9A-Za-z\u0900-\u097F]+(?:-[0-9A-Za-z\u0900-\u097F]+)+)\b"
)

# Glue/conversational stopwords: NEVER include negations ("not", "no", "without", "never")
# or currency/domain abbreviations ("upi", "cod", numbers).
_STOPWORDS = frozenset(
    {
        "a",
        "about",
        "after",
        "already",
        "also",
        "am",
        "an",
        "and",
        "any",
        "are",
        "around",
        "as",
        "ask",
        "asking",
        "at",
        "be",
        "because",
        "been",
        "before",
        "being",
        "both",
        "but",
        "by",
        "can",
        "check",
        "checking",
        "could",
        "did",
        "do",
        "does",
        "doing",
        "during",
        "else",
        "even",
        "explain",
        "for",
        "from",
        "get",
        "give",
        "got",
        "had",
        "has",
        "have",
        "having",
        "here",
        "how",
        "i",
        "if",
        "in",
        "into",
        "is",
        "it",
        "its",
        "just",
        "know",
        "make",
        "may",
        "me",
        "might",
        "more",
        "must",
        "my",
        "need",
        "of",
        "on",
        "once",
        "only",
        "or",
        "our",
        "out",
        "please",
        "really",
        "should",
        "since",
        "so",
        "some",
        "still",
        "such",
        "tell",
        "than",
        "that",
        "the",
        "their",
        "them",
        "then",
        "there",
        "these",
        "they",
        "this",
        "those",
        "through",
        "to",
        "trying",
        "until",
        "upon",
        "used",
        "very",
        "want",
        "was",
        "we",
        "were",
        "what",
        "when",
        "where",
        "which",
        "while",
        "who",
        "whom",
        "whose",
        "why",
        "will",
        "with",
        "within",
        "would",
        "yet",
        "you",
        "your",
    }
)

# Structural/meta policy words are kept as low-weight tie-breakers rather than standalone
# domain evidence when primary subject keywords are present.
_STRUCTURAL_TERMS = frozenset(
    {
        "condition",
        "conditions",
        "detail",
        "details",
        "document",
        "documents",
        "general",
        "guide",
        "help",
        "info",
        "information",
        "overview",
        "policies",
        "policy",
        "process",
        "rule",
        "rules",
        "section",
        "standard",
        "summary",
        "support",
        "timeline",
        "timelines",
        "window",
    }
)

_NEGATION_WORDS = frozenset({"not", "no", "without", "never"})

# Safe deterministic lexical pairs (plural/singular and exact support abbreviations).
_LEXICAL_VARIANTS: dict[str, tuple[str, ...]] = {
    "address": ("address", "addresses"),
    "addresses": ("address", "addresses"),
    "attempt": ("attempt", "attempts"),
    "attempts": ("attempt", "attempts"),
    "cancel": ("cancel", "cancellation", "cancelled"),
    "cancellation": ("cancel", "cancellation", "cancelled"),
    "cancelled": ("cancel", "cancellation", "cancelled"),
    "card": ("card", "cards"),
    "cards": ("card", "cards"),
    "charge": ("charge", "charges", "fee", "fees"),
    "charges": ("charge", "charges", "fee", "fees"),
    "cod": ("cod", "cash on delivery"),
    "courier": ("courier", "couriers", "carrier"),
    "couriers": ("courier", "couriers", "carrier"),
    "damage": ("damage", "damaged", "defective"),
    "damaged": ("damage", "damaged", "defective"),
    "day": ("day", "days"),
    "days": ("day", "days"),
    "defect": ("defect", "defective", "damaged"),
    "defective": ("defect", "defective", "damaged"),
    "deliver": ("deliver", "delivered", "delivery"),
    "delivered": ("deliver", "delivered", "delivery"),
    "delivery": ("delivery", "delivered"),
    "dispatch": ("dispatch", "dispatched", "ship", "shipped"),
    "dispatched": ("dispatch", "dispatched", "ship", "shipped"),
    "edit": ("edit", "edits", "change", "changes"),
    "edits": ("edit", "edits", "change", "changes"),
    "change": ("change", "changes", "edit", "edits"),
    "changes": ("change", "changes", "edit", "edits"),
    "exception": ("exception", "exceptions"),
    "exceptions": ("exception", "exceptions"),
    "exchange": ("exchange", "exchanges", "replacement"),
    "exchanges": ("exchange", "exchanges", "replacement"),
    "fee": ("fee", "fees", "charge", "charges"),
    "fees": ("fee", "fees", "charge", "charges"),
    "holiday": ("holiday", "holidays"),
    "holidays": ("holiday", "holidays"),
    "hour": ("hour", "hours"),
    "hours": ("hour", "hours"),
    "item": ("item", "items", "product", "products"),
    "items": ("item", "items", "product", "products"),
    "missing": ("missing", "lost", "not received"),
    "order": ("order", "orders"),
    "orders": ("order", "orders"),
    "parcel": ("parcel", "parcels", "package"),
    "parcels": ("parcel", "parcels", "package"),
    "photo": ("photo", "photos"),
    "photos": ("photo", "photos"),
    "pickup": ("pickup", "pickups"),
    "pickups": ("pickup", "pickups"),
    "product": ("product", "products", "item", "items"),
    "products": ("product", "products", "item", "items"),
    "refund": ("refund", "refunds", "refunded"),
    "refunded": ("refund", "refunds", "refunded"),
    "refunds": ("refund", "refunds", "refunded"),
    "replace": ("replace", "replacement", "replacements"),
    "replacement": ("replace", "replacement", "replacements"),
    "replacements": ("replace", "replacement", "replacements"),
    "return": ("return", "returns", "returnable"),
    "returns": ("return", "returns", "returnable"),
    "seal": ("seal", "seals"),
    "seals": ("seal", "seals"),
    "ship": ("ship", "shipped", "shipping"),
    "shipped": ("ship", "shipped", "shipping"),
    "shipping": ("shipping", "ship", "shipped"),
    "status": ("status", "statuses"),
    "statuses": ("status", "statuses"),
    "tag": ("tag", "tags"),
    "tags": ("tag", "tags"),
    "timeline": ("timeline", "timelines"),
    "timelines": ("timeline", "timelines"),
    "wrong": ("wrong", "incorrect"),
    "incorrect": ("wrong", "incorrect"),
    "zone": ("zone", "zones"),
    "zones": ("zone", "zones"),
}


@dataclass(frozen=True)
class KnowledgeSearchMatch:
    chunk_id: str
    document_id: str
    version_id: str
    version_number: int
    document_title: str
    category: str
    section_number: str | None
    section_title: str
    page_number: int | None
    chunk_index: int
    excerpt: str
    bm25_score: float


@dataclass(frozen=True)
class _ConceptUnit:
    key: str
    variants: tuple[str, ...]
    is_structural: bool
    is_phrase: bool


@dataclass(frozen=True)
class _ParsedQuery:
    concepts: tuple[_ConceptUnit, ...]
    primary: tuple[_ConceptUnit, ...]
    modifiers: tuple[_ConceptUnit, ...]
    phrases: tuple[str, ...]
    negation_phrases: tuple[str, ...]
    fts_query: str


def _normalize_for_match(raw: str) -> str:
    lowered = unicodedata.normalize("NFC", raw or "").lower()
    # Replace punctuation/hyphens with single spaces so phrase checks respect word boundaries.
    tokens = _TERM_RE.findall(lowered)
    return " ".join(tokens)


def _contains_phrase(norm_haystack: str, phrase: str) -> bool:
    if not norm_haystack or not phrase:
        return False
    return f" {phrase} " in f" {norm_haystack} "


def _concept_variants(token: str) -> tuple[str, ...]:
    if token in _LEXICAL_VARIANTS:
        return _LEXICAL_VARIANTS[token]
    return (token,)


def _parse_query(raw_query: str) -> _ParsedQuery | None:
    normalized_raw = unicodedata.normalize("NFC", raw_query or "").strip().lower()
    if not normalized_raw:
        return None

    # 1. Detect hyphenated compounds (e.g. non-serviceable, non-returnable, cash-on-delivery)
    # so "non" does not become an independent OR term matching unrelated "non-..." words.
    compound_spans: list[tuple[int, int, str]] = []
    for match in _HYPHEN_COMPOUND_RE.finditer(normalized_raw):
        parts = [p for p in match.group(1).split("-") if p]
        if len(parts) >= 2:
            compound_spans.append((match.start(), match.end(), " ".join(parts)))

    concepts: list[_ConceptUnit] = []
    seen_keys: set[str] = set()
    phrases: list[str] = []
    negation_phrases: list[str] = []

    # Mask compound spans when tokenizing standalone words so prefixes like "non" aren't split.
    masked_chars = list(normalized_raw)
    for start, end, _ in compound_spans:
        for i in range(start, end):
            masked_chars[i] = " "
    masked_text = "".join(masked_chars)

    # Record compound phrases in original scan order
    compound_items: list[tuple[int, str]] = [(s, p) for s, _e, p in compound_spans]
    word_items: list[tuple[int, str]] = [
        (m.start(), m.group(0)) for m in _TERM_RE.finditer(masked_text) if m.group(0)
    ]
    ordered_parts = sorted(
        [(pos, text_val, True) for pos, text_val in compound_items]
        + [(pos, text_val, False) for pos, text_val in word_items],
        key=lambda x: x[0],
    )

    # Collect multi-word negation phrases ("not eligible", "not received", "no cash", "without tags")
    # and clean domain phrases ("cash on delivery").
    sequence_tokens: list[tuple[str, bool]] = []  # (normalized text, is_compound)
    for _pos, val, is_compound in ordered_parts:
        sequence_tokens.append((val, is_compound))

    i = 0
    while i < len(sequence_tokens):
        tok, is_compound = sequence_tokens[i]
        if is_compound:
            if tok not in seen_keys:
                seen_keys.add(tok)
                phrases.append(tok)
                if tok.startswith("non "):
                    negation_phrases.append(tok)
                concepts.append(
                    _ConceptUnit(
                        key=tok,
                        variants=(tok,),
                        is_structural=False,
                        is_phrase=True,
                    )
                )
            i += 1
            continue

        # Pair explicit negation + next non-stopword word ("not eligible", "not received")
        if tok in _NEGATION_WORDS and i + 1 < len(sequence_tokens):
            next_tok, next_is_compound = sequence_tokens[i + 1]
            if next_tok not in _STOPWORDS and not next_is_compound:
                neg_phrase = f"{tok} {next_tok}"
                negation_phrases.append(neg_phrase)
                phrases.append(neg_phrase)
                variants_list = [f"{tok} {v}" for v in _concept_variants(next_tok)]
                if neg_phrase not in seen_keys:
                    seen_keys.add(neg_phrase)
                    concepts.append(
                        _ConceptUnit(
                            key=neg_phrase,
                            variants=tuple(dict.fromkeys([neg_phrase, *variants_list])),
                            is_structural=False,
                            is_phrase=True,
                        )
                    )
                # Also index the subject word itself when helpful ("eligible", "received") if not already added
                if next_tok not in seen_keys:
                    seen_keys.add(next_tok)
                    concepts.append(
                        _ConceptUnit(
                            key=next_tok,
                            variants=_concept_variants(next_tok),
                            is_structural=next_tok in _STRUCTURAL_TERMS,
                            is_phrase=False,
                        )
                    )
                i += 2
                continue

        # Handle "cash on delivery" explicitly if typed verbatim
        if (
            tok == "cash"
            and i + 2 < len(sequence_tokens)
            and sequence_tokens[i + 1][0] == "on"
            and sequence_tokens[i + 2][0] == "delivery"
        ):
            phrases.append("cash on delivery")
            if "cod" not in seen_keys:
                seen_keys.add("cod")
                concepts.append(
                    _ConceptUnit(
                        key="cod",
                        variants=("cod", "cash on delivery"),
                        is_structural=False,
                        is_phrase=True,
                    )
                )
            i += 3
            continue

        if tok not in _STOPWORDS and tok not in _NEGATION_WORDS:
            if tok not in seen_keys:
                seen_keys.add(tok)
                concepts.append(
                    _ConceptUnit(
                        key=tok,
                        variants=_concept_variants(tok),
                        is_structural=tok in _STRUCTURAL_TERMS,
                        is_phrase=False,
                    )
                )
        i += 1

    # Add adjacent 2-word normalized phrases from consecutive primary/non-stopword tokens
    non_stop_seq = [
        c.key for c in concepts if not c.is_structural and not c.is_phrase
    ]
    for idx in range(len(non_stop_seq) - 1):
        bigram = f"{non_stop_seq[idx]} {non_stop_seq[idx + 1]}"
        if bigram not in phrases:
            phrases.append(bigram)

    if not concepts:
        # Fallback if the user searched purely stopwords ("what is it")
        fallback_tokens = [t for t, _ in sequence_tokens if t]
        for tok in dict.fromkeys(fallback_tokens):
            concepts.append(
                _ConceptUnit(
                    key=tok,
                    variants=(tok,),
                    is_structural=True,
                    is_phrase=False,
                )
            )

    if not concepts:
        return None

    primary = tuple(c for c in concepts if not c.is_structural)
    modifiers = tuple(c for c in concepts if c.is_structural)
    if not primary:
        primary = tuple(concepts)
        modifiers = ()

    fts_parts: list[str] = []
    seen_fts: set[str] = set()
    for unit in (*primary, *modifiers):
        for variant in unit.variants:
            cleaned_var = variant.replace('"', "").strip()
            if cleaned_var and cleaned_var not in seen_fts:
                seen_fts.add(cleaned_var)
                fts_parts.append(f'"{cleaned_var}"')
                if len(fts_parts) >= 32:
                    break
        if len(fts_parts) >= 32:
            break

    if not fts_parts:
        return None

    return _ParsedQuery(
        concepts=tuple(concepts),
        primary=primary,
        modifiers=modifiers,
        phrases=tuple(dict.fromkeys(phrases)),
        negation_phrases=tuple(dict.fromkeys(negation_phrases)),
        fts_query=" OR ".join(fts_parts),
    )


def build_safe_fts5_query(raw_query: str) -> str | None:
    """
    Convert arbitrary user input into a safe, injection-proof SQLite FTS5 query.
    Preserves hyphenated compounds, negations, and morphological variants without
    allowing raw FTS5 syntax errors.
    """
    parsed = _parse_query(raw_query)
    return parsed.fts_query if parsed else None


def _build_baseline_fts5_query(raw_query: str) -> str | None:
    """Original Milestone 10 v1 broad-OR FTS5 query kept solely for baseline comparison."""
    normalized = unicodedata.normalize("NFC", raw_query or "").strip()
    if not normalized:
        return None
    all_terms = [t.lower() for t in _TERM_RE.findall(normalized) if t]
    if not all_terms:
        return None
    meaningful: list[str] = []
    seen: set[str] = set()
    for term in all_terms:
        if term not in _STOPWORDS and term not in seen:
            seen.add(term)
            meaningful.append(term)
    if not meaningful:
        for term in all_terms:
            if term not in seen:
                seen.add(term)
                meaningful.append(term)
    return " OR ".join(f'"{t.replace(chr(34), "")}"' for t in meaningful[:16])


def format_excerpt(text_value: str, *, max_chars: int = 420) -> str:
    cleaned = text_value.strip()
    if len(cleaned) <= max_chars:
        return cleaned
    clipped = cleaned[:max_chars].rsplit(" ", 1)[0].rstrip(" ,;:")
    return f"{clipped}..." if clipped else f"{cleaned[:max_chars]}..."


def _fetch_fts_candidates(
    db: Session,
    *,
    fts_query: str,
    category: str | None,
    candidate_limit: int,
) -> list[dict[str, object]]:
    params: dict[str, object] = {
        "fts_query": fts_query,
        "limit": candidate_limit,
    }
    category_clause = ""
    if category and category.strip() and category.strip().upper() != "ALL":
        category_clause = "AND d.category = :category"
        params["category"] = category.strip()

    sql = text(
        f"""
        SELECT
            dc.chunk_id AS chunk_id,
            dc.document_id AS document_id,
            dc.version_id AS version_id,
            dv.version_number AS version_number,
            d.title AS document_title,
            d.category AS category,
            dc.section_number AS section_number,
            dc.section_title AS section_title,
            dc.page_number AS page_number,
            dc.chunk_index AS chunk_index,
            dc.text AS chunk_text,
            bm25(document_chunks_fts, 0.0, 0.0, 0.0, 2.0, 1.5, 1.0) AS rank_score
        FROM document_chunks_fts
        JOIN document_chunks AS dc
            ON dc.chunk_id = document_chunks_fts.chunk_id
            AND dc.version_id = document_chunks_fts.version_id
        JOIN document_versions AS dv
            ON dv.version_id = dc.version_id
        JOIN documents AS d
            ON d.document_id = dv.document_id
        WHERE document_chunks_fts MATCH :fts_query
            AND dv.status = 'ACTIVE'
            {category_clause}
        ORDER BY
            rank_score ASC,
            d.document_id ASC,
            dc.chunk_index ASC,
            dc.chunk_id ASC
        LIMIT :limit
        """
    )
    return [dict(row) for row in db.execute(sql, params).mappings().all()]


def _unit_matches_text(unit: _ConceptUnit, norm_text: str) -> bool:
    return any(_contains_phrase(norm_text, variant) for variant in unit.variants)


def search_published_knowledge_baseline(
    db: Session,
    *,
    query: str,
    category: str | None = None,
    limit: int = 5,
) -> list[KnowledgeSearchMatch]:
    """Baseline Milestone 10 broad-OR SQLite FTS5 search for comparative evaluation."""
    fts_query = _build_baseline_fts5_query(query)
    if not fts_query:
        return []
    rows = _fetch_fts_candidates(
        db,
        fts_query=fts_query,
        category=category,
        candidate_limit=max(1, min(limit, 25)),
    )
    return [
        KnowledgeSearchMatch(
            chunk_id=str(row["chunk_id"]),
            document_id=str(row["document_id"]),
            version_id=str(row["version_id"]),
            version_number=int(row["version_number"]),
            document_title=str(row["document_title"]),
            category=str(row["category"]),
            section_number=row["section_number"] if isinstance(row["section_number"], str) else None,
            section_title=str(row["section_title"]),
            page_number=int(row["page_number"]) if row["page_number"] is not None else None,
            chunk_index=int(row["chunk_index"]),
            excerpt=format_excerpt(str(row["chunk_text"])),
            bm25_score=float(row["rank_score"]),
        )
        for row in rows
    ]


def search_published_knowledge(
    db: Session,
    *,
    query: str,
    category: str | None = None,
    limit: int = 5,
) -> list[KnowledgeSearchMatch]:
    """
    Execute coverage-gated, negation-aware SQLite FTS5 search strictly over ACTIVE versions.
    Returns empty results when no active passage meets primary keyword relevance criteria.
    """
    parsed = _parse_query(query)
    if not parsed:
        return []

    bounded_limit = max(1, min(limit, 25))
    candidate_limit = max(bounded_limit * 8, 50)
    rows = _fetch_fts_candidates(
        db,
        fts_query=parsed.fts_query,
        category=category,
        candidate_limit=candidate_limit,
    )
    if not rows:
        return []

    total_primary = len(parsed.primary)
    scored: list[tuple[tuple[object, ...], KnowledgeSearchMatch, str]] = []

    for row in rows:
        doc_title = str(row["document_title"])
        section_title = str(row["section_title"])
        chunk_text = str(row["chunk_text"])

        norm_doc = _normalize_for_match(doc_title)
        norm_sec = _normalize_for_match(section_title)
        norm_body = _normalize_for_match(chunk_text)
        norm_titles = f"{norm_doc} {norm_sec}".strip()
        norm_all = f"{norm_titles} {norm_body}".strip()

        matched_primary = sum(
            1 for u in parsed.primary if _unit_matches_text(u, norm_all)
        )
        if matched_primary == 0:
            # Never admit chunks that match only broad structural words ("timelines", "policy")
            continue

        coverage = matched_primary / total_primary
        title_primary_hits = sum(
            1 for u in parsed.primary if _unit_matches_text(u, norm_titles)
        )
        section_primary_hits = sum(
            1 for u in parsed.primary if _unit_matches_text(u, norm_sec)
        )
        modifier_hits = sum(
            1 for u in parsed.modifiers if _unit_matches_text(u, norm_all)
        )
        phrase_hits = sum(
            1 for ph in parsed.phrases if _contains_phrase(norm_all, ph)
        )
        neg_hits = sum(
            1 for nph in parsed.negation_phrases if _contains_phrase(norm_all, nph)
        )

        # Controlled precision gate:
        # - Single-concept queries pass cleanly on that concept.
        # - Two-concept queries pass cleanly on 2/2 (Tier 0), or 1/2 only with section/phrase alignment.
        # - 3+ concept queries require at least 50% primary concept coverage (or >=2 title hits).
        if total_primary == 2:
            if matched_primary == 2:
                tier = 0
            elif section_primary_hits >= 1 or phrase_hits >= 1:
                tier = 1
            else:
                continue
        elif total_primary >= 3:
            if matched_primary == total_primary or coverage >= 0.67:
                tier = 0
            elif matched_primary >= 2 and (
                coverage >= 0.50 or title_primary_hits >= 2
            ):
                tier = 1
            else:
                continue
        else:
            tier = 0 if title_primary_hits >= 1 else 1

        bm25_val = float(row["rank_score"])
        sort_key = (
            tier,
            -round(coverage, 4),
            -neg_hits,
            -phrase_hits,
            -section_primary_hits,
            -title_primary_hits,
            -modifier_hits,
            bm25_val,
            str(row["document_id"]),
            int(row["chunk_index"]),
            str(row["chunk_id"]),
        )
        match_obj = KnowledgeSearchMatch(
            chunk_id=str(row["chunk_id"]),
            document_id=str(row["document_id"]),
            version_id=str(row["version_id"]),
            version_number=int(row["version_number"]),
            document_title=doc_title,
            category=str(row["category"]),
            section_number=row["section_number"] if isinstance(row["section_number"], str) else None,
            section_title=section_title,
            page_number=int(row["page_number"]) if row["page_number"] is not None else None,
            chunk_index=int(row["chunk_index"]),
            excerpt=format_excerpt(chunk_text),
            bm25_score=bm25_val,
        )
        scored.append((sort_key, match_obj, norm_body))

    if not scored:
        return []

    scored.sort(key=lambda item: item[0])

    # Strict-first gate: when high-coverage Tier 0 matches exist, suppress lower-coverage
    # Tier 1 partial overlaps so irrelevant secondary sections do not dilute precision.
    best_tier = scored[0][0][0]
    if best_tier == 0:
        scored = [item for item in scored if item[0][0] == 0]

    # Collapse exact identical passage text clones so redundant duplicate documents
    # do not crowd out distinct sections, while preserving any differing business rules.
    results: list[KnowledgeSearchMatch] = []
    seen_norm_bodies: set[str] = set()
    for _key, match_obj, norm_body in scored:
        if norm_body in seen_norm_bodies:
            continue
        seen_norm_bodies.add(norm_body)
        results.append(match_obj)
        if len(results) >= bounded_limit:
            break

    return results
