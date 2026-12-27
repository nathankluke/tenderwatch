"""
TenderWatch SaaS – FastAPI Backend
Runs on Hetzner VPS, consumed by the Next.js frontend on Vercel.
"""

import logging
import os
from fastapi import FastAPI
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv
from postgrest.exceptions import APIError

from routers import profiles, keywords, tenders, dashboard, uploads, internal, email_recipients, members, projects

load_dotenv()
logging.basicConfig(level=logging.INFO)
logging.getLogger("httpx").setLevel(logging.WARNING)

app = FastAPI(title="TenderWatch API", version="1.0.0")

# CORS – allow only Vercel frontend + local dev
ALLOWED_ORIGINS = [
    os.getenv("FRONTEND_URL", "http://localhost:3000"),
    "https://tenderw.com",
    "https://www.tenderw.com",
    "https://tenderwatch.vercel.app",
    "https://tenderwatch-iota.vercel.app",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(APIError)
def database_error(_, error: APIError):
    # No such row, or an id that is not even a valid one
    if error.code in ("PGRST116", "22P02"):
        return JSONResponse({"detail": "Nicht gefunden"}, 404)
    logging.error(f"Datenbank: {error}")
    return JSONResponse({"detail": "Datenbankfehler"}, 500)


app.include_router(profiles.router, prefix="/profiles", tags=["profiles"])
app.include_router(keywords.router, prefix="/profiles", tags=["keywords"])
app.include_router(tenders.router, prefix="/tenders", tags=["tenders"])
app.include_router(dashboard.router, prefix="/dashboard", tags=["dashboard"])
app.include_router(uploads.router, prefix="/profiles", tags=["uploads"])
app.include_router(internal.router, prefix="/internal", tags=["internal"])
app.include_router(email_recipients.router, prefix="/profiles", tags=["email_recipients"])
app.include_router(members.router, prefix="/profiles", tags=["members"])
app.include_router(members.invites_router, prefix="/invites", tags=["members"])
app.include_router(projects.router, prefix="/projects", tags=["projects"])


@app.get("/health")
def health():
    from db.supabase_client import get_client
    try:
        client = get_client()
        result = client.table("scrape_runs").select("started_at").order(
            "started_at", desc=True
        ).limit(1).execute()
        last = result.data[0]["started_at"] if result.data else None
    except Exception:
        last = None
    return {"status": "ok", "last_scrape": last}
