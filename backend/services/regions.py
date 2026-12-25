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


def in_focus(row: dict, profile: dict) -> bool:
    if row.get("rating") in ("spaeter", "passt_nicht"):
        return False
    if priority((row.get("facts") or {}).get("regions", []), profile["region_priority"]) > PAUSED:
        return True
    return profile["show_change_orders"] and "nachtrag" in (row.get("analysis") or {}).get("scopes", [])


def sort_value(row: dict, profile: dict) -> int:
    regions = (row.get("facts") or {}).get("regions", [])
    return row["rank"] + 10 * (priority(regions, profile["region_priority"]) - NORMAL)
