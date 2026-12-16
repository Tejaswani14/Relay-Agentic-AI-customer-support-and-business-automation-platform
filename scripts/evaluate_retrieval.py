from __future__ import annotations

import argparse
import json
import tempfile
from dataclasses import asdict, dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path

from alembic import command
from alembic.config import Config

from backend.app.config import Settings
from backend.app.database.session import build_engine, build_session_factory, build_write_session_factory, session_scope
from backend.app.rag.retrieval import (
    KnowledgeSearchMatch,
    search_published_knowledge,
    search_published_knowledge_baseline,
)
from backend.app.services.auth_service import AuthenticatedActor
from backend.app.services.knowledge_service import (
    publish_document_version,
    retire_document_version,
    upload_and_process_document,
)
from scripts.generate import generate_dataset
from scripts.seed import seed_database

PROJECT_ROOT = Path(__file__).resolve().parents[1]
POLICIES_DIR = PROJECT_ROOT / "data" / "policies"
SAMPLES_DIR = PROJECT_ROOT / "data" / "sample_uploads"

RETIRED_WARRANTY_MD = b"""# ShopNest Electronics Warranty Policy (Retired Draft Test)

## 1. Warranty Coverage Period

Manufacturing defects on headphones and wearable electronics were covered for 12 months under this legacy warranty policy prior to retirement.

## 2. Warranty Claim Exclusions

Physical screen cracks and liquid spills are not eligible for free warranty service.
"""


@dataclass(frozen=True)
class EvaluationQuery:
    query_id: str
    query: str
    scenario: str  # "all_active" | "refund_retired"
    expected_doc: str | None
    expected_section: str | None
    acceptable_alternatives: tuple[tuple[str, str], ...]
    no_answer_expected: bool


EVALUATION_QUERIES: tuple[EvaluationQuery, ...] = (
    # --- Delivery & Missing Parcels ---
    EvaluationQuery(
        "Q01",
        "Where do I track my order status?",
        "all_active",
        "Delivery Help",
        "Find an order",
        (("Delivery Help", "Delivery delay"),),
        False,
    ),
    EvaluationQuery(
        "Q02",
        "My order shows marked delivered but parcel not received",
        "all_active",
        "Delivery Help",
        "Marked delivered but not received",
        (("Shipping Policy", "Address Changes and Non-Serviceable Zones"),),
        False,
    ),
    EvaluationQuery(
        "Q03",
        "missing parcel after delivered",
        "all_active",
        "Delivery Help",
        "Marked delivered but not received",
        (("Shipping Policy", "Address Changes and Non-Serviceable Zones"),),
        False,
    ),
    EvaluationQuery(
        "Q04",
        "Delivery estimate passed and delivery is delayed",
        "all_active",
        "Delivery Help",
        "Delivery delay",
        (),
        False,
    ),
    # --- Shipping Charges, Delivery Attempts, Address Changes & Non-Serviceable Zones ---
    EvaluationQuery(
        "Q05",
        "What are the standard shipping charges under INR 999?",
        "all_active",
        "Shipping Policy",
        "Standard Shipping Charges",
        (("Refund Processing Policy", "Shipping Fee Refunds and Deductions"),),
        False,
    ),
    EvaluationQuery(
        "Q06",
        "Is Cash on Delivery COD eligible for orders?",
        "all_active",
        "Shipping Policy",
        "Standard Shipping Charges",
        (("Refund Processing Policy", "Cash on Delivery (COD) Refunds"),),
        False,
    ),
    EvaluationQuery(
        "Q07",
        "How many delivery attempts does the courier make?",
        "all_active",
        "Shipping Policy",
        "Dispatch and Delivery Attempts",
        (),
        False,
    ),
    EvaluationQuery(
        "Q08",
        "Can I change shipping address after dispatch?",
        "all_active",
        "Shipping Policy",
        "Address Changes and Non-Serviceable Zones",
        (),
        False,
    ),
    EvaluationQuery(
        "Q09",
        "Non-Serviceable Zones",
        "all_active",
        "Shipping Policy",
        "Address Changes and Non-Serviceable Zones",
        (),
        False,
    ),
    EvaluationQuery(
        "Q10",
        "address edits not eligible once in transit",
        "all_active",
        "Shipping Policy",
        "Address Changes and Non-Serviceable Zones",
        (),
        False,
    ),
    # --- Returns & Exchanges ---
    EvaluationQuery(
        "Q11",
        "How many days do I have for a return or size exchange?",
        "all_active",
        "Returns and Exchange Policy",
        "Return and Exchange Window",
        (),
        False,
    ),
    EvaluationQuery(
        "Q12",
        "Are innerwear and hygiene items not eligible for return?",
        "all_active",
        "Returns and Exchange Policy",
        "Eligibility Exceptions",
        (),
        False,
    ),
    EvaluationQuery(
        "Q13",
        "Items without original tags or clearance non-returnable",
        "all_active",
        "Returns and Exchange Policy",
        "Eligibility Exceptions",
        (("Returns and Exchange Policy", "Return and Exchange Window"),),
        False,
    ),
    EvaluationQuery(
        "Q14",
        "Damaged or wrong item received report within 48 hours photos",
        "all_active",
        "Returns and Exchange Policy",
        "Damaged or Wrong Item Reports",
        (),
        False,
    ),
    EvaluationQuery(
        "Q15",
        "When does replacement order dispatch after return pickup?",
        "all_active",
        "Returns and Exchange Policy",
        "Pickup and Replacement Timelines",
        (),
        False,
    ),
    # --- Refunds (while Refund Policy is ACTIVE) ---
    EvaluationQuery(
        "Q16",
        "UPI and Card Refund Timelines",
        "all_active",
        "Refund Processing Policy",
        "UPI and Card Refund Timelines",
        (),
        False,
    ),
    EvaluationQuery(
        "Q17",
        "How do Cash on Delivery COD refunds work via NEFT or IMPS?",
        "all_active",
        "Refund Processing Policy",
        "Cash on Delivery (COD) Refunds",
        (),
        False,
    ),
    EvaluationQuery(
        "Q18",
        "Do pickup couriers give cash refunds for COD?",
        "all_active",
        "Refund Processing Policy",
        "Cash on Delivery (COD) Refunds",
        (),
        False,
    ),
    EvaluationQuery(
        "Q19",
        "Will the 49 shipping fee be refunded on change of mind returns?",
        "all_active",
        "Refund Processing Policy",
        "Shipping Fee Refunds and Deductions",
        (),
        False,
    ),
    EvaluationQuery(
        "Q20",
        "Defective claim refund shipping fee threshold 999",
        "all_active",
        "Refund Processing Policy",
        "Shipping Fee Refunds and Deductions",
        (("Returns and Exchange Policy", "Damaged or Wrong Item Reports"),),
        False,
    ),
    # --- Unrelated / No Published Policy / Retired Policy (all_active scenario) ---
    EvaluationQuery(
        "Q21",
        "What is the warranty coverage period for headphones?",
        "all_active",
        None,
        None,
        (),
        True,
    ),
    EvaluationQuery(
        "Q22",
        "Can I earn loyalty reward points or gift vouchers?",
        "all_active",
        None,
        None,
        (),
        True,
    ),
    EvaluationQuery(
        "Q23",
        "What is the weather forecast in Mumbai today?",
        "all_active",
        None,
        None,
        (),
        True,
    ),
    EvaluationQuery(
        "Q24",
        "How do I reset my corporate VPN password?",
        "all_active",
        None,
        None,
        (),
        True,
    ),
    # --- Refund Policy RETIRED scenario (Part 2 Example 1 verification) ---
    EvaluationQuery(
        "Q25",
        "UPI and Card Refund Timelines",
        "refund_retired",
        None,
        None,
        (),
        True,
    ),
    EvaluationQuery(
        "Q26",
        "IMPS NEFT cash on delivery bank refund",
        "refund_retired",
        None,
        None,
        (),
        True,
    ),
    EvaluationQuery(
        "Q27",
        "no cash refunds handed out by pickup couriers",
        "refund_retired",
        None,
        None,
        (),
        True,
    ),
    EvaluationQuery(
        "Q28",
        "Non-Serviceable Zones",
        "refund_retired",
        "Shipping Policy",
        "Address Changes and Non-Serviceable Zones",
        (),
        False,
    ),
)


@dataclass
class QueryEvalResult:
    query_id: str
    query: str
    scenario: str
    no_answer_expected: bool
    returned_top3: list[str]
    first_relevant_rank: int | None
    relevant_in_top3: int
    incorrect_in_top3: int
    passed: bool


def _is_relevant(hit: KnowledgeSearchMatch, spec: EvaluationQuery) -> bool:
    if spec.no_answer_expected:
        return False
    target = (hit.document_title, hit.section_title)
    if target == (spec.expected_doc, spec.expected_section):
        return True
    return target in spec.acceptable_alternatives


def _compute_metrics(results: list[QueryEvalResult]) -> dict[str, object]:
    pos = [r for r in results if not r.no_answer_expected]
    neg = [r for r in results if r.no_answer_expected]

    hit_at_1 = sum(1 for r in pos if r.first_relevant_rank == 1)
    hit_at_3 = sum(1 for r in pos if r.first_relevant_rank is not None and r.first_relevant_rank <= 3)
    mrr_sum = sum((1.0 / r.first_relevant_rank) for r in pos if r.first_relevant_rank is not None)

    pos_returned_total = sum(len(r.returned_top3) for r in pos)
    pos_relevant_total = sum(r.relevant_in_top3 for r in pos)
    precision_at_3 = (pos_relevant_total / pos_returned_total) if pos_returned_total > 0 else 0.0

    no_answer_correct = sum(1 for r in neg if len(r.returned_top3) == 0)

    total_queries_with_incorrect_evidence = sum(1 for r in results if r.incorrect_in_top3 > 0)
    total_returned_all = sum(len(r.returned_top3) for r in results)
    total_incorrect_passages = sum(r.incorrect_in_top3 for r in results)

    return {
        "total_queries": len(results),
        "positive_queries": len(pos),
        "no_answer_queries": len(neg),
        "hit_rate_at_1": round(hit_at_1 / len(pos), 4) if pos else 0.0,
        "hit_rate_at_1_fraction": f"{hit_at_1}/{len(pos)}",
        "hit_rate_at_3": round(hit_at_3 / len(pos), 4) if pos else 0.0,
        "hit_rate_at_3_fraction": f"{hit_at_3}/{len(pos)}",
        "precision_at_3": round(precision_at_3, 4),
        "precision_at_3_fraction": f"{pos_relevant_total}/{pos_returned_total}",
        "mrr": round(mrr_sum / len(pos), 4) if pos else 0.0,
        "no_answer_accuracy": round(no_answer_correct / len(neg), 4) if neg else 0.0,
        "no_answer_accuracy_fraction": f"{no_answer_correct}/{len(neg)}",
        "incorrect_evidence_query_rate": round(total_queries_with_incorrect_evidence / len(results), 4),
        "incorrect_evidence_query_fraction": f"{total_queries_with_incorrect_evidence}/{len(results)}",
        "incorrect_evidence_passage_rate": (
            round(total_incorrect_passages / total_returned_all, 4) if total_returned_all > 0 else 0.0
        ),
        "incorrect_evidence_passage_fraction": f"{total_incorrect_passages}/{total_returned_all}",
        "queries_passed": sum(1 for r in results if r.passed),
    }


def run_retrieval_evaluation() -> dict[str, object]:
    """Run deterministic Baseline vs Improved evaluation in a strictly isolated temp SQLite DB."""
    fixed_now = lambda: datetime(2026, 6, 10, 12, 0, 0, tzinfo=timezone.utc)
    admin_actor = AuthenticatedActor(
        actor_id="A001",
        display_name="Meera Kapoor",
        email="admin@example.com",
        role="admin",
        queues=[],
        runtime_mode="lite",
        csrf_token="eval-csrf",
        session_id="eval-sess",
        expires_at=fixed_now() + timedelta(hours=8),
        last_seen_at=fixed_now(),
    )

    with tempfile.TemporaryDirectory(prefix="relay_eval_") as tmp_dir_str:
        tmp = Path(tmp_dir_str)
        db_file = tmp / "eval.db"
        db_url = f"sqlite:///{db_file.as_posix()}"

        gen_root = tmp / "generated"
        man_dir = tmp / "manifests"
        generate_dataset(profile="small", seed=42, generated_root=gen_root, manifests_dir=man_dir)

        cfg = Config(str(PROJECT_ROOT / "alembic.ini"))
        cfg.set_main_option("sqlalchemy.url", db_url)
        command.upgrade(cfg, "head")

        seed_database(
            profile="small",
            database_url=db_url,
            generated_root=gen_root,
            manifests_dir=man_dir,
            credentials_path=tmp / "creds.json",
            explicit_passwords={
                "shopper0001@example.com": "EvalPass1!2026",
                "shopper0002@example.com": "EvalPass2!2026",
                "staff001@example.com": "EvalPass3!2026",
                "admin@example.com": "EvalPass4!2026",
            },
        )

        settings = Settings(
            _env_file=None,
            database_url=db_url,
            upload_dir=tmp / "uploads",
            ai_mode="lite",
            ollama_url="http://127.0.0.1:11434",
            session_secret="eval-disposable-secret-at-least-16",
        )
        engine = build_engine(db_url)
        read_factory = build_session_factory(engine)
        write_factory = build_write_session_factory(engine)

        try:
            # Stage & publish sample policies + one retired policy cleanly
            with session_scope(read_factory) as rdb:
                ret_up = upload_and_process_document(
                    rdb,
                    write_factory,
                    admin_actor,
                    settings,
                    raw_filename="returns_policy_v2.md",
                    raw_bytes=(SAMPLES_DIR / "returns_policy_v2.md").read_bytes(),
                    title="Returns and Exchange Policy",
                    category="Returns & Refunds",
                    clock=fixed_now,
                )
                ship_up = upload_and_process_document(
                    rdb,
                    write_factory,
                    admin_actor,
                    settings,
                    raw_filename="shipping_policy.pdf",
                    raw_bytes=(SAMPLES_DIR / "shipping_policy.pdf").read_bytes(),
                    title="Shipping Policy",
                    category="Delivery",
                    clock=fixed_now,
                )
                ref_up = upload_and_process_document(
                    rdb,
                    write_factory,
                    admin_actor,
                    settings,
                    raw_filename="refund_policy.md",
                    raw_bytes=(SAMPLES_DIR / "refund_policy.md").read_bytes(),
                    title="Refund Processing Policy",
                    category="Returns & Refunds",
                    clock=fixed_now,
                )
                war_up = upload_and_process_document(
                    rdb,
                    write_factory,
                    admin_actor,
                    settings,
                    raw_filename="warranty_retired.md",
                    raw_bytes=RETIRED_WARRANTY_MD,
                    title="Warranty Policy",
                    category="Orders & Warranty",
                    clock=fixed_now,
                )

            with session_scope(write_factory) as wdb:
                publish_document_version(wdb, document_id=ret_up.document.document_id, version_number=1, expected_active_version=None, clock=fixed_now)
                publish_document_version(wdb, document_id=ship_up.document.document_id, version_number=1, expected_active_version=None, clock=fixed_now)
                publish_document_version(wdb, document_id=ref_up.document.document_id, version_number=1, expected_active_version=None, clock=fixed_now)
                publish_document_version(wdb, document_id=war_up.document.document_id, version_number=1, expected_active_version=None, clock=fixed_now)
                retire_document_version(wdb, document_id=war_up.document.document_id, version_number=1, clock=fixed_now)

            def _eval_scenario(scenario_name: str) -> tuple[list[QueryEvalResult], list[QueryEvalResult]]:
                b_res: list[QueryEvalResult] = []
                i_res: list[QueryEvalResult] = []
                with session_scope(read_factory) as rdb:
                    for spec in EVALUATION_QUERIES:
                        if spec.scenario != scenario_name:
                            continue
                        for fn, bucket in (
                            (search_published_knowledge_baseline, b_res),
                            (search_published_knowledge, i_res),
                        ):
                            hits = fn(rdb, query=spec.query, limit=3)
                            labels = [f"{h.document_title} :: {h.section_title}" for h in hits]
                            first_rank = next(
                                (idx for idx, h in enumerate(hits, start=1) if _is_relevant(h, spec)),
                                None,
                            )
                            rel_cnt = sum(1 for h in hits if _is_relevant(h, spec))
                            inc_cnt = len(hits) - rel_cnt
                            passed = (
                                (len(hits) == 0)
                                if spec.no_answer_expected
                                else (first_rank == 1 and inc_cnt == 0)
                            )
                            bucket.append(
                                QueryEvalResult(
                                    query_id=spec.query_id,
                                    query=spec.query,
                                    scenario=spec.scenario,
                                    no_answer_expected=spec.no_answer_expected,
                                    returned_top3=labels,
                                    first_relevant_rank=first_rank,
                                    relevant_in_top3=rel_cnt,
                                    incorrect_in_top3=inc_cnt,
                                    passed=passed,
                                )
                            )
                return b_res, i_res

            b_active, i_active = _eval_scenario("all_active")

            # Retire Refund Processing Policy and run refund_retired scenario
            with session_scope(write_factory) as wdb:
                retire_document_version(
                    wdb,
                    document_id=ref_up.document.document_id,
                    version_number=1,
                    clock=fixed_now,
                )

            b_ret, i_ret = _eval_scenario("refund_retired")
        finally:
            engine.dispose()

    baseline_all = b_active + b_ret
    improved_all = i_active + i_ret

    return {
        "dataset_queries": len(EVALUATION_QUERIES),
        "baseline_metrics": _compute_metrics(baseline_all),
        "improved_metrics": _compute_metrics(improved_all),
        "baseline_results": [asdict(r) for r in baseline_all],
        "improved_results": [asdict(r) for r in improved_all],
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Evaluate Relay baseline vs improved FTS5 retrieval on an isolated disposable DB."
    )
    parser.add_argument("--json", action="store_true", help="Output full JSON report.")
    args = parser.parse_args(argv)

    report = run_retrieval_evaluation()
    if args.json:
        print(json.dumps(report, indent=2))
        return 0

    b = report["baseline_metrics"]
    im = report["improved_metrics"]
    print(f"Relay Knowledge Retrieval Evaluation ({report['dataset_queries']} deterministic queries)")
    print("=" * 72)
    print(f"{'Metric':<36} {'Baseline (v1 OR)':<18} {'Improved (M10.1)':<18}")
    print("-" * 72)
    rows = [
        ("Hit Rate@1 (positive)", f"{b['hit_rate_at_1']:.1%} ({b['hit_rate_at_1_fraction']})", f"{im['hit_rate_at_1']:.1%} ({im['hit_rate_at_1_fraction']})"),
        ("Hit Rate@3 (positive)", f"{b['hit_rate_at_3']:.1%} ({b['hit_rate_at_3_fraction']})", f"{im['hit_rate_at_3']:.1%} ({im['hit_rate_at_3_fraction']})"),
        ("Precision@3 (positive passages)", f"{b['precision_at_3']:.1%} ({b['precision_at_3_fraction']})", f"{im['precision_at_3']:.1%} ({im['precision_at_3_fraction']})"),
        ("Mean Reciprocal Rank (MRR)", f"{b['mrr']:.4f}", f"{im['mrr']:.4f}"),
        ("No-answer accuracy", f"{b['no_answer_accuracy']:.1%} ({b['no_answer_accuracy_fraction']})", f"{im['no_answer_accuracy']:.1%} ({im['no_answer_accuracy_fraction']})"),
        ("Incorrect evidence query rate", f"{b['incorrect_evidence_query_rate']:.1%} ({b['incorrect_evidence_query_fraction']})", f"{im['incorrect_evidence_query_rate']:.1%} ({im['incorrect_evidence_query_fraction']})"),
        ("Incorrect evidence passage rate", f"{b['incorrect_evidence_passage_rate']:.1%} ({b['incorrect_evidence_passage_fraction']})", f"{im['incorrect_evidence_passage_rate']:.1%} ({im['incorrect_evidence_passage_fraction']})"),
        ("Strict queries passed", f"{b['queries_passed']}/{b['total_queries']}", f"{im['queries_passed']}/{im['total_queries']}"),
    ]
    for label, bv, iv in rows:
        print(f"{label:<36} {bv:<18} {iv:<18}")

    failed_improved = [r for r in report["improved_results"] if not r["passed"]]
    if failed_improved:
        print("\nQueries with misses or extra top-3 passages in Improved:")
        for item in failed_improved:
            print(f"  - {item['query_id']}: {item['query']!r} -> {item['returned_top3']}")
    else:
        print("\nAll 28 evaluation queries met strict expected/no-answer criteria.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
