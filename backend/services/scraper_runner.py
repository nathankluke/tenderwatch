"""
Orchestrates all scrapers and saves results to Supabase.
Maps the Tender dataclass (from scraper/base.py) to the Supabase schema.
"""

import logging
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from db.supabase_client import get_client
from scraper import ALL_SCRAPERS

logger = logging.getLogger(__name__)


def _load_profile_keywords(profile_id: str) -> tuple[list[str], list[str]]:
    """Returns (search terms with service keywords first, buyer names)."""
    result = get_client().table("keywords").select("keyword, category").eq(
        "profile_id", profile_id
    ).eq("approved", True).order("created_at").execute()

    by_category = {"leistung": [], "allgemein": [], "firma": []}
    for row in result.data:
        by_category.get(row["category"], by_category["allgemein"]).append(
            row["keyword"].replace('"', "")
        )
    return by_category["leistung"] + by_category["allgemein"], by_category["firma"]


def _dedupe_key(title: str, client: str | None) -> tuple[str, str]:
    return title.strip().lower(), (client or "").strip().lower()


def _save_tender(client, data: dict) -> str | None:
    """Stores a tender; a republished notice updates the existing row instead of adding one."""
    query = client.table("tenders").select("id, external_id, publication_date").eq(
        "platform", data["platform"]
    ).eq("title", data["title"])
    query = query.eq("client", data["client"]) if data["client"] else query.is_("client", "null")
    existing = query.execute().data

    if existing and all(r["external_id"] != data["external_id"] for r in existing):
        latest = max(existing, key=lambda r: r["publication_date"] or "")
        if (data["publication_date"] or "") > (latest["publication_date"] or ""):
            client.table("tenders").update(data).eq("id", latest["id"]).execute()
        return latest["id"]

    result = client.table("tenders").upsert(
        data, on_conflict="external_id,platform"
    ).execute()
    return result.data[0]["id"] if result.data else None


def _load_scraper_config() -> dict:
    """Load scraper config from Supabase settings or return sensible defaults."""
    try:
        client = get_client()
        result = client.table("settings").select("value").eq(
            "key", "scraper_config"
        ).limit(1).execute()
        if result.data:
            import json
            return json.loads(result.data[0]["value"]) if isinstance(result.data[0]["value"], str) else result.data[0]["value"]
    except Exception:
        pass
    return {}


async def run_all_scrapers(profile_id: str = None) -> list[str]:
    """
    Runs all scrapers with profile-specific keywords.
    Upserts tenders into Supabase and links them to the profile.
    Returns the UUIDs of all tenders found (new and already known).
    """
    client = get_client()
    new_ids = []
    config = _load_scraper_config()

    # Load keywords for this profile
    keywords, buyers = [], []
    if profile_id:
        keywords, buyers = _load_profile_keywords(profile_id)

    if not keywords and not buyers:
        logger.warning("Keine Keywords gefunden — Scraper übersprungen.")
        return []

    # Pass keywords into config so scrapers can use them
    config["keywords"] = keywords
    config["buyers"] = buyers

    for ScraperClass in ALL_SCRAPERS:
        platform_name = getattr(ScraperClass, 'PLATFORM_NAME', ScraperClass.__name__)

        run_record = client.table("scrape_runs").insert({
            "platform": platform_name,
            "status": "running",
        }).execute()
        run_id = run_record.data[0]["id"]

        try:
            scraper = ScraperClass(config=config)
            tenders = scraper.fetch(keywords=keywords)
            logger.info(f"{platform_name}: {len(tenders)} gefunden")

            # Newest first, so a republished notice wins over its older version
            tenders.sort(key=lambda t: t.publication_date or "", reverse=True)
            unique = {}
            for t in tenders:
                unique.setdefault(_dedupe_key(t.title, t.client), t)
            tenders = list(unique.values())
            logger.info(f"{platform_name}: {len(tenders)} nach Deduplizierung")

            platform_new = 0
            for t in tenders:
                external_id = (getattr(t, 'id', None) or
                               getattr(t, 'externe_id', None) or "")
                if not external_id:
                    continue

                tender_data = {
                    "external_id":      str(external_id),
                    "platform":         getattr(t, 'platform', getattr(t, 'plattform', platform_name)),
                    "title":            getattr(t, 'title', getattr(t, 'titel', '')) or '',
                    "client":           getattr(t, 'client', getattr(t, 'auftraggeber', None)) or None,
                    "deadline":         _safe_date(getattr(t, 'deadline', getattr(t, 'frist', None))),
                    "publication_date": _safe_date(getattr(t, 'publication_date', getattr(t, 'veroeffentlicht', None))),
                    "description":      (getattr(t, 'description', getattr(t, 'beschreibung', None)) or '')[:6000],
                    "url":              getattr(t, 'detail_url', getattr(t, 'url', None)) or None,
                    "pdf_url":          getattr(t, 'pdf_url', None) or None,
                    "facts":            t.facts,
                }

                tender_uuid = _save_tender(client, tender_data)

                if tender_uuid:
                    new_ids.append(tender_uuid)
                    platform_new += 1

                    # Link tender to profile
                    if profile_id:
                        try:
                            client.table("profile_tenders").upsert({
                                "profile_id": profile_id,
                                "tender_id": tender_uuid,
                            }, on_conflict="profile_id,tender_id").execute()
                        except Exception:
                            pass  # Table might not exist yet

            client.table("scrape_runs").update({
                "status":        "success",
                "tenders_found": len(tenders),
                "tenders_new":   platform_new,
                "finished_at":   "now()",
            }).eq("id", run_id).execute()

        except Exception as e:
            logger.error(f"{platform_name} Fehler: {e}")
            client.table("scrape_runs").update({
                "status":        "error",
                "error_message": str(e)[:500],
                "finished_at":   "now()",
            }).eq("id", run_id).execute()

    logger.info(f"Scraping gesamt: {len(new_ids)} Ausschreibungen")
    return new_ids


def _safe_date(value) -> str | None:
    """Returns YYYY-MM-DD string or None."""
    if not value:
        return None
    s = str(value).strip()
    if len(s) >= 10 and s[4] == '-':
        return s[:10]
    return None
