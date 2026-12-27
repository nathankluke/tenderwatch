"""
Supabase client singleton for the FastAPI backend.
Uses the SERVICE ROLE KEY (bypasses RLS) – never expose this to the browser.
"""

import os
import threading
from supabase import create_client, Client

# Requests and scans run in parallel threads, which must not share one connection
_local = threading.local()


def get_client() -> Client:
    if not hasattr(_local, "client"):
        url = os.getenv("SUPABASE_URL", "")
        key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
        if not url or not key:
            raise RuntimeError(
                "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set"
            )
        _local.client = create_client(url, key)
    return _local.client
