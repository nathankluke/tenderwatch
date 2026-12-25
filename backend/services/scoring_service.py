"""
Scores tenders against a user profile using Claude, with keyword matching as fallback.
"""

import asyncio
import logging
from datetime import date, timedelta
from db.supabase_client import get_client
from services.learning_service import format_examples, load_examples

logger = logging.getLogger(__name__)

CHUNK_SIZE = 100  # keeps the id list within URL length limits
RESCORE_TOP = 60


async def score_new_tenders(tender_ids: list[str], profile_id: str, rescore: bool = False):
    """Scores every tender that Claude has not yet scored for this profile (all if rescore)."""
    if not tender_ids:
        return

    client = get_client()
    from processor.ai_processor import keyword_score, ai_process_tender
    from scraper.base import Tender

    profile = client.table("profiles").select("user_id, search_profile").eq(
        "id", profile_id
    ).single().execute().data

    examples = load_examples(profile_id)

    kw_result = client.table("keywords").select("keyword, category").eq(
        "profile_id", profile_id
    ).eq("approved", True).execute()

    keywords_dict    = {"primary": [], "secondary": []}
    priority_clients = []
    for kw in kw_result.data:
        if kw["category"] == "leistung":
            keywords_dict["primary"].append(kw["keyword"])
        elif kw["category"] == "firma":
            priority_clients.append(kw["keyword"])
        else:
            keywords_dict["secondary"].append(kw["keyword"])

    tenders, scored = [], set()
    unique_ids = list(dict.fromkeys(tender_ids))
    for i in range(0, len(unique_ids), CHUNK_SIZE):
        chunk = unique_ids[i:i + CHUNK_SIZE]
        tenders += client.table("tenders").select("*").in_("id", chunk).execute().data
        scored |= {
            r["tender_id"] for r in client.table("tender_scores").select("tender_id").eq(
                "profile_id", profile_id
            ).in_("tender_id", chunk).execute().data
        }

    # Only Claude writes the analysis, so a missing one means it has not succeeded yet
    pending = [t for t in tenders if rescore or t["id"] not in scored or not t.get("analysis")]
    ai_failures = 0

    for row in pending:
        t = Tender(
            id=row["external_id"],
            platform=row["platform"],
            title=row.get("title") or "",
            client=row.get("client") or "",
            description=row.get("description") or "",
        )
        score, matched = keyword_score(t, keywords_dict, priority_clients)
        values = {"score": score, "rank": score * 10}

        result = ai_process_tender(
            t, profile["search_profile"], format_examples(examples, skip_tender_id=row["id"])
        )
        if result:
            values = {k: result[k] for k in ("score", "rank", "reason")}
            client.table("tenders").update(
                {"summary": result["summary"], "analysis": result["analysis"]}
            ).eq("id", row["id"]).execute()
        else:
            ai_failures += 1
            if row["id"] in scored:
                continue  # keep the earlier score

        client.table("tender_scores").upsert({
            "tender_id":        row["id"],
            "profile_id":       profile_id,
            "user_id":          profile["user_id"],
            "matched_keywords": matched,
            **values,
        }, on_conflict="tender_id,profile_id").execute()

    logger.info(
        f"Scoring Profil {profile_id}: {len(pending)} bewertet, "
        f"{len(tenders) - len(pending)} bereits bekannt, {ai_failures} ohne KI-Bewertung"
    )


def rescore_top(profile_id: str):
    """Applies a changed search profile to the best open tenders."""
    rows = open_scores(profile_id, "tender_id").order(
        "rank", desc=True
    ).limit(RESCORE_TOP).execute().data
    asyncio.run(score_new_tenders([r["tender_id"] for r in rows], profile_id, rescore=True))


def open_scores(profile_id: str, columns: str, tender_columns: str = "id"):
    """Query for a profile's scores of tenders that can still be bid on."""
    today = date.today()
    return get_client().table("tender_scores").select(
        f"{columns}, tenders!inner({tender_columns})"
    ).eq("profile_id", profile_id).or_(
        f"deadline.gte.{today},"
        f"and(deadline.is.null,publication_date.gte.{today - timedelta(days=60)})",
        reference_table="tenders",
    )
