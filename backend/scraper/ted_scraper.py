"""
TenderWatch – TED Europa Scraper
Offizielle REST API v3: https://api.ted.europa.eu/v3
Docs: https://docs.ted.europa.eu/api/latest/search.html
No API key required for search.
"""

import logging
from datetime import date

from services.regions import to_region
from .base import BaseScraper, Tender

logger = logging.getLogger(__name__)

# CPV codes focused on construction management / supervision / project controls
PRIMARY_CPV = [
    "71540000",  # Construction management services
    "71521000",  # Construction supervision services
    "71541000",  # Bauverwaltungsdienstleistungen
    "71520000",  # Bauaufsicht
]

MAX_KEYWORDS = 40

# Calls for tenders, calls for expressions of interest and prior information
NOTICE_TYPES = "cn-standard, pin-cfc-standard, pin-only"
# Procedures in which a tender deadline is really the next step
ONE_STAGE = ("open", "neg-wo-call", "oth-single")


class TEDScraper(BaseScraper):
    PLATFORM_NAME = "TED Europa"
    SEARCH_URL = "https://api.ted.europa.eu/v3/notices/search"

    RESULT_FIELDS = [
        "publication-number",
        "notice-title",
        "buyer-name",
        "buyer-country",
        "publication-date",
        "classification-cpv",
        "deadline-receipt-tender-date-lot",
        "deadline-receipt-request-date-lot",
        "deadline-receipt-expressions-date-lot",
        "notice-type",
        "procedure-type",
        "description-lot",
        "description-proc",
        "title-lot",
        "estimated-value-lot",
        "estimated-value-proc",
        "framework-maximum-value-lot",
        "contract-duration-period-lot",
        "contract-duration-start-date-lot",
        "contract-duration-end-date-lot",
        "place-of-performance-subdiv-lot",
        "place-of-performance-country-lot",
        "place-of-performance-city-lot",
    ]

    def __init__(self, config: dict | None = None):
        super().__init__(config)

    def fetch(self, keywords: list[str] | None = None) -> list[Tender]:
        """
        Zweistufige Suche:
        1. Nach spezifischen Auftraggebern (TSOs etc.) — breit
        2. Nach Keywords + CPV-Codes — gezielt
        """
        if not keywords:
            keywords = self.config.get("keywords", [])

        days_back = self.config.get("days_back", 30)
        buyers = self.config.get("buyers", [])

        all_tenders = []

        # Strategie 1: Suche nach Auftraggebern (z.B. TenneT, Amprion)
        if buyers:
            results = self._search_by_buyers(buyers, days_back)
            all_tenders.extend(results)
            logger.info(f"[TED] Auftraggeber-Suche: {len(results)} Ergebnisse")

        # Strategie 2: Suche nach Keywords in Titel/Beschreibung
        if keywords:
            for kw in keywords[:MAX_KEYWORDS]:
                results = self._search_keyword(kw, days_back)
                all_tenders.extend(results)

        # Strategie 3: Suche nach primären CPV-Codes
        cpv_results = self._search_by_cpv(PRIMARY_CPV, days_back)
        all_tenders.extend(cpv_results)
        logger.info(f"[TED] CPV-Suche: {len(cpv_results)} Ergebnisse")

        # Deduplizieren
        seen = set()
        unique = []
        for t in all_tenders:
            if t.id not in seen:
                seen.add(t.id)
                unique.append(t)

        logger.info(f"[TED] Gesamt: {len(unique)} eindeutige Ausschreibungen")
        return unique

    def _search_by_buyers(self, buyers: list[str], days_back: int) -> list[Tender]:
        """Suche nach bestimmten Auftraggebern."""
        buyer_clauses = " OR ".join(f'buyer-name ~ "{b}"' for b in buyers)
        query = (
            f'notice-type IN ({NOTICE_TYPES}) '
            f'AND publication-date >= today(-{days_back}) '
            f'AND ({buyer_clauses})'
        )
        return self._execute_search(query, f"Auftraggeber: {', '.join(buyers[:3])}")

    def _search_keyword(self, keyword: str, days_back: int) -> list[Tender]:
        """Suche nach einem Keyword in DE/AT Ausschreibungen."""
        query = (
            f'notice-type IN ({NOTICE_TYPES}) '
            f'AND organisation-country-buyer IN (DEU, AUT) '
            f'AND publication-date >= today(-{days_back}) '
            f'AND (notice-title ~ "{keyword}" OR description-lot ~ "{keyword}")'
        )
        return self._execute_search(query, f"Keyword: {keyword}")

    def _search_by_cpv(self, cpv_codes: list[str], days_back: int) -> list[Tender]:
        """Suche nach CPV-Codes in DE/AT."""
        cpv_str = ", ".join(cpv_codes)
        query = (
            f'notice-type IN ({NOTICE_TYPES}) '
            f'AND organisation-country-buyer IN (DEU, AUT) '
            f'AND publication-date >= today(-{days_back}) '
            f'AND classification-cpv IN ({cpv_str})'
        )
        return self._execute_search(query, f"CPV: {cpv_str[:40]}")

    def _execute_search(self, query: str, label: str) -> list[Tender]:
        """Führt eine TED-Suche aus und gibt Tender-Objekte zurück."""
        payload = {
            # TED returns oldest first by default, which would cut off new notices
            "query": f"{query} SORT BY publication-date DESC",
            "fields": self.RESULT_FIELDS,
            "limit": 100,
            "page": 1,
        }

        logger.info(f"[TED] {label}")
        resp = self.post(self.SEARCH_URL, json=payload)
        if not resp:
            return []

        try:
            data = resp.json()
        except Exception as e:
            logger.error(f"[TED] JSON-Parse-Fehler: {e}")
            return []

        notices = data.get("notices", [])
        total = data.get("totalNoticeCount", 0)
        logger.info(f"[TED] {label}: {len(notices)} von {total} Ergebnissen")

        tenders = []
        for notice in notices:
            try:
                t = self._parse_notice(notice)
                if t:
                    tenders.append(t)
            except Exception as e:
                logger.warning(f"[TED] Fehler beim Parsen: {e}")

        return tenders

    def _parse_notice(self, notice: dict) -> Tender | None:
        pub_number = notice.get("publication-number", "")
        if not pub_number:
            return None

        title = self._get_text(notice.get("notice-title", {}))
        if not title:
            return None

        client = self._get_text(notice.get("buyer-name", {}))
        description = " | ".join(dict.fromkeys(
            self._get_texts(notice.get("description-proc"))
            + self._get_texts(notice.get("description-lot"))
        ))

        cpv_list = notice.get("classification-cpv", [])
        if isinstance(cpv_list, str):
            cpv_list = [cpv_list]

        pub_date = self.parse_date(notice.get("publication-date", ""))

        deadline, phase = self._parse_deadline(notice)

        # Links
        detail_url = f"https://ted.europa.eu/de/notice/-/detail/{pub_number}"
        pdf_url = ""

        links = notice.get("links", {})
        if links:
            html_links = links.get("html", {})
            pdf_links = links.get("pdf", {})
            if html_links:
                detail_url = (
                    html_links.get("DEU")
                    or html_links.get("ENG")
                    or next(iter(html_links.values()), detail_url)
                )
            if pdf_links:
                pdf_url = (
                    pdf_links.get("DEU")
                    or pdf_links.get("ENG")
                    or next(iter(pdf_links.values()), "")
                )

        return Tender(
            id=f"TED_{pub_number}",
            platform=self.PLATFORM_NAME,
            title=self.clean_text(title),
            client=self.clean_text(client),
            description=self.clean_text(description)[:6000],
            publication_date=pub_date,
            deadline=deadline,
            detail_url=detail_url,
            pdf_url=pdf_url,
            country="DE",
            cpv_codes=cpv_list,
            facts={**self._parse_facts(notice), **({"phase": phase} if phase else {})},
        )

    @classmethod
    def _parse_deadline(cls, notice: dict) -> tuple[str, str]:
        """Next deadline and the phase it belongs to; no phase if TED does not make it clear."""
        def earliest(kind: str) -> str:
            dates = notice.get(f"deadline-receipt-{kind}-date-lot") or []
            dates = dates if isinstance(dates, list) else [dates]
            return min((cls.parse_date(d) for d in dates if d and d != "-"), default="")

        if notice.get("notice-type") == "pin-only":
            return "", "vorinformation"
        if expressions := earliest("expressions"):
            return expressions, "interesse"
        if request := earliest("request"):
            return request, "teilnahme"
        tender = earliest("tender")
        return tender, "angebot" if tender and notice.get("procedure-type") in ONE_STAGE else ""

    @classmethod
    def _parse_facts(cls, notice: dict) -> dict:
        """Location, duration and value as TED states them; keys without data are left out."""
        def values(field: str) -> list:
            v = notice.get(field) or []
            return v if isinstance(v, list) else [v]

        codes = (
            values("place-of-performance-subdiv-lot")
            or values("place-of-performance-country-lot")
            or values("buyer-country")
        )
        starts = sorted(d[:10] for d in values("contract-duration-start-date-lot"))
        ends = sorted(d[:10] for d in values("contract-duration-end-date-lot"))

        per_month = {"DAY": 1 / 30, "WEEK": 7 / 30, "MONTH": 1, "YEAR": 12}
        periods = [
            float(p["value"]) * per_month[p["unit"]]
            for p in values("contract-duration-period-lot")
            if p.get("unit") in per_month
        ]
        months = max(periods, default=0)
        if not months and starts and ends:
            months = (date.fromisoformat(ends[-1]) - date.fromisoformat(starts[0])).days / 30.4

        # Buyers who don't want to name a value enter a symbolic one such as 1 EUR
        value = 0
        for field in ("estimated-value-proc", "estimated-value-lot", "framework-maximum-value-lot"):
            total = sum(float(v) for v in values(field))
            if total >= 1000:
                value = total
                break

        facts = {
            "regions": list(dict.fromkeys(to_region(c) for c in codes)),
            "city": next(iter(cls._get_texts(notice.get("place-of-performance-city-lot"))), ""),
            "start": starts[0] if starts else "",
            "months": round(months),
            "value": round(value),
            "lots": len(cls._get_texts(notice.get("title-lot"), unique=False)),
        }
        return {k: v for k, v in facts.items() if v}

    @staticmethod
    def _get_texts(obj, unique: bool = True) -> list[str]:
        """All texts of a multilingual field in one language, German first."""
        if isinstance(obj, dict):
            obj = obj.get("deu") or obj.get("eng") or next(iter(obj.values()), [])
        texts = [obj] if isinstance(obj, str) else list(obj or [])
        return list(dict.fromkeys(texts)) if unique else texts

    @staticmethod
    def _get_text(obj) -> str:
        """Extrahiert Text, bevorzugt Deutsch."""
        if not obj:
            return ""
        if isinstance(obj, str):
            return obj
        if isinstance(obj, dict):
            for key in ["deu", "DEU", "ger", "GER"]:
                val = obj.get(key)
                if val:
                    return val[0] if isinstance(val, list) and val else str(val)
            for key in ["eng", "ENG"]:
                val = obj.get(key)
                if val:
                    return val[0] if isinstance(val, list) and val else str(val)
            for val in obj.values():
                if isinstance(val, list) and val:
                    return val[0]
                if isinstance(val, str) and val:
                    return val
        if isinstance(obj, list):
            return obj[0] if obj else ""
        return str(obj)
