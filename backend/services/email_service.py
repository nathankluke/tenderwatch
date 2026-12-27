"""
Daily email digest per profile.
Adapted from TenderWatch v2 mailer to work with Supabase data.
"""

import html
import os
import smtplib
import logging
from datetime import datetime, timedelta, timezone
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

from db.supabase_client import get_client
from services.regions import department_fit, in_focus, sort_value

logger = logging.getLogger(__name__)

MAX_DAYS = 7
MAX_ROWS = 60

PHASES = {
    "angebot": "Angebotsphase",
    "teilnahme": "Präqualifikation (Teilnahmeantrag)",
    "interesse": "Interessensabfrage",
    "vorinformation": "Vorinformation",
}


def send_digests():
    """
    Find all profiles with daily_email_enabled=true,
    get the user's email, build and send the digest.
    """
    client = get_client()

    # Get all profiles with email enabled + user email
    profiles_result = client.table("profiles").select(
        "id, name, user_id, region_priority, show_change_orders, departments, digest_sent_at"
    ).eq("daily_email_enabled", True).execute()

    for profile in profiles_result.data:
        try:
            # Get user email via auth admin API
            user = client.auth.admin.get_user_by_id(profile["user_id"])
            email = user.user.email if user and user.user else None
            if not email:
                continue

            now = datetime.now(timezone.utc)
            tenders = _get_new_tenders(profile, now)
            if not tenders:
                logger.info(f"Keine Ausschreibungen für {profile['name']} – kein E-Mail")
                continue

            # Build recipient list: user + distribution list
            recipients = [email]
            try:
                dist_result = client.table("email_recipients").select("email").eq(
                    "profile_id", profile["id"]
                ).execute()
                recipients += [r["email"] for r in dist_result.data if r["email"] != email]
            except Exception as e:
                logger.warning(f"Konnte E-Mail-Verteiler nicht laden: {e}")

            body = _build_html(tenders, profile["name"])
            _send_smtp(recipients, f"TenderWatch – {profile['name']} – {datetime.now().strftime('%d.%m.%Y')}", body)
            client.table("profiles").update({"digest_sent_at": now.isoformat()}).eq(
                "id", profile["id"]
            ).execute()
            logger.info(f"Digest versendet an {', '.join(recipients)} für Profil '{profile['name']}'")

        except Exception as e:
            logger.error(f"Digest Fehler für Profil {profile['id']}: {e}")


def _get_new_tenders(profile: dict, now: datetime, min_score: int = 5) -> list:
    """Open tenders in the profile's focus that no digest has shown yet, best first."""
    client = get_client()
    # Counting from the last digest that was really sent, so a failed one is made up for
    since = now - timedelta(days=1)
    if profile.get("digest_sent_at"):
        since = max(datetime.fromisoformat(profile["digest_sent_at"]), now - timedelta(days=MAX_DAYS))

    scores = client.table("tender_scores").select(
        "score, rank, matched_keywords, tenders(*)"
    ).eq("profile_id", profile["id"]).gte("score", min_score).gte(
        "scored_at", since.isoformat()
    ).execute().data
    ratings = {r["tender_id"]: r["rating"] for r in client.table("tender_ratings").select(
        "tender_id, rating"
    ).eq("profile_id", profile["id"]).execute().data}

    rows = [
        {
            **s["tenders"],
            "score": s["score"],
            "rank": s["rank"],
            "matched_keywords": s["matched_keywords"] or [],
            "rating": ratings.get(s["tenders"]["id"]),
        }
        for s in scores
    ]
    today = str(now.date())
    rows = [r for r in rows if in_focus(r, profile) and (r.get("deadline") or today) >= today]
    for r in rows:
        r["departments"] = [d["name"] for d in profile["departments"] if department_fit(r, d)]
    return sorted(rows, key=lambda r: sort_value(r, profile), reverse=True)


def _score_color(score: int) -> str:
    if score >= 8: return "#16a34a"
    if score >= 5: return "#d97706"
    if score >= 3: return "#6b7280"
    return "#9ca3af"


def _build_html(tenders: list, profile_name: str) -> str:
    datum = datetime.now().strftime("%d.%m.%Y")
    rows = ""
    def text(value) -> str:
        return html.escape(str(value or ""))

    for t in tenders[:MAX_ROWS]:
        score = t.get("score", 0)
        farbe = _score_color(score)
        kws = text(", ".join(t.get("matched_keywords") or []))
        departments = text(", ".join(t["departments"]))
        phase = PHASES.get((t.get("facts") or {}).get("phase"), "Phase nicht angegeben")
        links = ""
        if t.get("url"):
            links += f'<a href="{text(t["url"])}" style="color:#2563eb">Details</a>'
        if t.get("pdf_url"):
            links += f' · <a href="{text(t["pdf_url"])}" style="color:#2563eb">PDF</a>'

        rows += f"""
        <tr style="border-bottom:1px solid #e5e7eb">
          <td style="padding:10px;text-align:center">
            <span style="background:{farbe};color:white;border-radius:12px;
              padding:3px 10px;font-weight:bold">{score}/10</span>
          </td>
          <td style="padding:10px">
            <div style="font-weight:600">{text(t.get('title'))}</div>
            <div style="color:#6b7280;font-size:12px">{text(t.get('client'))} · {text(t.get('platform'))}</div>
            {"<div style='color:#374151;font-size:12px;margin-top:4px'>" + text(t.get('summary')) + "</div>" if t.get('summary') else ""}
            {"<div style='font-size:12px;color:#374151;margin-top:4px'>Abteilung: " + departments + "</div>" if departments else ""}
            {"<div style='font-size:11px;color:#6b7280;margin-top:4px'>Keywords: " + kws + "</div>" if kws else ""}
            {"<div style='margin-top:6px;font-size:12px'>" + links + "</div>" if links else ""}
          </td>
          <td style="padding:10px;color:#6b7280;font-size:12px">
            {phase}<br>{t.get('deadline','') or '–'}
          </td>
        </tr>"""

    web_url = os.getenv("FRONTEND_URL", "http://localhost:3000")
    more = len(tenders) - MAX_ROWS
    more_note = f'<p style="color:#374151">{more} weitere stehen in TenderWatch.</p>' if more > 0 else ""
    return f"""<!DOCTYPE html>
<html lang="de"><head><meta charset="UTF-8"></head>
<body style="font-family:Arial,sans-serif;background:#f9fafb;margin:0;padding:0">
  <table width="100%" cellspacing="0" cellpadding="0">
    <tr><td style="background:#1e3a5f;padding:24px 32px">
      <h1 style="color:white;margin:0;font-size:22px">TenderWatch</h1>
      <p style="color:#93c5fd;margin:4px 0 0">{text(profile_name)} · {datum}</p>
    </td></tr>
    <tr><td style="padding:24px 32px">
      <table width="100%" cellspacing="0">
        <thead><tr style="background:#f3f4f6">
          <th style="padding:8px;width:80px">Score</th>
          <th style="padding:8px;text-align:left">Ausschreibung</th>
          <th style="padding:8px;width:90px">Frist</th>
        </tr></thead>
        <tbody>{rows}</tbody>
      </table>
      {more_note}
    </td></tr>
    <tr><td style="background:#1e3a5f;padding:16px 32px;text-align:center">
      <a href="{web_url}" style="color:#93c5fd;font-size:13px">TenderWatch öffnen</a>
    </td></tr>
  </table>
</body></html>"""


def send_test(email: str):
    _send_smtp([email], "TenderWatch – Test", "<p>Der E-Mail-Versand von TenderWatch funktioniert.</p>")


def _send_smtp(recipients: list, subject: str, body: str):
    host = os.getenv("SMTP_HOST", "smtp.gmail.com")
    port = int(os.getenv("SMTP_PORT", "587"))
    user = os.getenv("SMTP_USER", "")
    password = os.getenv("SMTP_PASS", "")

    if not user or not password:
        raise RuntimeError("SMTP nicht konfiguriert")

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = user
    msg["To"] = ", ".join(recipients)
    msg.attach(MIMEText("TenderWatch – Bitte HTML-Ansicht verwenden.", "plain", "utf-8"))
    msg.attach(MIMEText(body, "html", "utf-8"))

    with smtplib.SMTP(host, port, timeout=30) as server:
        server.starttls()
        server.login(user, password)
        server.sendmail(user, recipients, msg.as_string())
