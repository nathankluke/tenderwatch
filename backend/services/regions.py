"""Regions (NUTS codes of the German and Austrian states) and what a profile's focus shows."""

DE_STATES = [f"DE{c}" for c in "123456789ABCDEFG"]
AT_STATES = ["AT11", "AT12", "AT13", "AT21", "AT22", "AT31", "AT32", "AT33", "AT34"]
STATES = {"DE": DE_STATES, "AT": AT_STATES}
ABROAD = "XX"

PAUSED, NORMAL, PREFERRED = 0, 1, 2


def to_region(code: str) -> str:
    """NUTS or ISO country code to a state; to DE/AT if only the country is known."""
    country = {"DEU": "DE", "AUT": "AT"}.get(code, code[:2])
    if country not in STATES:
        return ABROAD
    return next((s for s in STATES[country] if code.startswith(s) and code != "DEU"), country)


def priority(regions: list[str], region_priority: dict) -> int:
    """Highest priority among a tender's regions; an unknown state takes its country's best."""
    values = [
        region_priority.get(state, NORMAL)
        for region in regions
        for state in STATES.get(region, [region])
    ]
    return max(values, default=NORMAL)


def _reaches(reach: str | None, regions: list[str]) -> bool:
    """Whether a service that is offered everywhere or in Germany covers a tender's location."""
    return reach == "all" or (reach == "de" and (not regions or any(r[:2] == "DE" for r in regions)))


def department_fit(row: dict, department: dict) -> int:
    """2 = the main service fits, 1 = only a part of the contract fits, 0 = nothing does."""
    regions = (row.get("facts") or {}).get("regions", [])
    analysis = row.get("analysis") or {}
    types = department["project_types"]
    if types and analysis.get("project_type") not in types:
        return 0

    states = [s for r in regions for s in STATES.get(r, [r])]
    at_home = not states or any(s in department["regions"] for s in states)
    if not analysis:
        return int(at_home)  # not analysed yet, so the services are unknown

    fitting = [
        s for s in analysis["scopes"]
        if s in department["scopes"] and (at_home or _reaches(department["scopes"][s], regions))
    ]
    if not fitting:
        return 0
    if not at_home and analysis.get("presence") == "vor_ort":
        return 1
    return 2 if analysis.get("main_scope", fitting[0]) in fitting else 1


def fit_level(row: dict, profile: dict) -> int:
    """0-2, from the departments if there are any, otherwise from the priority of the region."""
    if profile["departments"]:
        return max(department_fit(row, d) for d in profile["departments"])
    return priority((row.get("facts") or {}).get("regions", []), profile["region_priority"])


def in_focus(row: dict, profile: dict) -> bool:
    if row.get("rating") in ("spaeter", "passt_nicht"):
        return False
    if fit_level(row, profile) > 0:
        return True
    return (
        not profile["departments"] and profile["show_change_orders"]
        and "nachtrag" in (row.get("analysis") or {}).get("scopes", [])
    )


def sort_value(row: dict, profile: dict) -> int:
    return row["rank"] + 10 * (fit_level(row, profile) - NORMAL)
