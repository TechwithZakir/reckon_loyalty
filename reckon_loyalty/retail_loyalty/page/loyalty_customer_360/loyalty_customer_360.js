frappe.pages["loyalty-customer-360"].on_page_load = function (wrapper) {
	const page = frappe.ui.make_app_page({ parent: wrapper, title: __("Customer 360"), single_column: true });
	const $body = $('<div class="rl-dash rl-c360"></div>').appendTo(page.main);
	const API = "reckon_loyalty.services.profile.";
	const esc = frappe.utils.escape_html;
	const num = (v) => (v || 0).toLocaleString("en-IN");
	const money = (v) => format_currency(v || 0, frappe.defaults.get_default("currency"), 0);
	const PAGE_SIZE = 24;
	let view = "cards";
	let rows = [];
	let total = 0;
	let timer = null;

	const field = (opts) => page.add_field(Object.assign({ change: () => reload() }, opts));
	const search = field({ fieldname: "search", label: __("Search"), fieldtype: "Data", change: () => debounce() });
	const tier = field({ fieldname: "tier", label: __("Tier"), fieldtype: "Data" });
	const rfm = field({
		fieldname: "rfm",
		label: __("Behaviour"),
		fieldtype: "Select",
		options: ["", "Champion", "Loyal", "Promising", "New", "At Risk", "Lapsed", "No Purchase"],
	});
	const store = field({ fieldname: "store", label: __("Store"), fieldtype: "Link", options: "Loyalty Store" });
	const sort = field({
		fieldname: "sort",
		label: __("Sort"),
		fieldtype: "Select",
		options: [
			{ value: "recent", label: __("Latest purchase") },
			{ value: "spend", label: __("Highest spend") },
			{ value: "points", label: __("Most points") },
			{ value: "name", label: __("Name") },
			{ value: "newest", label: __("Newest member") },
		],
		default: "recent",
	});
	page.set_primary_action(__("New Member"), () => frappe.new_doc("Loyalty Member"), "add");
	page.add_inner_button(__("Cards"), () => setView("cards"), __("View"));
	page.add_inner_button(__("List"), () => setView("list"), __("View"));
	page.add_inner_button(__("Sales Report"), () => frappe.set_route("query-report", "Loyalty Sales Report"));

	function debounce() {
		clearTimeout(timer);
		timer = setTimeout(reload, 300);
	}
	function setView(v) {
		view = v;
		renderList();
	}
	function pill(text, kind) {
		return text ? `<span class="indicator-pill ${kind || "gray"}">${esc(text)}</span>` : "";
	}
	const rfmKind = (s) =>
		({ Champion: "green", Loyal: "green", New: "blue", Promising: "blue", "At Risk": "orange", Lapsed: "red" }[s] || "gray");

	function reload() {
		showList();
		rows = [];
		fetchRows(0);
	}
	function fetchRows(start) {
		frappe
			.call(API + "list_customers", {
				search: search.get_value(),
				tier: tier.get_value(),
				rfm_segment: rfm.get_value(),
				store: store.get_value(),
				sort: sort.get_value(),
				start,
				page_length: PAGE_SIZE,
			})
			.then((r) => {
				total = r.message.total;
				rows = start ? rows.concat(r.message.rows) : r.message.rows;
				renderList();
			});
	}

	function showList() {
		page.set_title(__("Customer 360"));
		page.clear_primary_action();
		page.set_primary_action(__("New Member"), () => frappe.new_doc("Loyalty Member"), "add");
		$body.find(".rl-c360-detail").remove();
		$body.find(".rl-c360-list").show();
	}

	function card(m) {
		return `<div class="rl-c360-card" data-member="${esc(m.name)}">
			<div class="rl-c360-avatar">${esc(m.initials)}</div>
			<div class="rl-c360-main">
				<div class="rl-c360-name">${esc(m.member_name)}</div>
				<div class="text-muted small">${esc(m.mobile_no || "")}${m.email ? " · " + esc(m.email) : ""}</div>
				<div class="mt-1">${pill(m.tier, "blue")} ${pill(m.rfm_segment, rfmKind(m.rfm_segment))}</div>
				<div class="rl-c360-stats">
					<span><b>${num(m.points_balance)}</b> ${__("pts")}</span>
					<span><b>${money(m.lifetime_spend)}</b></span>
					<span><b>${num(m.total_orders)}</b> ${__("orders")}</span>
				</div>
				<div class="text-muted small">${m.last_purchase_date ? __("Last purchase {0}", [frappe.datetime.str_to_user(m.last_purchase_date)]) : __("No purchases yet")}</div>
			</div>
		</div>`;
	}

	function renderList() {
		let $list = $body.find(".rl-c360-list");
		if (!$list.length) $list = $('<div class="rl-c360-list"></div>').appendTo($body);
		const more = rows.length < total ? `<div class="text-center mt-3"><button class="btn btn-default rl-more">${__("Load more")}</button></div>` : "";
		const head = `<div class="text-muted small mb-2">${__("{0} of {1} customers", [rows.length, total])}</div>`;
		let content;
		if (!rows.length) {
			content = `<div class="text-muted p-4">${__("No customers match.")}</div>`;
		} else if (view === "cards") {
			content = `<div class="rl-c360-grid">${rows.map(card).join("")}</div>`;
		} else {
			content = `<table class="table table-bordered rl-table"><thead><tr><th>${__("Customer")}</th><th>${__("Mobile")}</th><th>${__("Tier")}</th><th>${__("Behaviour")}</th><th class="text-right">${__("Points")}</th><th class="text-right">${__("Spend")}</th><th class="text-right">${__("Orders")}</th><th>${__("Last purchase")}</th></tr></thead><tbody>
				${rows.map((m) => `<tr class="rl-c360-row" data-member="${esc(m.name)}" style="cursor:pointer"><td><b>${esc(m.member_name)}</b><div class="text-muted small">${esc(m.card_number || "")}</div></td><td>${esc(m.mobile_no || "")}</td><td>${esc(m.tier || "")}</td><td>${pill(m.rfm_segment, rfmKind(m.rfm_segment))}</td><td class="text-right">${num(m.points_balance)}</td><td class="text-right">${money(m.lifetime_spend)}</td><td class="text-right">${num(m.total_orders)}</td><td>${m.last_purchase_date ? frappe.datetime.str_to_user(m.last_purchase_date) : ""}</td></tr>`).join("")}
				</tbody></table>`;
		}
		$list.html(head + content + more);
		$list.find("[data-member]").on("click", (e) => openProfile($(e.currentTarget).data("member")));
		$list.find(".rl-more").on("click", () => fetchRows(rows.length));
	}

	function openProfile(member) {
		frappe.call(API + "get_customer_profile", { member }).then((r) => renderProfile(member, r.message));
	}

	function send(member, channel, text, dryRun) {
		const fields = [{ fieldname: "message", fieldtype: "Small Text", label: __("Message"), reqd: 1, default: text || "" }];
		if (channel === "Email") fields.unshift({ fieldname: "subject", fieldtype: "Data", label: __("Subject"), reqd: 1, default: __("A message from us") });
		frappe.prompt(
			fields,
			(values) =>
				frappe
					.call("reckon_loyalty.services.campaigns.send_to_member", { member, channel, ...values })
					.then((r) => {
						const m = r.message || {};
						frappe.show_alert({
							message: m.status === "Simulated" ? __("Logged as a dry run, nothing was sent") : `${channel}: ${m.status}${m.error ? " (" + m.error + ")" : ""}`,
							indicator: m.status === "Failed" || m.status === "Skipped" ? "orange" : "green",
						});
						openProfile(member);
					}),
			dryRun ? __("Send {0} (dry run, not delivered)", [channel]) : __("Send {0}", [channel]),
			__("Send")
		);
	}

	function renderProfile(member, d) {
		const i = d.info;
		const s = d.stats;
		$body.find(".rl-c360-list").hide();
		$body.find(".rl-c360-detail").remove();
		page.set_title(i.member_name);
		page.clear_primary_action();
		page.set_primary_action(__("Back to customers"), showList, "left");

		const interest = d.interest
			.map((c) => `<tr><td>${esc(c.category)}</td><td class="text-right">${c.share}%</td><td class="text-right">${c.overall_share}%</td><td>${pill(__(c.level), c.level === "High" ? "green" : c.level === "Low" ? "red" : "gray")}</td></tr>`)
			.join("");
		const tips = d.suggestions
			.map((t, n) => `<div class="rl-c360-tip"><div><b>${esc(t.category)}</b>: ${__("offer {0}% off", [t.discount_percent])}<div class="text-muted small">${esc(t.reason)}</div></div>
				<div><button class="btn btn-xs btn-default rl-offer" data-i="${n}" data-channel="SMS">${__("SMS")}</button> <button class="btn btn-xs btn-default rl-offer" data-i="${n}" data-channel="Email">${__("Email")}</button></div></div>`)
			.join("");
		const purchases = d.purchases
			.map((p) => `<tr><td><a href="/app/sales-invoice/${encodeURIComponent(p.name)}">${esc(p.name)}</a></td><td>${frappe.datetime.str_to_user(p.posting_date)}</td><td>${esc(p.loyalty_store || "")}</td><td>${(p.items || []).map((x) => `${esc(x.item_name)} × ${x.qty}`).join("<br>")}</td><td class="text-right">${money(p.grand_total)}</td></tr>`)
			.join("");
		const comms = d.communications
			.map((c) => `<tr><td>${frappe.datetime.str_to_user(c.sent_on)}</td><td>${esc(c.channel)}</td><td>${c.campaign ? esc(c.campaign) : __("One-to-one")}</td><td>${esc(c.subject || "")} ${esc((c.message || "").slice(0, 110))}</td><td>${pill(c.status, c.status === "Failed" ? "red" : c.status === "Skipped" ? "orange" : "green")}</td></tr>`)
			.join("");
		const none = (n, t) => `<tr><td colspan="${n}" class="text-muted">${t}</td></tr>`;

		$body.append(`<div class="rl-c360-detail">
			${d.dry_run ? `<div class="rl-banner">${__("Dry run: SMS and email are logged, not delivered.")}</div>` : ""}
			<div class="rl-c360-head">
				<div class="rl-c360-avatar big">${esc((i.member_name || "?").split(" ").slice(0, 2).map((w) => w[0]).join("").toUpperCase())}</div>
				<div class="rl-c360-main">
					<h3 class="mb-1">${esc(i.member_name)} ${pill(i.status, i.status === "Active" ? "green" : "gray")}</h3>
					<div class="text-muted">${esc(i.card_number || "")} · ${esc(i.mobile_no || "")} · ${esc(i.email || "")}</div>
					<div class="text-muted small">${__("Member since {0}", [frappe.datetime.str_to_user(i.member_since)])}${s.city ? " · " + esc(s.city) : ""}${i.home_store ? " · " + esc(i.home_store) : ""}</div>
					<div class="mt-2">
						<button class="btn btn-sm btn-primary rl-msg" data-channel="SMS">${__("Send SMS")}</button>
						<button class="btn btn-sm btn-default rl-msg" data-channel="Email">${__("Send Email")}</button>
						<a class="btn btn-sm btn-default" href="/app/loyalty-member/${encodeURIComponent(member)}">${__("Open Member")}</a>
						${i.customer ? `<a class="btn btn-sm btn-default" href="/app/customer/${encodeURIComponent(i.customer)}">${__("Open Customer")}</a>` : ""}
						<a class="btn btn-sm btn-default" href="/card/${encodeURIComponent(i.card_url.split("/card/")[1] || "")}" target="_blank">${__("Digital Card")}</a>
					</div>
				</div>
				<div class="rl-c360-tiles">
					<div class="rl-kpi"><span>${__("Loyalty")}</span><b>${esc(i.tier || "—")}</b><small>${num(i.points_balance)} ${__("points")} · ${money(i.points_value)}</small></div>
					<div class="rl-kpi"><span>${__("Customer value")}</span><b>${money(s.lifetime_spend)}</b><small>${__("{0} orders, basket {1}", [num(s.total_orders), money(s.avg_basket)])}</small></div>
					<div class="rl-kpi"><span>${__("Behaviour")}</span><b>${esc(s.rfm_segment || "—")}</b><small>${s.last_purchase_date ? __("{0} days since last purchase", [s.days_since_last_purchase]) : __("No purchases yet")}</small></div>
					<div class="rl-kpi"><span>${__("Consent")}</span><b>${d.consent.sms ? "SMS " : ""}${d.consent.email ? "Email" : ""}${!d.consent.sms && !d.consent.email ? __("None") : ""}</b><small>${i.next_tier ? __("{0} to {1}", [money(i.spend_to_next_tier), esc(i.next_tier)]) : ""}</small></div>
				</div>
			</div>
			<div class="rl-grid">
				<div class="rl-panel"><h5>${__("Interest by category")}</h5><div class="rl-sub">${__("Last {0} days, against all members", [d.lookback_days])}</div>
					<table class="table rl-table"><thead><tr><th>${__("Category")}</th><th class="text-right">${__("Member")}</th><th class="text-right">${__("Everyone")}</th><th>${__("Interest")}</th></tr></thead><tbody>${interest || none(4, __("No purchases yet"))}</tbody></table></div>
				<div class="rl-panel"><h5>${__("Next best offers")}</h5><div class="rl-sub">${__("Discounts on low-interest categories")}</div>${tips || `<div class="text-muted">${__("No low-interest categories found.")}</div>`}</div>
				<div class="rl-panel rl-wide"><h5>${__("Purchase history")}</h5>
					<table class="table rl-table"><thead><tr><th>${__("Invoice")}</th><th>${__("Date")}</th><th>${__("Store")}</th><th>${__("Items")}</th><th class="text-right">${__("Total")}</th></tr></thead><tbody>${purchases || none(5, __("No purchases yet"))}</tbody></table></div>
				<div class="rl-panel rl-wide"><h5>${__("Communication history")}</h5>
					<table class="table rl-table"><thead><tr><th>${__("Sent")}</th><th>${__("Channel")}</th><th>${__("Campaign")}</th><th>${__("Message")}</th><th>${__("Status")}</th></tr></thead><tbody>${comms || none(5, __("No messages yet"))}</tbody></table></div>
			</div></div>`);
		const $d = $body.find(".rl-c360-detail");
		$d.find(".rl-msg").on("click", (e) => send(member, $(e.currentTarget).data("channel"), "", d.dry_run));
		$d.find(".rl-offer").on("click", (e) => {
			const $b = $(e.currentTarget);
			send(member, $b.data("channel"), d.suggestions[$b.data("i")].message, d.dry_run);
		});
	}

	reload();
};
