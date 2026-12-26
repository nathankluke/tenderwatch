"""Who may use a profile: its members share everything in it, the owner also manages the team."""

from fastapi import HTTPException

from db.supabase_client import get_client


def require_member(profile_id: str, user_id: str) -> dict:
    member = get_client().table("profile_members").select("*").eq(
        "profile_id", profile_id
    ).eq("user_id", user_id).execute().data
    if not member:
        raise HTTPException(404, "Profil nicht gefunden")
    return member[0]


def require_owner(profile_id: str, user_id: str) -> dict:
    member = require_member(profile_id, user_id)
    if member["role"] != "owner":
        raise HTTPException(403, "Das darf nur der Inhaber des Profils")
    return member


def add_member(profile_id: str, user_id: str, email: str, name: str, role: str = "member"):
    get_client().table("profile_members").upsert({
        "profile_id": profile_id, "user_id": user_id,
        "email": email, "name": name, "role": role,
    }, on_conflict="profile_id,user_id").execute()
