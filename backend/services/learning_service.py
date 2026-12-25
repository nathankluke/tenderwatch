"""Turns a user's ratings into a readable search profile that steers the scoring."""

from db.supabase_client import get_client

MAX_EXAMPLES = 40

PROMPT = """Du hilfst einem Beratungsunternehmen, sein Suchprofil für öffentliche Ausschreibungen zu schreiben. Eine KI bewertet damit neue Ausschreibungen.

Leite aus den Bewertungen ab, was zum Unternehmen passt und was nicht. Achte besonders auf Projektart, Auftraggeber, Leistungsumfang, Laufzeit, Auftragswert und Personalaufwand. Anmerkungen des Nutzers wiegen am schwersten.

Regeln:
- Übernimm alles aus dem bisherigen Suchprofil, dem die Bewertungen nicht widersprechen. Der Nutzer hat es womöglich selbst bearbeitet.
- Behaupte nur, was mindestens zwei Bewertungen, eine Anmerkung oder das bisherige Profil stützen.
- Unter "Passt nicht:" steht nur, was abgelehnt wurde. Was noch nicht bewertet wurde, ist offen und nicht ausgeschlossen.
- Schreibe nichts über Regionen, die steuert der Nutzer getrennt.
- Höchstens 200 Wörter, einfache Sätze, genau diese Überschriften: "Passt gut:", "Passt nicht:", "Ausnahmen:". Schreibe unter eine Überschrift "Noch offen", wenn nichts belegt ist.
- Gib nur das Suchprofil aus.

BISHERIGES SUCHPROFIL:
{search_profile}

BEWERTUNGEN:
{examples}"""


def load_examples(profile_id: str) -> list[dict]:
    """Newest ratings that say something about fit; 'spaeter' is about timing only."""
    return get_client().table("tender_ratings").select(
        "tender_id, rating, note, tenders(title, client, summary, facts, analysis)"
    ).eq("profile_id", profile_id).in_("rating", ["passt", "passt_nicht"]).order(
        "rated_at", desc=True
    ).limit(MAX_EXAMPLES).execute().data


def format_examples(examples: list[dict], skip_tender_id: str | None = None) -> str:
    lines = []
    for e in examples:
        if e["tender_id"] == skip_tender_id:
            continue
        t = e["tenders"]
        facts, analysis = t.get("facts") or {}, t.get("analysis") or {}
        details = [
            t["title"],
            t.get("client"),
            t.get("summary"),
            f"Projektart: {analysis['project_type']}" if analysis.get("project_type") else None,
            f"Laufzeit: {facts['months']} Monate" if facts.get("months") else None,
            f"Wert: {facts['value']} EUR" if facts.get("value") else None,
            f"Personal: {analysis['effort']}" if analysis.get("effort") else None,
            f"ANMERKUNG: {e['note']}" if e.get("note") else None,
        ]
        label = "PASST" if e["rating"] == "passt" else "PASST NICHT"
        lines.append(f"- {label}: " + " | ".join(d for d in details if d))
    return "\n".join(lines) or "Noch keine"


def propose_search_profile(profile: dict) -> str:
    from processor.ai_processor import MODEL, client
    message = client.messages.create(
        model=MODEL,
        max_tokens=2000,
        messages=[{"role": "user", "content": PROMPT.format(
            search_profile=profile["search_profile"] or "Noch keines",
            examples=format_examples(load_examples(profile["id"])),
        )}],
    )
    return next(b.text for b in message.content if b.type == "text").strip()
