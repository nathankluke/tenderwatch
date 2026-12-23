"""
Internal endpoints – protected by X-Service-Key header, NOT user JWT.
Called by the APScheduler process on the same machine.
"""

import asyncio
import logging
import os
from fastapi import APIRouter, Header, HTTPException, BackgroundTasks

router = APIRouter()
logger = logging.getLogger("pipeline")
SERVICE_KEY = os.getenv("INTERNAL_SERVICE_SECRET", "")


def _verify_key(x_service_key: str = Header(...)):
    if not SERVICE_KEY or x_service_key != SERVICE_KEY:
        raise HTTPException(403, "Forbidden")


@router.post("/run-scrapers")
async def run_scrapers(
    background_tasks: BackgroundTasks,
    x_service_key: str = Header(...),
    profile_id: str = None,
):
    _verify_key(x_service_key)
    background_tasks.add_task(_run_pipeline, profile_id=profile_id)
    return {"status": "started"}


def _run_pipeline(profile_id: str = None):
    # Sync on purpose: FastAPI then runs it in a thread, so the blocking
    # scraper/Claude calls don't freeze the API for other users.
    asyncio.run(_pipeline(profile_id))


async def _pipeline(profile_id: str = None):
    """Scrape and score one profile (manual scan) or all profiles plus digest (daily run)."""
    from db.supabase_client import get_client
    from services.scraper_runner import run_all_scrapers
    from services.scoring_service import score_new_tenders
    from services.email_service import send_digests

    logger.info(f"Pipeline gestartet (profile_id={profile_id})")

    if profile_id:
        profile_ids = [profile_id]
    else:
        profiles = get_client().table("profiles").select("id").execute()
        profile_ids = [p["id"] for p in profiles.data]

    for pid in profile_ids:
        try:
            tender_ids = await run_all_scrapers(profile_id=pid)
            await score_new_tenders(tender_ids, pid)
        except Exception as e:
            logger.error(f"Pipeline Fehler (Profil {pid}): {e}")

    if not profile_id:
        try:
            await send_digests()
        except Exception as e:
            logger.error(f"E-Mail Fehler: {e}")

    logger.info("Pipeline abgeschlossen")
