"""
TenderWatch – KI-Verarbeitung
Claude bewertet jede Ausschreibung nach festem Raster (Leistung, Sektor, Umfang)
und passt das Ergebnis an das Suchprofil und die Bewertungen des Nutzers an.
"""

import json
import logging
from anthropic import Anthropic

from scraper.base import Tender

logger = logging.getLogger(__name__)

client = Anthropic()

MODEL = "claude-sonnet-4-6"

INSTRUCTIONS = """Du bewertest öffentliche Ausschreibungen für ein Beratungsunternehmen, das Bauüberwachung, Claim-/Vertragsmanagement und Projektmanagement für große Infrastrukturprojekte anbietet (Stromnetze, Autobahnen, Bahn).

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

PASSUNG (-10 bis 10): Wie gut passt die Ausschreibung zum SUCHPROFIL und zu den BEWERTUNGEN des Nutzers, über das Raster hinaus?
10 = genau das, was der Nutzer sucht; 0 = neutral oder keine Aussage möglich; -10 = eindeutig etwas, das er ablehnt.
Minuspunkte gibt es nur, wenn das Suchprofil oder eine Bewertung Vergleichbares ausdrücklich ablehnt. Kommt eine Projektart, ein Sektor oder ein Auftraggeber dort nicht vor, ist das neutral (0): Der Nutzer hat dann nur noch nichts dazu gesagt.
Nutze die ganze Skala mit feinen Abstufungen. Anmerkungen des Nutzers wiegen am schwersten. Berücksichtige die Region nicht, die steuert der Nutzer getrennt.

BEGRÜNDUNG: ein kurzer Satz, warum die Ausschreibung passt oder nicht passt.

PROJEKTDATEN, nur was im Text steht, nichts schätzen:
- projektart: das Bauwerk, um das es hauptsächlich geht
- hauptleistung: die Leistung, die den größten Teil des Auftrags ausmacht
- leistungen: alle ausgeschriebenen Leistungen, einschließlich der Hauptleistung
- ort: "vor_ort", wenn der Text Anwesenheit auf der Baustelle oder beim Auftraggeber ausdrücklich verlangt (Bauüberwachung als Leistung allein genügt nicht); "remote", wenn er Arbeit aus der Ferne ausdrücklich erlaubt; sonst "nicht_genannt"
- personal: geforderter oder beschriebener Personalaufwand, z. B. "17 Personen, davon 2 Bauoberleiter" oder "ca. 0,5 Vollzeitstellen"; sonst leer
- wert: Auftragswert oder Baukosten mit Einheit, z. B. "Baukosten ca. 12 Mio. EUR"; sonst leer
- laufzeit: Zeitraum oder Dauer, z. B. "März 2027 bis Ende 2029"; sonst leer

ZUSAMMENFASSUNG: zwei nüchterne deutsche Sätze, zusammen höchstens 55 Wörter. Der erste sagt, welche Leistungen der Bieter für welches Bauwerk erbringen soll. Der zweite nennt konkrete Einzelheiten der Leistung, z. B. Leistungsphasen, Teilaufgaben, Lose oder Optionen. Beginne direkt mit der Leistung, z. B. "Örtliche Bauüberwachung und Bauoberleitung für den Ersatzneubau ...", nicht mit "Der Bieter soll". Ohne Wertung und ohne Aussage zur Passung. Gibt der Text keine Einzelheiten her, schreibe nur den ersten Satz und erwähne nicht, dass etwas fehlt.

SUCHPROFIL:
{search_profile}

BEWERTUNGEN:
{examples}"""

TENDER = """TITEL: {title}
AUFTRAGGEBER: {client}
BESCHREIBUNG: {description}"""

PROJECT_TYPES = [
    "strasse", "bruecke", "bahn", "tunnel", "strom", "gas_waerme",
    "wasser", "flughafen", "hochbau", "umwelt", "sonstiges",
]
SCOPES = [
    "nachtrag", "bauueberwachung", "projektsteuerung", "planung",
    "fachueberwachung", "bau_lieferung", "betrieb_it", "sonstiges",
]

PROPERTIES = {
    "leistung": {"type": "integer", "enum": [0, 1, 2, 4, 5, 6]},
    "sektor": {"type": "integer", "enum": [0, 1, 2, 3]},
    "umfang": {"type": "integer", "enum": [0, 1]},
    "passung": {"type": "integer", "enum": list(range(-10, 11))},
    "begruendung": {"type": "string"},
    "projektart": {"type": "string", "enum": PROJECT_TYPES},
    "hauptleistung": {"type": "string", "enum": SCOPES},
    "leistungen": {"type": "array", "items": {"type": "string", "enum": SCOPES}},
    "ort": {"type": "string", "enum": ["vor_ort", "remote", "nicht_genannt"]},
    "personal": {"type": "string"},
    "wert": {"type": "string"},
    "laufzeit": {"type": "string"},
    "summary": {"type": "string"},
}
SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": list(PROPERTIES),
    "properties": PROPERTIES,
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


def total_rank(leistung: int, sektor: int, umfang: int, passung: int) -> int:
    """0-100. The fixed grid gives the base, what the user is looking for moves it by up to 30."""
    base = leistung + sektor + umfang
    if not leistung:
        base = min(base, 2)
    return max(0, min(100, base * 10 + passung * 3))


def ai_process_tender(tender: Tender, search_profile: str = "", examples: str = "") -> dict | None:
    """Scores and analyses one tender; None if Claude could not do it."""
    try:
        message = client.messages.create(
            model=MODEL,
            max_tokens=2000,
            output_config={"format": {"type": "json_schema", "schema": SCHEMA}},
            # Identical for every tender of a scan, so all but the first read it from the cache
            system=[{
                "type": "text",
                "text": INSTRUCTIONS.format(
                    search_profile=search_profile or "Noch keines",
                    examples=examples or "Noch keine",
                ),
                "cache_control": {"type": "ephemeral"},
            }],
            messages=[{"role": "user", "content": TENDER.format(
                title=tender.title,
                client=tender.client,
                description=tender.description or "Nicht verfügbar",
            )}],
        )
        r = json.loads(next(b.text for b in message.content if b.type == "text"))
        rank = total_rank(r["leistung"], r["sektor"], r["umfang"], r["passung"])
        return {
            "rank": rank,
            "score": (rank + 5) // 10,
            "reason": r["begruendung"],
            "summary": r["summary"],
            "analysis": {
                "project_type": r["projektart"],
                "scopes": list(dict.fromkeys([r["hauptleistung"], *r["leistungen"]])),
                "main_scope": r["hauptleistung"],
                "presence": r["ort"],
                "effort": r["personal"],
                "value": r["wert"],
                "duration": r["laufzeit"],
            },
        }
    except Exception as e:
        logger.error(f"[AI] Fehler für '{tender.title}': {e}")
        return None
