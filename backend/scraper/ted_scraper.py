"""
TenderWatch – TED Europa Scraper
Offizielle REST API v3: https://api.ted.europa.eu/v3
Docs: https://docs.ted.europa.eu/api/latest/search.html
No API key required for search.
"""

import logging
import re
from datetime import date

from services.regions import to_region
from .base import BaseScraper, Tender

logger = logging.getLogger(__name__)

# CPV codes for supervising, managing and controlling construction work
PRIMARY_CPV = [
    "71540000",  # Construction management
    "71521000",  # Construction supervision
    "71541000",  # Construction project management
    "71520000",  # Construction supervision (group)
    "71247000",  # Supervision of building work
    "71248000",  # Supervision of project and documentation
    "71244000",  # Calculation and monitoring of costs
]

KEYWORDS_PER_QUERY = 60
PAGE_SIZE = 250  # maximum of the API
MAX_PAGES = 20

# Calls for tenders, calls for expressions of interest and prior information
NOTICE_TYPES = "cn-standard, pin-cfc-standard, pin-only"
# Titles alone are often as vague as "Los 2"
SEARCHED_FIELDS = ("notice-title", "description-lot", "description-proc")
# Procedures in which a tender deadline is really the next step
ONE_STAGE = ("open", "neg-wo-call", "oth-single")


class TEDScraper(BaseScraper):
    PLATFORM_NAME = "TED Europa"
    SEARCH_URL = "https://api.ted.europa.eu/v3/notices/search"

    RESULT_FIELDS = [
        "publication-number",
        "procedure-identifier",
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

    def fetch(self, keywords: list[str] | None = None) -> list[Tender]:
        """Everything of the last days from one of the buyers, or in DE/AT with a keyword or CPV code."""
        keywords = keywords or self.config.get("keywords", [])
        tenders = {}
        for i in range(0, max(len(keywords), 1), KEYWORDS_PER_QUERY):
            query = self.build_query(
                keywords[i:i + KEYWORDS_PER_QUERY],
                self.config.get("buyers", []) if i == 0 else [],
                self.config.get("days_back", 30),
            )
            tenders.update((t.id, t) for t in self.search(query))
        logger.info(f"[TED] Gesamt: {len(tenders)} eindeutige Ausschreibungen")
        return list(tenders.values())

    @staticmethod
    def build_query(keywords: list[str], buyers: list[str], days_back: int) -> str:
        """One query for everything, so a busy API cannot silently drop single terms."""
        def term(text: str) -> str:
            return '"' + " ".join(re.sub(r'["\\\\*?]', " ", text).split()) + '"'

        keywords = [k for k in keywords if re.search(r"\w", k)]
        matches = [f"classification-cpv IN ({', '.join(PRIMARY_CPV)})"] + [
            f"{field} ~ {term(k)}" for k in keywords for field in SEARCHED_FIELDS
        ]
        found = f"(organisation-country-buyer IN (DEU, AUT) AND ({' OR '.join(matches)}))"
        if buyers:
            found = " OR ".join([found, *(f"buyer-name ~ {term(b)}" for b in buyers)])
        return (
            f"notice-type IN ({NOTICE_TYPES}) "
            f"AND publication-date >= today(-{days_back}) AND ({found})"
        )

    def search(self, query: str) -> list[Tender]:
        """All notices for a query, newest first. Raises if TED does not answer."""
        tenders = []
        for page in range(1, MAX_PAGES + 1):
            resp = self.session.post(self.SEARCH_URL, timeout=self.REQUEST_TIMEOUT, json={
                "query": f"{query} SORT BY publication-date DESC",
                "fields": self.RESULT_FIELDS,
                "limit": PAGE_SIZE,
                "page": page,
            })
            if not resp.ok:
                raise RuntimeError(f"TED antwortet mit {resp.status_code}: {resp.text[:300]}")
            data = resp.json()
            notices = data.get("notices", [])
            for notice in notices:
                try:
                    if t := self._parse_notice(notice):
                        tenders.append(t)
                except Exception as e:
                    logger.warning(f"[TED] {notice.get('publication-number')} nicht lesbar: {e}")
            if page * PAGE_SIZE >= data.get("totalNoticeCount", 0) or not notices:
                break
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
            "procedure": notice.get("procedure-identifier") or "",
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
