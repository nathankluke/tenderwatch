"""
TenderWatch – KI-Verarbeitung
Claude bewertet jede Ausschreibung einzeln nach Leistung, Sektor und Umfang
und fasst sie zusammen. Die Summe der drei Werte ist der Score (0-10).
"""

import json
import logging
from anthropic import Anthropic

from scraper.base import Tender

logger = logging.getLogger(__name__)

client = Anthropic()

MODEL = "claude-sonnet-4-6"

PROMPT = """Du bewertest öffentliche Ausschreibungen für ein Beratungsunternehmen, das Bauüberwachung, Claim-/Vertragsmanagement und Projektmanagement für große Infrastrukturprojekte anbietet (Stromnetze, Autobahnen, Bahn).

Entscheidend ist, welche Leistung der Bieter erbringen soll, nicht welche Begriffe im Text vorkommen.

LEISTUNG (0-6), die höchste zutreffende Stufe:
6 = Claim-, Vertrags- oder Nachtragsmanagement bzw. Nachtragsprüfung ist ausdrücklich Teil der Leistung
5 = Bauoberleitung, örtliche Bauüberwachung/Bauaufsicht, Construction Management oder Owner's Engineer ist die Hauptleistung
4 = Projektsteuerung, Projektmanagement, PMO, Termin- oder Kostencontrolling ist die Hauptleistung
2 = Überwiegend Planung, aber Bauoberleitung/Bauüberwachung oder Projektmanagement ist ausdrücklich enthalten
1 = Nur Fachüberwachung oder Begleitung (Umwelt, Vermessung, Schweißtechnik, SiGeKo, Prüfstatik)
0 = Alles andere: reine Planung, Bauleistung, Lieferung, Wartung, Betrieb, IT, Gutachten, allgemeine Beratung
Ist Planung die Hauptleistung (Objekt-, Fach- oder Generalplanung, HOAI-Leistungsphasen vor LPH 8), gilt höchstens Stufe 2, auch wenn Bauüberwachung, Nachtrags- oder Kostenmanagement als Teil davon genannt sind. LPH 8 für sich allein ist Bauoberleitung/Bauüberwachung (Stufe 5).

SEKTOR (0-3), maßgeblich ist das konkrete Bauwerk, nicht die Branche des Auftraggebers (ein Betriebs- oder Sozialgebäude eines Netz- oder Bahnbetreibers ist Hochbau, ein Bahnhof gehört zur Bahn):
3 = Strom- und Energienetze: Übertragungsnetz, Umspannwerke, Kabel- und Freileitungen, Offshore-Anbindung, Gasfernleitung
2 = Autobahn, Bundes-/Schnellstraße, Bahn, Tunnel, große Brücken, Flughafen, Wasserstraße
1 = Kommunale Straßen und Brücken, Nahverkehr, Wasser, Abwasser, Hochwasserschutz, Fernwärme
0 = Gebäude (Hochbau), Freianlagen, Radwege, sonstiges

UMFANG (0-1):
1 = Großprojekt, Programm, Rahmenvertrag oder mehrere der oben genannten Leistungen kombiniert
0 = Einzelmaßnahme oder unklar

ZUSAMMENFASSUNG: höchstens 20 deutsche Wörter; nenne Leistung und Projekt.

TITEL: {title}
AUFTRAGGEBER: {client}
BESCHREIBUNG: {description}"""

SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["summary", "leistung", "sektor", "umfang"],
    "properties": {
        "summary": {"type": "string"},
        "leistung": {"type": "integer", "enum": [0, 1, 2, 4, 5, 6]},
        "sektor": {"type": "integer", "enum": [0, 1, 2, 3]},
        "umfang": {"type": "integer", "enum": [0, 1]},
    },
}


def keyword_score(tender: Tender, keywords: dict, priority_clients: list) -> tuple[int, list]:
    """
    Schnelles Keyword-Matching OHNE API-Call.
    Gibt (score, matched_keywords) zurück.
    """
    text = f"{tender.title} {tender.description} {tender.services}".lower()
    matched = []
    score = 0

    for kw in keywords.get("primary", []):
        if kw.lower() in text:
            score += 3
            matched.append(kw)

    for kw in keywords.get("secondary", []):
        if kw.lower() in text:
            score += 1
            matched.append(kw)

    # Priority Client Bonus
    client_text = tender.client.lower()
    for pc in priority_clients:
        if pc.lower() in client_text:
            score += 2
            break

    return min(score, 10), matched


def total_score(leistung: int, sektor: int, umfang: int) -> int:
    """Without a matching service, even a grid operator's tender stays at the bottom."""
    score = leistung + sektor + umfang
    return score if leistung else min(score, 2)


def ai_process_tender(tender: Tender) -> dict:
    """Returns {summary, score}; an empty summary means the scoring failed."""
    try:
        message = client.messages.create(
            model=MODEL,
            max_tokens=2000,
            output_config={"format": {"type": "json_schema", "schema": SCHEMA}},
            messages=[{"role": "user", "content": PROMPT.format(
                title=tender.title,
                client=tender.client,
                description=tender.description[:3000] or "Nicht verfügbar",
            )}],
        )
        result = json.loads(next(b.text for b in message.content if b.type == "text"))
        return {
            "summary": result["summary"],
            "score": total_score(result["leistung"], result["sektor"], result["umfang"]),
        }
    except Exception as e:
        logger.error(f"[AI] Fehler für '{tender.title}': {e}")
        return {"summary": "", "score": 0}
