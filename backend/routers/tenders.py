from fastapi import APIRouter, Depends, Query, HTTPException
from typing import Optional
from middleware.auth import get_user_id
from db.supabase_client import get_client
from models.schemas import TenderRatingUpdate, TenderStatusUpdate
from routers.projects import set_project_status
from services.access import require_member
from services.scoring_service import open_scores

router = APIRouter()


@router.get("")
async def list_tenders(
    profile_id: Optional[str] = Query(None),
    min_score: int = Query(0),
    platform: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    limit: int = Query(50, le=200),
    offset: int = Query(0),
    user_id: str = Depends(get_user_id),
):
    client = get_client()
    columns = (
        "id, external_id, platform, title, client, deadline, "
        "publication_date, summary, url, pdf_url, created_at, facts"
    )

    if profile_id:
        # Rank in the database: sorting single pages would hide the best matches
        require_member(profile_id, user_id)
        query = open_scores(profile_id, "score, matched_keywords", columns).gte("score", min_score)
        if platform:
            query = query.eq("tenders.platform", platform)
        if search:
            query = query.ilike("tenders.title", f"%{search}%")
        rows = query.order("rank", desc=True).order("scored_at", desc=True).order(
            "tender_id"
        ).range(offset, offset + limit - 1).execute().data
        tenders = [
            {
                **r["tenders"],
                "score": r["score"],
                "matched_keywords": r["matched_keywords"] or [],
            }
            for r in rows
        ]
    else:
        query = client.table("tenders").select(columns)
        if platform:
            query = query.eq("platform", platform)
        if search:
            query = query.ilike("title", f"%{search}%")
        rows = query.order("created_at", desc=True).range(
            offset, offset + limit - 1
        ).execute().data
        tenders = [{**r, "score": None, "matched_keywords": []} for r in rows]

    if not tenders:
        return []

    status_map = {}
    if profile_id:
        status_map = {s["tender_id"]: s["status"] for s in client.table("tender_status").select(
            "tender_id, status"
        ).eq("profile_id", profile_id).in_("tender_id", [t["id"] for t in tenders]).execute().data}

    return [{**t, "status": status_map.get(t["id"])} for t in tenders]


@router.get("/overview")
async def overview(profile_id: str = Query(...), user_id: str = Depends(get_user_id)):
    """All open tenders of a profile with facts and ratings, best first; the UI filters them."""
    require_member(profile_id, user_id)
    rows = open_scores(
        profile_id, "score, rank, reason, matched_keywords",
        "id, external_id, platform, title, client, deadline, publication_date, "
        "summary, url, pdf_url, created_at, facts, analysis",
    ).order("rank", desc=True).order("tender_id").limit(1000).execute().data

    client = get_client()
    ratings = {r["tender_id"]: r for r in client.table("tender_ratings").select(
        "tender_id, rating, note, rated_at"
    ).eq("profile_id", profile_id).execute().data}
    statuses = {s["tender_id"]: s["status"] for s in client.table("tender_status").select(
        "tender_id, status"
    ).eq("profile_id", profile_id).execute().data}

    result = []
    for row in rows:
        tender = row.pop("tenders")
        rating = ratings.get(tender["id"], {})
        result.append({
            **tender, **row,
            "status": statuses.get(tender["id"]),
            "rating": rating.get("rating"),
            "note": rating.get("note"),
            "rated_at": rating.get("rated_at"),
        })
    return result


@router.get("/{tender_id}")
async def get_tender(
    tender_id: str, profile_id: str = Query(...), user_id: str = Depends(get_user_id)
):
    require_member(profile_id, user_id)
    client = get_client()
    result = client.table("tenders").select("*").eq("id", tender_id).single().execute()
    if not result.data:
        raise HTTPException(404, "Ausschreibung nicht gefunden")
    tender = result.data

    # What this profile's team knows about it
    for table, columns in (("tender_status", ["status", "notes"]), ("tender_scores", ["score", "reason"])):
        rows = client.table(table).select(", ".join(columns)).eq("tender_id", tender_id).eq(
            "profile_id", profile_id
        ).execute().data
        tender.update(rows[0] if rows else dict.fromkeys(columns))

    return tender


@router.post("/{tender_id}/status")
async def set_status(
    tender_id: str,
    body: TenderStatusUpdate,
    user_id: str = Depends(get_user_id),
):
    require_member(body.profile_id, user_id)
    set_project_status(tender_id, body.profile_id, user_id, body.status)
    return {"status": body.status}


@router.delete("/{tender_id}/status", status_code=204)
async def remove_status(
    tender_id: str, profile_id: str = Query(...), user_id: str = Depends(get_user_id)
):
    require_member(profile_id, user_id)
    get_client().table("tender_status").delete().eq("tender_id", tender_id).eq(
        "profile_id", profile_id
    ).execute()


@router.put("/{tender_id}/rating")
async def rate(tender_id: str, body: TenderRatingUpdate, user_id: str = Depends(get_user_id)):
    require_member(body.profile_id, user_id)
    get_client().table("tender_ratings").upsert({
        "tender_id": tender_id,
        "profile_id": body.profile_id,
        "user_id": user_id,
        "rating": body.rating,
        "note": body.note,
        "rated_at": "now()",
    }, on_conflict="tender_id,profile_id").execute()
    return {"status": _sync_interested(tender_id, user_id, body.profile_id, body.rating == "passt")}


@router.delete("/{tender_id}/rating")
async def remove_rating(
    tender_id: str, profile_id: str = Query(...), user_id: str = Depends(get_user_id)
):
    require_member(profile_id, user_id)
    get_client().table("tender_ratings").delete().eq("tender_id", tender_id).eq(
        "profile_id", profile_id
    ).execute()
    return {"status": _sync_interested(tender_id, user_id, profile_id, False)}


def _sync_interested(tender_id: str, user_id: str, profile_id: str, fits: bool) -> Optional[str]:
    """Lists fitting tenders as 'interested' unless work on them has already begun."""
    client = get_client()
    key = {"tender_id": tender_id, "profile_id": profile_id}
    current = client.table("tender_status").select("status").match(key).execute().data
    status = current[0]["status"] if current else None

    if fits and status is None:
        set_project_status(tender_id, profile_id, user_id, "interested")
        return "interested"
    if not fits and status == "interested":
        votes = client.table("tender_votes").select("user_id").match(key).execute().data
        if any(v["user_id"] != user_id for v in votes):
            return status  # others have already given their opinion, so only they end it together
        client.table("tender_status").delete().match(key).execute()
        return None
    return status


@router.post("/{tender_id}/extract-keywords")
async def extract_keywords_from_tender(
    tender_id: str,
    profile_id: str,
    user_id: str = Depends(get_user_id),
):
    """
    'Send Bekanntmachung' button: extracts keywords from this tender's
    description/summary and returns them for user approval.
    """
    require_member(profile_id, user_id)
    client = get_client()
    tender = client.table("tenders").select(
        "title, client, description, summary"
    ).eq("id", tender_id).single().execute()
    if not tender.data:
        raise HTTPException(404, "Ausschreibung nicht gefunden")

    t = tender.data
    text = "\n".join(filter(None, [
        f"Titel: {t.get('title', '')}",
        f"Auftraggeber: {t.get('client', '')}",
        f"Zusammenfassung: {t.get('summary', '')}",
        f"Beschreibung: {t.get('description', '') or ''}",
    ]))

    from services.ai_service import extract_keywords_from_text
    keywords = await extract_keywords_from_text(text)
    return {"tender_id": tender_id, "extracted_keywords": keywords}
