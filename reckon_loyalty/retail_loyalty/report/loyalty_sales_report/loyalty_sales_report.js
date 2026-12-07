frappe.query_reports["Loyalty Sales Report"] = {
	filters: [
		{
			fieldname: "period",
			label: __("Period"),
			fieldtype: "Select",
			options: [
				{ value: "last_7_days", label: __("Last 7 days") },
				{ value: "last_30_days", label: __("Last 30 days") },
				{ value: "last_1_month", label: __("Last 1 month") },
				{ value: "last_3_months", label: __("Last 3 months") },
				{ value: "last_6_months", label: __("Last 6 months") },
				{ value: "last_1_year", label: __("Last 1 year") },
				{ value: "this_month", label: __("This month") },
				{ value: "this_year", label: __("This year") },
				{ value: "custom", label: __("Custom dates") },
			],
			default: "last_1_month",
		},
		{ fieldname: "from_date", label: __("From"), fieldtype: "Date", depends_on: "eval:doc.period=='custom'" },
		{ fieldname: "to_date", label: __("To"), fieldtype: "Date", depends_on: "eval:doc.period=='custom'" },
		{
			fieldname: "group_by",
			label: __("Group By"),
			fieldtype: "Select",
			options: ["Store", "Category", "Campaign", "Month"],
			default: "Store",
		},
		{ fieldname: "store", label: __("Store"), fieldtype: "Link", options: "Loyalty Store" },
		{ fieldname: "category", label: __("Category"), fieldtype: "Link", options: "Item Group" },
		{ fieldname: "campaign", label: __("Campaign"), fieldtype: "Link", options: "Loyalty Campaign" },
	],
};
