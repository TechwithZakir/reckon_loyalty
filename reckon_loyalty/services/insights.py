"""Pure helpers behind the customer profile, reports and messaging guard.

Nothing here touches the database or imports Frappe, so the rules can be unit tested
without a site. The services that read data call these functions with plain rows.
"""

from datetime import date, timedelta

HIGH_LIFT = 1.25
LOW_LIFT = 0.5
MIN_OVERALL_SHARE = 5.0  # a category must carry at least this % of sales to count as "expected"

PERIODS = {
    "last_7_days": 7,
    "last_30_days": 30,
    "last_1_month": 30,
    "last_3_months": 91,
    "last_6_months": 182,
    "last_1_year": 365,
}


def resolve_period(period, today, from_date=None, to_date=None):
    """Turn a named period or a custom range into (from_date, to_date) dates."""
    if period == "custom" or (not period and (from_date or to_date)):
        end = to_date or today
        start = from_date or end - timedelta(days=89)
        if start > end:
            start, end = end, start
        return start, end
    if period == "this_month":
        return today.replace(day=1), today
    if period == "this_year":
        return today.replace(month=1, day=1), today
    days = PERIODS.get(period or "last_1_month")
    if days is None:
        raise ValueError(f"Unknown period: {period}")
    return today - timedelta(days=days - 1), today


def _share(rows):
    """category -> % of the total revenue."""
    total = sum(float(row["revenue"] or 0) for row in rows)
    if total <= 0:
        return {}
    return {row["category"]: float(row["revenue"] or 0) / total * 100 for row in rows}


def member_interest(member_rows, overall_rows):
    """Compare one member's spend mix with everybody's.

    Each row is {"category", "revenue", "orders"}. Returns categories with a share, a lift
    (member share / overall share) and a level of High, Normal or Low. Categories the
    store sells widely that the member never bought are Low with zero share.
    """
    mine = _share(member_rows)
    overall = _share(overall_rows)
    orders = {row["category"]: int(row.get("orders") or 0) for row in member_rows}
    result = []
    for category in sorted(set(mine) | set(overall)):
        base = overall.get(category, 0.0)
        share = mine.get(category, 0.0)
        lift = share / base if base else (float("inf") if share else 0.0)
        if share and lift >= HIGH_LIFT and orders.get(category, 0) >= 2:
            level = "High"
        elif base >= MIN_OVERALL_SHARE and lift < LOW_LIFT:
            level = "Low"
        else:
            level = "Normal"
        result.append(
            {
                "category": category,
                "share": round(share, 1),
                "overall_share": round(base, 1),
                "lift": None if lift == float("inf") else round(lift, 2),
                "orders": orders.get(category, 0),
                "level": level,
            }
        )
    order = {"High": 0, "Normal": 1, "Low": 2}
    result.sort(key=lambda row: (order[row["level"]], -row["share"], -row["overall_share"]))
    return result


def overall_interest(rows):
    """Interest across all members. Rows: {"category", "revenue", "buyers", "recent", "previous"}.

    Penetration is the % of members who bought the category. Trend compares the recent half
    of the period with the half before. Low means few buyers or a clear decline.
    """
    total_members = max((int(row.get("members") or 0) for row in rows), default=0)
    revenue_total = sum(float(row["revenue"] or 0) for row in rows) or 1.0
    result = []
    for row in rows:
        buyers = int(row.get("buyers") or 0)
        penetration = round(buyers / total_members * 100, 1) if total_members else 0.0
        recent, previous = float(row.get("recent") or 0), float(row.get("previous") or 0)
        trend = round((recent - previous) / previous * 100, 1) if previous else (100.0 if recent else 0.0)
        share = float(row["revenue"] or 0) / revenue_total * 100
        if penetration >= 30 and trend > -20:
            level = "High"
        elif penetration < 10 or trend <= -30:
            level = "Low"
        else:
            level = "Normal"
        result.append(
            {
                "category": row["category"],
                "revenue": float(row["revenue"] or 0),
                "share": round(share, 1),
                "buyers": buyers,
                "penetration": penetration,
                "trend": trend,
                "level": level,
            }
        )
    result.sort(key=lambda item: -item["revenue"])
    return result


def discount_for(level_share, base_percent, cap=25):
    """Bigger nudge for categories the member ignores completely, capped."""
    percent = float(base_percent or 0)
    if level_share <= 0:
        percent *= 1.5
    return int(min(cap, max(0, round(percent))))


def suggest_promotions(interest, base_percent=10, limit=3):
    """Offer a discount on the categories the member shows low interest in.

    The categories are ranked by how much the rest of the base spends on them, because a
    popular category the member skips is the best chance to win extra spend.
    """
    lows = [row for row in interest if row["level"] == "Low"]
    lows.sort(key=lambda row: -row["overall_share"])
    return [
        {
            "category": row["category"],
            "discount_percent": discount_for(row["share"], base_percent),
            "reason": (
                f"No purchases in {row['category']}, which is {row['overall_share']}% of sales."
                if not row["share"]
                else f"Only {row['share']}% of spend in {row['category']} against {row['overall_share']}% overall."
            ),
        }
        for row in lows[:limit]
    ]


def overall_promotions(overall, base_percent=10, limit=3):
    lows = [row for row in overall if row["level"] == "Low"]
    lows.sort(key=lambda row: row["penetration"])
    return [
        {
            "category": row["category"],
            "discount_percent": discount_for(row["penetration"], base_percent),
            "reason": f"Only {row['penetration']}% of members bought {row['category']} (trend {row['trend']}%).",
        }
        for row in lows[:limit]
    ]


def offer_text(brand, first_name, category, percent, code=""):
    lead = f"{brand}: " if brand else ""
    suffix = f" Use code {code}." if code else ""
    return f"{lead}Hi {first_name}, enjoy {percent}% off {category} on your next visit.{suffix}"


# ---------------------------------------------------------------- messaging guard
def delivery_mode(demo_mode, channel_enabled, in_test=False, force_dry_run=False):
    """Decide what happens to a message: "live", "dry_run" or "off".

    Nothing is ever sent live while tests run, when the site config forces a dry run, or
    while Demo Mode is ticked. A channel switched off in settings sends nothing at all.
    """
    if not channel_enabled:
        return "off"
    if in_test or force_dry_run or demo_mode:
        return "dry_run"
    return "live"


def company_allowed(company, user_permissions):
    """True when the user's Company user permissions (if any) include the company."""
    allowed = {entry.get("doc") if isinstance(entry, dict) else entry for entry in (user_permissions or [])}
    return not allowed or company in allowed


def in_range(value, start, end):
    return isinstance(value, date) and start <= value <= end


SORTS = {
    "recent": "m.last_purchase_date desc",
    "spend": "m.lifetime_spend desc",
    "points": "m.points_balance desc",
    "name": "m.member_name asc",
    "newest": "m.enrollment_date desc",
}


def safe_sort(key):
    """Order-by clause for a customer list. Unknown keys fall back to the default."""
    return SORTS.get(key) or SORTS["recent"]


def like_term(text):
    """Escape LIKE wildcards so a search for 50% or a_b matches literally."""
    escaped = (text or "").strip()
    for char in ("\\", "%", "_"):
        escaped = escaped.replace(char, "\\" + char)
    return f"%{escaped}%"


def initials(name):
    parts = [part for part in (name or "").split() if part]
    return "".join(part[0] for part in parts[:2]).upper() or "?"
