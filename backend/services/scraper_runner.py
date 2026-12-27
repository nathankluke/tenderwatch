"""
Orchestrates all scrapers and saves results to Supabase.
Maps the Tender dataclass (from scraper/base.py) to the Supabase schema.
"""

import logging

from db.supabase_client import get_client
from scraper import ALL_SCRAPERS
from scraper.base import Tender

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


def _same_tender(a: dict, b: dict) -> bool:
    """TED gives all versions of a tender one procedure id; without it, title and client must do."""
    procedures = [(t.get("facts") or {}).get("procedure") for t in (a, b)]
    if all(procedures):
        return procedures[0] == procedures[1]
    return all(
        (a[k] or "").strip().lower() == (b[k] or "").strip().lower() for k in ("title", "client")
    )


def _latest_versions(tenders: list[dict]) -> list[dict]:
    """Only the newest notice of each tender, e.g. the one with the extended deadline."""
    latest = []
    for t in sorted(tenders, key=lambda t: (t["publication_date"] or "", t["external_id"]), reverse=True):
        if not any(_same_tender(t, other) for other in latest):
            latest.append(t)
    return latest


def _save_tender(client, data: dict) -> str:
    """Stores a tender; a republished notice updates the existing row instead of adding one."""
    def find(column: str, value: str) -> list[dict]:
        return client.table("tenders").select(
            "id, external_id, title, client, publication_date, facts"
        ).eq("platform", data["platform"]).eq(column, value).execute().data

    known = find("external_id", data["external_id"])
    if not known:
        procedure = data["facts"].get("procedure")
        versions = (find("facts->>procedure", procedure) if procedure else []) or [
            r for r in find("title", data["title"]) if _same_tender(r, data)
        ]
        known = sorted(versions, key=lambda r: r["publication_date"] or "")[-1:]
        if known and (data["publication_date"] or "") < (known[0]["publication_date"] or ""):
            return known[0]["id"]

    if known:
        client.table("tenders").update(data).eq("id", known[0]["id"]).execute()
        return known[0]["id"]
    return client.table("tenders").insert(data).execute().data[0]["id"]


def run_all_scrapers(profile_id: str) -> list[str]:
    """
    Searches all platforms with the profile's keywords and saves the results.
    Returns the UUIDs of all tenders found (new and already known).
    """
    client = get_client()
    keywords, buyers = _load_profile_keywords(profile_id)
    if not keywords and not buyers:
        logger.warning("Keine Keywords gefunden — Scraper übersprungen.")
        return []

    ids = []
    for ScraperClass in ALL_SCRAPERS:
        platform = ScraperClass.PLATFORM_NAME
        run_id = client.table("scrape_runs").insert({
            "platform": platform,
            "status": "running",
        }).execute().data[0]["id"]

        try:
            found = ScraperClass(config={"keywords": keywords, "buyers": buyers}).fetch()
            tenders = _latest_versions([_to_row(t) for t in found])
            logger.info(f"{platform}: {len(found)} gefunden, {len(tenders)} ohne ältere Fassungen")
            ids += [_save_tender(client, t) for t in tenders]
            result = {"status": "success", "tenders_found": len(tenders)}
        except Exception as e:
            logger.error(f"{platform} Fehler: {e}")
            result = {"status": "error", "error_message": str(e)[:500]}

        client.table("scrape_runs").update({**result, "finished_at": "now()"}).eq("id", run_id).execute()

    return ids


def _to_row(t: Tender) -> dict:
    return {
        "external_id":      t.id,
        "platform":         t.platform,
        "title":            t.title,
        "client":           t.client or None,
        "deadline":         _safe_date(t.deadline),
        "publication_date": _safe_date(t.publication_date),
        "description":      t.description[:6000],
        "url":              t.detail_url or None,
        "pdf_url":          t.pdf_url or None,
        "facts":            t.facts,
    }


def _safe_date(value) -> str | None:
    """Returns YYYY-MM-DD string or None."""
    if not value:
        return None
    s = str(value).strip()
    if len(s) >= 10 and s[4] == '-':
        return s[:10]
    return None
