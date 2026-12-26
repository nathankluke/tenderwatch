import logging
import smtplib

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from middleware.auth import get_user_id, verify_token
from db.supabase_client import get_client
from models.schemas import ProfileCreate, ProfileUpdate
from services.access import add_member, require_member, require_owner

router = APIRouter()
logger = logging.getLogger(__name__)


@router.get("")
async def list_profiles(user_id: str = Depends(get_user_id)):
    client = get_client()
    roles = {m["profile_id"]: m["role"] for m in client.table("profile_members").select(
        "profile_id, role"
    ).eq("user_id", user_id).execute().data}
    if not roles:
        return []
    profiles = client.table("profiles").select("*").in_("id", list(roles)).order(
        "created_at"
    ).execute().data
    return [{**p, "role": roles[p["id"]]} for p in profiles]


@router.post("", status_code=201)
async def create_profile(body: ProfileCreate, user: dict = Depends(verify_token)):
    client = get_client()
    result = client.table("profiles").insert({
        "user_id": user["sub"],
        "name": body.name,
        "description": body.description,
    }).execute()
    profile = result.data[0]
    add_member(profile["id"], user["sub"], user["email"], user["email"].split("@")[0], "owner")
    return {**profile, "role": "owner"}


@router.get("/{profile_id}")
async def get_profile(profile_id: str, user_id: str = Depends(get_user_id)):
    member = require_member(profile_id, user_id)
    result = get_client().table("profiles").select("*").eq("id", profile_id).single().execute()
    return {**result.data, "role": member["role"]}


@router.put("/{profile_id}")
async def update_profile(
    profile_id: str,
    body: ProfileUpdate,
    background_tasks: BackgroundTasks,
    user_id: str = Depends(get_user_id),
):
    require_member(profile_id, user_id)
    client = get_client()
    updates = body.model_dump(exclude_none=True)
    if not updates:
        raise HTTPException(400, "Keine Änderungen angegeben")
    updates["updated_at"] = "now()"
    if "search_profile" in updates:
        updates["learned_at"] = "now()"
    result = client.table("profiles").update(updates).eq("id", profile_id).execute()
    if "search_profile" in updates:
        from services.scoring_service import rescore_top
        background_tasks.add_task(rescore_top, profile_id)
    return result.data[0]


@router.post("/{profile_id}/learn")
def learn(profile_id: str, user_id: str = Depends(get_user_id)):
    """Proposes a search profile from the ratings; the user reviews and saves it."""
    require_member(profile_id, user_id)
    profile = get_client().table("profiles").select("*").eq("id", profile_id).single().execute().data
    from services.learning_service import propose_search_profile
    return {"proposal": propose_search_profile(profile)}


@router.delete("/{profile_id}", status_code=204)
async def delete_profile(profile_id: str, user_id: str = Depends(get_user_id)):
    require_owner(profile_id, user_id)
    get_client().table("profiles").delete().eq("id", profile_id).execute()


@router.post("/{profile_id}/test-email")
def test_email(profile_id: str, user: dict = Depends(verify_token)):
    """Sends a test to the signed-in user, so a wrong mail password shows before the daily run."""
    require_member(profile_id, user["sub"])
    from services.email_service import send_test
    try:
        send_test(user["email"])
    except Exception as e:
        logger.error(f"Test-E-Mail Fehler: {e}")
        # Gmail answers a refused password with an error or just hangs up
        refused = isinstance(e, (smtplib.SMTPAuthenticationError, smtplib.SMTPServerDisconnected))
        raise HTTPException(502, "login" if refused else "smtp")
    return {"email": user["email"]}


@router.put("/{profile_id}/email-toggle")
async def toggle_email(profile_id: str, user_id: str = Depends(get_user_id)):
    require_member(profile_id, user_id)
    client = get_client()
    # Get current value
    current = client.table("profiles").select("daily_email_enabled").eq(
        "id", profile_id
    ).single().execute()
    new_val = not current.data["daily_email_enabled"]
    client.table("profiles").update({"daily_email_enabled": new_val}).eq(
        "id", profile_id
    ).execute()
    return {"daily_email_enabled": new_val}
