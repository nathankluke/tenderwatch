from datetime import date, timedelta
from fastapi import APIRouter, Depends, Query, HTTPException
from typing import Optional
from middleware.auth import get_user_id
from db.supabase_client import get_client
from models.schemas import TenderStatusUpdate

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
        "publication_date, summary, url, pdf_url, created_at"
    )

    if profile_id:
        # Rank in the database: sorting single pages would hide the best matches
        today = date.today()
        query = client.table("tender_scores").select(
            f"score, matched_keywords, tenders!inner({columns})"
        ).eq("profile_id", profile_id).eq("user_id", user_id).gte(
            "score", min_score
        ).or_(
            f"deadline.gte.{today},"
            f"and(deadline.is.null,publication_date.gte.{today - timedelta(days=60)})",
            reference_table="tenders",
        )
        if platform:
            query = query.eq("tenders.platform", platform)
        if search:
            query = query.ilike("tenders.title", f"%{search}%")
        rows = query.order("score", desc=True).order("scored_at", desc=True).order(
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

    status_result = client.table("tender_status").select("tender_id, status").eq(
        "user_id", user_id
    ).in_("tender_id", [t["id"] for t in tenders]).execute()
    status_map = {s["tender_id"]: s["status"] for s in status_result.data}

    return [{**t, "status": status_map.get(t["id"])} for t in tenders]


@router.get("/{tender_id}")
async def get_tender(tender_id: str, user_id: str = Depends(get_user_id)):
    client = get_client()
    result = client.table("tenders").select("*").eq("id", tender_id).single().execute()
    if not result.data:
        raise HTTPException(404, "Ausschreibung nicht gefunden")
    tender = result.data

    # Status
    status_result = client.table("tender_status").select("status, notes").eq(
        "tender_id", tender_id
    ).eq("user_id", user_id).execute()
    tender["status"] = status_result.data[0]["status"] if status_result.data else None
    tender["notes"] = status_result.data[0].get("notes") if status_result.data else None

    return tender


@router.post("/{tender_id}/status")
async def set_status(
    tender_id: str,
    body: TenderStatusUpdate,
    user_id: str = Depends(get_user_id),
):
    client = get_client()
    client.table("tender_status").upsert({
        "tender_id": tender_id,
        "user_id": user_id,
        "profile_id": body.profile_id,
        "status": body.status,
        "notes": body.notes,
        "updated_at": "now()",
    }, on_conflict="tender_id,user_id").execute()
    return {"status": body.status}


@router.delete("/{tender_id}/status", status_code=204)
async def remove_status(tender_id: str, user_id: str = Depends(get_user_id)):
    client = get_client()
    client.table("tender_status").delete().eq("tender_id", tender_id).eq(
        "user_id", user_id
    ).execute()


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
