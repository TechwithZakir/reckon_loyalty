"""Sales of loyalty members by timeframe, store, category, campaign or month."""

import frappe
from frappe import _
from frappe.utils import cint, flt, getdate, today

from reckon_loyalty.services import insights
from reckon_loyalty.services.utils import require_role, scoped_company

GROUPS = ("Store", "Category", "Campaign", "Month")
PERIOD_OPTIONS = (
    "last_7_days\nlast_30_days\nlast_1_month\nlast_3_months\nlast_6_months\nlast_1_year\nthis_month\nthis_year\ncustom"
)


def _dates(filters):
    period = filters.get("period") or "last_1_month"
    return insights.resolve_period(
        period,
        getdate(today()),
        getdate(filters["from_date"]) if filters.get("from_date") else None,
        getdate(filters["to_date"]) if filters.get("to_date") else None,
    )


def get_rows(filters):
    """Rows for the chosen grouping. Every query is limited to the caller's company."""
    company = scoped_company()
    start, end = _dates(filters)
    group = filters.get("group_by") or "Store"
    if group not in GROUPS:
        frappe.throw(_("Group by must be one of {0}.").format(", ".join(GROUPS)))
    if group == "Campaign":
        return _campaign_rows(company, start, end, filters)

    params = {"company": company, "start": start, "end": end}
    rules = ["si.docstatus = 1", "si.company = %(company)s", "si.posting_date between %(start)s and %(end)s"]
    has_store = frappe.get_meta("Sales Invoice").has_field("loyalty_store")
    if filters.get("store"):
        rules.append("si.loyalty_store = %(store)s" if has_store else "1 = 0")
        params["store"] = filters["store"]
    if filters.get("campaign"):
        rules.append(
            """si.customer in (select m2.customer from `tabLoyalty Message Log` l
                inner join `tabLoyalty Member` m2 on m2.name = l.member
                where l.campaign = %(campaign)s and m2.company = %(company)s
                    and l.status in ('Sent', 'Simulated'))"""
        )
        params["campaign"] = filters["campaign"]

    item_level = group == "Category" or bool(filters.get("category"))
    if filters.get("category"):
        bounds = frappe.db.get_value("Item Group", filters["category"], ["lft", "rgt"])
        if not bounds:
            return []
        rules.append("sii.item_group in (select name from `tabItem Group` where lft >= %(lft)s and rgt <= %(rgt)s)")
        params.update(lft=bounds[0], rgt=bounds[1])

    expr = {
        "Store": "coalesce(si.loyalty_store, 'Unassigned')" if has_store else "'Unassigned'",
        "Category": "coalesce(sii.item_group, 'Uncategorised')",
        "Month": "date_format(si.posting_date, '%%Y-%%m')",
    }[group]
    if item_level:
        sql = f"""
            select {expr} as label, coalesce(sum(sii.base_net_amount), 0) as revenue,
                count(distinct case when si.is_return = 0 then si.name end) as orders,
                count(distinct si.customer) as customers, coalesce(sum(sii.qty), 0) as qty
            from `tabSales Invoice Item` sii
            inner join `tabSales Invoice` si on si.name = sii.parent
            inner join `tabLoyalty Member` m on m.customer = si.customer and m.company = si.company
            where {" and ".join(rules)} group by label order by {"label" if group == "Month" else "revenue desc"}"""
    else:
        sql = f"""
            select {expr} as label, coalesce(sum(si.base_grand_total), 0) as revenue,
                count(distinct case when si.is_return = 0 then si.name end) as orders,
                count(distinct si.customer) as customers, coalesce(sum(si.total_qty), 0) as qty
            from `tabSales Invoice` si
            inner join `tabLoyalty Member` m on m.customer = si.customer and m.company = si.company
            where {" and ".join(rules)} group by label order by {"label" if group == "Month" else "revenue desc"}"""
    rows = frappe.db.sql(sql, params, as_dict=True)
    for row in rows:
        row["avg_basket"] = flt(row.revenue) / row.orders if row.orders else 0
    return rows


def _campaign_rows(company, start, end, filters):
    campaign_filter = {"company": company, "sent_on": ["between", [start, f"{end} 23:59:59"]]}
    if filters.get("campaign"):
        campaign_filter["name"] = filters["campaign"]
    rows = frappe.get_all(
        "Loyalty Campaign",
        filters=campaign_filter,
        fields=["name as label", "targeted", "sms_sent", "email_sent", "failed", "attributed_orders as orders",
                "attributed_revenue as revenue", "bonus_points_issued"],
        order_by="sent_on desc",
    )
    for row in rows:
        row["customers"] = cint(row.targeted)
        row["response_rate"] = round(cint(row.orders) / cint(row.targeted) * 100, 1) if cint(row.targeted) else 0
        row["avg_basket"] = flt(row.revenue) / row.orders if row.orders else 0
    return rows


def get_columns(group):
    label = {"Store": _("Store"), "Category": _("Category"), "Campaign": _("Campaign"), "Month": _("Month")}[group]
    columns = [
        {"label": label, "fieldname": "label", "fieldtype": "Data", "width": 220},
        {"label": _("Sales"), "fieldname": "revenue", "fieldtype": "Currency", "width": 130},
        {"label": _("Orders"), "fieldname": "orders", "fieldtype": "Int", "width": 90},
        {"label": _("Members"), "fieldname": "customers", "fieldtype": "Int", "width": 90},
        {"label": _("Average Basket"), "fieldname": "avg_basket", "fieldtype": "Currency", "width": 130},
    ]
    if group == "Campaign":
        columns += [
            {"label": _("SMS"), "fieldname": "sms_sent", "fieldtype": "Int", "width": 80},
            {"label": _("Email"), "fieldname": "email_sent", "fieldtype": "Int", "width": 80},
            {"label": _("Response %"), "fieldname": "response_rate", "fieldtype": "Percent", "width": 100},
        ]
    else:
        columns.append({"label": _("Quantity"), "fieldname": "qty", "fieldtype": "Float", "width": 90})
    return columns


@frappe.whitelist()
def run(filters=None):
    """Same data as the Loyalty Sales Report, for pages and apps."""
    require_role()
    filters = frappe.parse_json(filters) if isinstance(filters, str) else (filters or {})
    start, end = _dates(filters)
    return {"from_date": start, "to_date": end, "rows": get_rows(filters)}
