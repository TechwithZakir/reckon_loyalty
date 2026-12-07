from frappe import _

from reckon_loyalty.services import reports


def execute(filters=None):
    filters = filters or {}
    group = filters.get("group_by") or "Store"
    rows = reports.get_rows(filters)
    columns = reports.get_columns(group)
    chart = {
        "data": {"labels": [row["label"] for row in rows[:15]], "datasets": [{"name": _("Sales"), "values": [row["revenue"] for row in rows[:15]]}]},
        "type": "bar",
    }
    return columns, rows, None, chart
