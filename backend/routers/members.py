"""Team of a profile. Invitations are links the owner passes on; signup itself stays closed."""

import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from supabase_auth.errors import AuthApiError

from db.supabase_client import get_client
from middleware.auth import get_user_id, verify_token
from models.schemas import InviteAccept, InviteCreate, InviteToken, MemberUpdate
from services.access import add_member, require_member, require_owner

router = APIRouter()
invites_router = APIRouter()

INVITE_DAYS = 7


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _now() -> datetime:
    return datetime.now(timezone.utc)


@router.get("/{profile_id}/members")
def list_members(profile_id: str, user_id: str = Depends(get_user_id)):
    me = require_member(profile_id, user_id)
    client = get_client()
    members = client.table("profile_members").select("user_id, name, email, role").eq(
        "profile_id", profile_id
    ).order("created_at").execute().data
    invites = client.table("profile_invites").select("id, name, email, expires_at").eq(
        "profile_id", profile_id
    ).order("created_at").execute().data if me["role"] == "owner" else []
    return {
        "role": me["role"],
        "members": [{**m, "me": m["user_id"] == user_id} for m in members],
        "invites": invites,
    }


@router.put("/{profile_id}/members/me")
def rename_me(profile_id: str, body: MemberUpdate, user_id: str = Depends(get_user_id)):
    require_member(profile_id, user_id)
    get_client().table("profile_members").update({"name": body.name}).eq(
        "profile_id", profile_id
    ).eq("user_id", user_id).execute()
    return {"name": body.name}


@router.delete("/{profile_id}/members/{member_id}", status_code=204)
def remove_member(profile_id: str, member_id: str, user_id: str = Depends(get_user_id)):
    require_owner(profile_id, user_id)
    if member_id == user_id:
        raise HTTPException(400, "Der Inhaber kann sich nicht selbst entfernen")
    get_client().table("profile_members").delete().eq("profile_id", profile_id).eq(
        "user_id", member_id
    ).execute()


@router.post("/{profile_id}/invites", status_code=201)
def invite(profile_id: str, body: InviteCreate, user_id: str = Depends(get_user_id)):
    """Returns the token once; only its hash is stored. Inviting again replaces the old link."""
    require_owner(profile_id, user_id)
    client = get_client()
    email = body.email.lower()
    if client.table("profile_members").select("user_id").eq("profile_id", profile_id).eq(
        "email", email
    ).execute().data:
        raise HTTPException(409, "Diese Person ist schon im Team")

    token = secrets.token_urlsafe(32)
    expires_at = (_now() + timedelta(days=INVITE_DAYS)).isoformat()
    client.table("profile_invites").upsert({
        "profile_id": profile_id, "email": email, "name": body.name,
        "token_hash": _hash(token), "expires_at": expires_at,
    }, on_conflict="profile_id,email").execute()
    return {"token": token, "expires_at": expires_at}


@router.delete("/{profile_id}/invites/{invite_id}", status_code=204)
def withdraw_invite(profile_id: str, invite_id: str, user_id: str = Depends(get_user_id)):
    require_owner(profile_id, user_id)
    get_client().table("profile_invites").delete().eq("id", invite_id).eq(
        "profile_id", profile_id
    ).execute()


def _find_invite(token: str) -> dict:
    invites = get_client().table("profile_invites").select("*").eq(
        "token_hash", _hash(token)
    ).gte("expires_at", _now().isoformat()).execute().data
    if not invites:
        raise HTTPException(404, "Die Einladung ist ungültig oder abgelaufen")
    return invites[0]


def _join(invite: dict, user_id: str, name: str):
    # Someone who already belongs to the team keeps their role
    client = get_client()
    if not client.table("profile_members").select("user_id").eq(
        "profile_id", invite["profile_id"]
    ).eq("user_id", user_id).execute().data:
        add_member(invite["profile_id"], user_id, invite["email"], name)
    client.table("profile_invites").delete().eq("id", invite["id"]).execute()


@invites_router.post("/info")
def invite_info(body: InviteToken):
    invite = _find_invite(body.token)
    profile = get_client().table("profiles").select("name").eq(
        "id", invite["profile_id"]
    ).single().execute().data
    return {"email": invite["email"], "name": invite["name"], "profile_name": profile["name"]}


@invites_router.post("/accept")
def accept_invite(body: InviteAccept):
    """Creates the invited person's account. 409 if they have one: they sign in and use /join."""
    invite = _find_invite(body.token)
    try:
        user = get_client().auth.admin.create_user({
            "email": invite["email"], "password": body.password, "email_confirm": True,
        }).user
    except AuthApiError as e:
        if e.code in ("email_exists", "user_already_exists"):
            raise HTTPException(409, "Für diese E-Mail gibt es schon ein Konto")
        if e.code == "weak_password":
            raise HTTPException(422, "Das Passwort ist zu schwach")
        raise
    _join(invite, user.id, body.name)
    return {"email": invite["email"]}


@invites_router.post("/join")
def join(body: InviteToken, user: dict = Depends(verify_token)):
    invite = _find_invite(body.token)
    if user.get("email", "").lower() != invite["email"]:
        raise HTTPException(403, "Die Einladung gilt für eine andere E-Mail-Adresse")
    _join(invite, user["sub"], invite["name"])
    return {"email": invite["email"]}
