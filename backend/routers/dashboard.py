from fastapi import APIRouter, Depends, Query, BackgroundTasks
from middleware.auth import get_user_id
from db.supabase_client import get_client
from services.access import require_member

router = APIRouter()


@router.get("")
async def get_dashboard(user_id: str = Depends(get_user_id)):
    last = get_client().table("scrape_runs").select("started_at, status").order(
        "started_at", desc=True
    ).limit(1).execute().data
    return {
        "last_scrape_at": last[0]["started_at"] if last else None,
        "last_scrape_status": last[0]["status"] if last else None,
    }


@router.post("/scan")
async def trigger_scan(
    background_tasks: BackgroundTasks,
    profile_id: str = Query(...),
    user_id: str = Depends(get_user_id),
):
    """User-facing manual scan of one of the user's profiles."""
    require_member(profile_id, user_id)

    from routers.internal import _run_pipeline
    background_tasks.add_task(_run_pipeline, profile_id=profile_id)
    return {"status": "started"}
