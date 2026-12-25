"""
Scores tenders against a user profile using Claude, with keyword matching as fallback.
"""

import logging
from db.supabase_client import get_client

logger = logging.getLogger(__name__)

CHUNK_SIZE = 100  # keeps the id list within URL length limits


async def score_new_tenders(tender_ids: list[str], profile_id: str, rescore: bool = False):
    """Scores every tender that Claude has not yet scored for this profile (all if rescore)."""
    if not tender_ids:
        return

    client = get_client()
    from processor.ai_processor import keyword_score, ai_process_tender
    from scraper.base import Tender

    profile = client.table("profiles").select("user_id").eq(
        "id", profile_id
    ).single().execute().data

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

    # Only Claude writes summaries, so a missing one means its scoring failed: retry.
    pending = [t for t in tenders if rescore or t["id"] not in scored or not t.get("summary")]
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

        result = ai_process_tender(t)
        if result["summary"]:
            score = result["score"]
            client.table("tenders").update(
                {"summary": result["summary"]}
            ).eq("id", row["id"]).execute()
        else:
            ai_failures += 1
            if row["id"] in scored:
                continue  # keep the earlier score

        client.table("tender_scores").upsert({
            "tender_id":        row["id"],
            "profile_id":       profile_id,
            "user_id":          profile["user_id"],
            "score":            score,
            "matched_keywords": matched,
        }, on_conflict="tender_id,profile_id").execute()

    logger.info(
        f"Scoring Profil {profile_id}: {len(pending)} bewertet, "
        f"{len(tenders) - len(pending)} bereits bekannt, {ai_failures} ohne KI-Bewertung"
    )
