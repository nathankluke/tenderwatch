from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from middleware.auth import get_user_id
from db.supabase_client import get_client
from services.access import require_member

router = APIRouter()

SCAN_PAUSE_MINUTES = 10


@router.get("")
def get_dashboard(user_id: str = Depends(get_user_id)):
    last = get_client().table("scrape_runs").select("started_at, status").order(
        "started_at", desc=True
    ).limit(1).execute().data
    return {
        "last_scrape_at": last[0]["started_at"] if last else None,
        "last_scrape_status": last[0]["status"] if last else None,
    }


@router.post("/scan")
def trigger_scan(
    background_tasks: BackgroundTasks,
    profile_id: str = Query(...),
    user_id: str = Depends(get_user_id),
):
    """User-facing manual scan of one of the user's profiles."""
    require_member(profile_id, user_id)

    # Two scans at once would pay for reading the same tenders twice
    since = (datetime.now(timezone.utc) - timedelta(minutes=SCAN_PAUSE_MINUTES)).isoformat()
    if get_client().table("scrape_runs").select("id").gte("started_at", since).limit(1).execute().data:
        raise HTTPException(409, "Es läuft schon ein Scan")

    from routers.internal import run_pipeline
    background_tasks.add_task(run_pipeline, profile_id=profile_id)
    return {"status": "started"}
