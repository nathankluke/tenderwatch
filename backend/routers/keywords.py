from fastapi import APIRouter, Depends, HTTPException
from middleware.auth import get_user_id
from db.supabase_client import get_client
from services.access import require_member
from models.schemas import KeywordCreate, KeywordList

router = APIRouter()


@router.get("/{profile_id}/keywords")
def list_keywords(profile_id: str, user_id: str = Depends(get_user_id)):
    require_member(profile_id, user_id)
    client = get_client()
    result = client.table("keywords").select("*").eq("profile_id", profile_id).order("category").order("keyword").execute()
    return result.data


def save_keywords(profile_id: str, user_id: str, keywords: list[KeywordCreate], source: str) -> list[dict]:
    """Saves keywords; one that the profile already has takes on the new category."""
    rows = {
        k.keyword.strip(): {
            "profile_id": profile_id,
            "user_id": user_id,
            "keyword": k.keyword.strip(),
            "category": k.category,
            "source": source,
            "approved": True,
        }
        for k in keywords if k.keyword.strip()
    }
    if not rows:
        return []
    return get_client().table("keywords").upsert(
        list(rows.values()), on_conflict="profile_id,keyword"
    ).execute().data


@router.post("/{profile_id}/keywords", status_code=201)
def add_keyword(profile_id: str, body: KeywordCreate, user_id: str = Depends(get_user_id)):
    require_member(profile_id, user_id)
    saved = save_keywords(profile_id, user_id, [body], "manual")
    if not saved:
        raise HTTPException(422, "Bitte einen Suchbegriff eingeben")
    return saved[0]


@router.delete("/{profile_id}/keywords/{keyword_id}", status_code=204)
def delete_keyword(
    profile_id: str,
    keyword_id: str,
    user_id: str = Depends(get_user_id),
):
    require_member(profile_id, user_id)
    client = get_client()
    client.table("keywords").delete().eq("id", keyword_id).eq(
        "profile_id", profile_id
    ).execute()


@router.post("/{profile_id}/keywords/approve")
def approve_keywords(profile_id: str, body: KeywordList, user_id: str = Depends(get_user_id)):
    """Saves the keywords the user picked from a tender."""
    require_member(profile_id, user_id)
    return {"inserted": len(save_keywords(profile_id, user_id, body.keywords, "tender_extracted"))}
