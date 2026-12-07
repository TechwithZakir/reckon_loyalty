"""One customer profile: who they are, what they bought, what we told them, what they like."""

import frappe
from frappe.utils import add_days, cint, flt, getdate, today

from reckon_loyalty.services import insights
from reckon_loyalty.services import members as member_service
from reckon_loyalty.services.utils import (
    check_member_access,
    get_settings,
    require_role,
    scoped_company,
)

STAFF = ("Loyalty Manager", "Loyalty User", "System Manager")


def _lookback(days=None):
    return cint(days) or cint(get_settings().get("interest_lookback_days")) or 365


def category_rows(company, customer=None, days=365):
    """Revenue and invoice count per item group for the company's members (or one customer)."""
    since = add_days(today(), -cint(days))
    customer_rule = "and si.customer = %(customer)s" if customer else ""
    return frappe.db.sql(
        f"""
        select coalesce(sii.item_group, 'Uncategorised') as category,
            coalesce(sum(sii.base_net_amount), 0) as revenue,
            count(distinct si.name) as orders
        from `tabSales Invoice Item` sii
        inner join `tabSales Invoice` si on si.name = sii.parent
        inner join `tabLoyalty Member` m on m.customer = si.customer and m.company = si.company
        where si.docstatus = 1 and si.company = %(company)s and si.posting_date >= %(since)s
            {customer_rule}
        group by sii.item_group
        """,
        {"company": company, "since": since, "customer": customer},
        as_dict=True,
    )


def communications(member, limit=50):
    return frappe.get_all(
        "Loyalty Message Log",
        filters={"member": member.name, "company": member.company},
        fields=["name", "campaign", "channel", "status", "subject", "message", "sent_on", "error"],
        order_by="sent_on desc, creation desc",
        limit=cint(limit),
    )


@frappe.whitelist()
def get_customer_profile(member):
    """Customer info, purchase history, communication history and interest in one call."""
    require_role(STAFF)
    doc = frappe.get_doc("Loyalty Member", member)
    check_member_access(doc)
    settings = get_settings()
    days = _lookback()
    base = flt(settings.get("promo_discount_percent")) or 10

    interest = insights.member_interest(
        category_rows(doc.company, doc.customer, days), category_rows(doc.company, None, days)
    )
    suggestions = insights.suggest_promotions(interest, base)
    first_name = (doc.member_name or "").split(" ")[0]
    for suggestion in suggestions:
        suggestion["message"] = insights.offer_text(
            settings.brand_name, first_name, suggestion["category"], suggestion["discount_percent"]
        )

    history = member_service.purchase_history(doc, limit=50)
    logs = communications(doc)
    return {
        "stats": {
            "rfm_segment": doc.rfm_segment,
            "avg_basket": flt(doc.avg_basket),
            "total_orders": cint(doc.total_orders),
            "lifetime_spend": flt(doc.lifetime_spend),
            "first_purchase_date": doc.first_purchase_date,
            "last_purchase_date": doc.last_purchase_date,
            "days_since_last_purchase": cint(doc.days_since_last_purchase),
            "city": doc.city,
            "enrollment_channel": doc.enrollment_channel,
        },
        "info": member_service.member_profile(doc),
        "consent": {"sms": cint(doc.sms_opt_in), "email": cint(doc.email_opt_in)},
        "purchases": history,
        "communications": logs,
        "interest": interest,
        "suggestions": suggestions,
        "lookback_days": days,
        "dry_run": bool(cint(settings.demo_mode)) or bool(frappe.conf.get("loyalty_force_dry_run")),
    }


@frappe.whitelist()
def get_interest_overview(period="last_1_year", from_date=None, to_date=None):
    """Which categories all members show high or low interest in, with promotion ideas."""
    require_role(STAFF)
    company = scoped_company()
    start, end = insights.resolve_period(
        period, getdate(today()), getdate(from_date) if from_date else None, getdate(to_date) if to_date else None
    )
    middle = start + (end - start) / 2
    rows = frappe.db.sql(
        """
        select coalesce(sii.item_group, 'Uncategorised') as category,
            coalesce(sum(sii.base_net_amount), 0) as revenue,
            count(distinct si.customer) as buyers,
            coalesce(sum(case when si.posting_date > %(middle)s then sii.base_net_amount end), 0) as recent,
            coalesce(sum(case when si.posting_date <= %(middle)s then sii.base_net_amount end), 0) as previous
        from `tabSales Invoice Item` sii
        inner join `tabSales Invoice` si on si.name = sii.parent
        inner join `tabLoyalty Member` m on m.customer = si.customer and m.company = si.company
        where si.docstatus = 1 and si.company = %(company)s and si.posting_date between %(start)s and %(end)s
        group by sii.item_group
        """,
        {"company": company, "start": start, "end": end, "middle": middle},
        as_dict=True,
    )
    members = cint(frappe.db.count("Loyalty Member", {"company": company, "status": "Active"}))
    for row in rows:
        row["members"] = members
    overall = insights.overall_interest(rows)
    base = flt(get_settings().get("promo_discount_percent")) or 10
    return {
        "from_date": start,
        "to_date": end,
        "categories": overall,
        "suggestions": insights.overall_promotions(overall, base),
    }


@frappe.whitelist()
def list_customers(search=None, tier=None, rfm_segment=None, store=None, status=None, sort="recent", start=0, page_length=24):
    """Members for the Customer 360 card and list views, limited to the caller's company."""
    require_role(STAFF)
    company = scoped_company()
    rules, params = ["m.company = %(company)s"], {"company": company}
    if search and search.strip():
        rules.append(
            "(m.member_name like %(q)s or m.mobile_no like %(q)s or m.email like %(q)s or m.card_number like %(q)s)"
        )
        params["q"] = insights.like_term(search)
    for column, key, value in (
        ("m.tier", "tier", tier),
        ("m.rfm_segment", "rfm", rfm_segment),
        ("m.home_store", "store", store),
        ("m.status", "status", status),
    ):
        if value:
            rules.append(f"{column} = %({key})s")
            params[key] = value
    where = " and ".join(rules)
    total = frappe.db.sql(f"select count(*) from `tabLoyalty Member` m where {where}", params)[0][0]
    params["start"], params["limit"] = max(0, cint(start)), min(100, max(1, cint(page_length)))
    rows = frappe.db.sql(
        f"""select m.name, m.member_name, m.mobile_no, m.email, m.status, m.tier, m.rfm_segment, m.home_store,
                m.points_balance, m.lifetime_spend, m.total_orders, m.avg_basket, m.last_purchase_date,
                m.card_number, m.customer, m.sms_opt_in, m.email_opt_in
            from `tabLoyalty Member` m where {where}
            order by {insights.safe_sort(sort)} limit %(start)s, %(limit)s""",
        params,
        as_dict=True,
    )
    for row in rows:
        row["initials"] = insights.initials(row.member_name)
    return {"total": cint(total), "rows": rows}
