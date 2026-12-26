"""Tenders a team is working on: who does what, how urgent it is and whether everyone agrees."""

from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query

from db.supabase_client import get_client
from middleware.auth import get_user_id
from models.schemas import ProjectUpdate, VoteUpdate
from services.access import require_member

router = APIRouter()

VOTE_DAYS = 5


def set_project_status(tender_id: str, profile_id: str, user_id: str, status: str):
    """Marking a tender as interesting asks the team for approval; the person marking it agrees."""
    client = get_client()
    key = {"tender_id": tender_id, "profile_id": profile_id}
    existing = client.table("tender_status").select("vote_until").match(key).execute().data
    values = {"status": status, "updated_at": "now()"}
    if status == "interested" and not (existing and existing[0]["vote_until"]):
        deadline = client.table("tenders").select("deadline").eq(
            "id", tender_id
        ).single().execute().data["deadline"]
        until = str(date.today() + timedelta(days=VOTE_DAYS))
        values["vote_until"] = min(until, deadline) if deadline and deadline >= str(date.today()) else until

    if existing:
        client.table("tender_status").update(values).match(key).execute()
    else:
        client.table("tender_status").insert({**key, "user_id": user_id, **values}).execute()
        if status == "interested":
            _save_vote(key, user_id, True, None)


def _save_vote(key: dict, user_id: str, approve: bool, comment: str | None):
    get_client().table("tender_votes").upsert({
        **key, "user_id": user_id, "approve": approve, "comment": comment, "voted_at": "now()",
    }, on_conflict="tender_id,profile_id,user_id").execute()


def _load_project(tender_id: str, profile_id: str, user_id: str) -> tuple[dict, dict]:
    require_member(profile_id, user_id)
    key = {"tender_id": tender_id, "profile_id": profile_id}
    project = get_client().table("tender_status").select("*").match(key).execute().data
    if not project:
        raise HTTPException(404, "Projekt nicht gefunden")
    return key, project[0]


@router.get("")
def list_projects(profile_id: str = Query(...), user_id: str = Depends(get_user_id)):
    require_member(profile_id, user_id)
    client = get_client()
    rows = client.table("tender_status").select(
        "tender_id, status, notes, priority, vote_until, updated_at, "
        "tenders(id, external_id, platform, title, client, deadline, publication_date, "
        "summary, url, pdf_url, created_at, facts, analysis)"
    ).eq("profile_id", profile_id).in_(
        "status", ["interested", "working_on", "bid", "no_bid"]
    ).order("updated_at", desc=True).execute().data

    def by_tender(table: str, columns: str) -> dict[str, list]:
        grouped = {}
        for r in client.table(table).select(f"tender_id, {columns}").eq(
            "profile_id", profile_id
        ).execute().data:
            grouped.setdefault(r.pop("tender_id"), []).append(r)
        return grouped

    assignees = by_tender("tender_assignees", "user_id")
    votes = by_tender("tender_votes", "user_id, approve, comment")
    ids = [r["tender_id"] for r in rows]
    scores = {
        r["tender_id"]: r["score"] for i in range(0, len(ids), 100)
        for r in client.table("tender_scores").select("tender_id, score").eq(
            "profile_id", profile_id
        ).in_("tender_id", ids[i:i + 100]).execute().data
    }
    return [
        {
            **r.pop("tenders"),
            **{k: r[k] for k in ("status", "notes", "priority", "vote_until")},
            "score": scores.get(r["tender_id"]),
            "assignees": [a["user_id"] for a in assignees.get(r["tender_id"], [])],
            "votes": votes.get(r["tender_id"], []),
        }
        for r in rows
    ]


@router.put("/{tender_id}")
def update_project(tender_id: str, body: ProjectUpdate, user_id: str = Depends(get_user_id)):
    key, _ = _load_project(tender_id, body.profile_id, user_id)
    client = get_client()
    changes = body.model_dump(mode="json", exclude_unset=True, exclude={"profile_id", "assignees"})
    if changes:
        client.table("tender_status").update(changes).match(key).execute()

    if body.assignees is not None:
        members = {m["user_id"] for m in client.table("profile_members").select("user_id").eq(
            "profile_id", body.profile_id
        ).execute().data}
        wanted = set(body.assignees)
        if not wanted <= members:
            raise HTTPException(400, "Nur Teammitglieder können zugeordnet werden")
        current = {a["user_id"] for a in client.table("tender_assignees").select(
            "user_id"
        ).match(key).execute().data}
        if current - wanted:
            client.table("tender_assignees").delete().match(key).in_(
                "user_id", list(current - wanted)
            ).execute()
        if wanted - current:
            client.table("tender_assignees").insert(
                [{**key, "user_id": u} for u in wanted - current]
            ).execute()
    return {"ok": True}


@router.put("/{tender_id}/vote")
def vote(tender_id: str, body: VoteUpdate, user_id: str = Depends(get_user_id)):
    key, project = _load_project(tender_id, body.profile_id, user_id)
    if project["status"] != "interested":
        raise HTTPException(409, "Über dieses Projekt wird nicht mehr abgestimmt")
    if project["vote_until"] and project["vote_until"] < str(date.today()):
        raise HTTPException(409, "Die Frist für die Zustimmung ist abgelaufen")
    _save_vote(key, user_id, body.approve, body.comment)
    return {"ok": True}
