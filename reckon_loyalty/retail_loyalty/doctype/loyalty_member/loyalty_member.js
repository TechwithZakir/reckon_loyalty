frappe.ui.form.on("Loyalty Member", {
	refresh(frm) {
		frm.fields_dict.card_html.$wrapper.empty();
		frm.fields_dict.history_html.$wrapper.empty();
		frm.fields_dict.profile360_html.$wrapper.empty();
		if (frm.is_new()) return;

		load_profile360(frm);

		frappe
			.call("reckon_loyalty.services.members.get_member_card", { member: frm.doc.name })
			.then((r) => r.message && render_member(frm, r.message));

		frm.add_custom_button(__("Open Digital Card"), () => {
			window.open(`/card/${frm.doc.qr_token}`, "_blank");
		});
		frm.add_custom_button(__("Refresh Statistics"), () => {
			frappe
				.call("reckon_loyalty.services.members.refresh_member", { member: frm.doc.name })
				.then(() => frm.reload_doc());
		});
		if (frappe.user.has_role(["Loyalty Manager", "System Manager"])) {
			frm.add_custom_button(
				__("Adjust Points"),
				() => {
					frappe.prompt(
						[
							{
								fieldname: "points",
								fieldtype: "Int",
								label: __("Points (+ credit, - debit)"),
								reqd: 1,
							},
							{ fieldname: "reason", fieldtype: "Data", label: __("Reason"), reqd: 1 },
						],
						(values) => {
							frappe
								.call("reckon_loyalty.services.members.adjust_points", {
									member: frm.doc.name,
									...values,
								})
								.then(() => frm.reload_doc());
						},
						__("Adjust Points")
					);
				},
				__("Actions")
			);
			frm.add_custom_button(
				__("Redeem a Reward"),
				() => {
					frappe.prompt(
						[
							{
								fieldname: "reward",
								fieldtype: "Link",
								options: "Loyalty Reward",
								label: __("Reward"),
								reqd: 1,
								get_query: () => ({ filters: { is_active: 1 } }),
							},
						],
						(values) => {
							frappe
								.call("reckon_loyalty.services.rewards.redeem_reward", {
									member: frm.doc.name,
									reward: values.reward,
								})
								.then((r) => {
									frappe.msgprint(
										__("Voucher {0} issued, valid till {1}.", [
											r.message.voucher_code.bold(),
											frappe.datetime.str_to_user(r.message.valid_till),
										])
									);
									frm.reload_doc();
								});
						},
						__("Redeem a Reward")
					);
				},
				__("Actions")
			);
			if (!frm.doc.crm_lead) {
				frm.add_custom_button(
					__("Create Frappe CRM Lead"),
					() => {
						frappe
							.call("reckon_loyalty.services.crm_sync.create_lead", { member: frm.doc.name })
							.then((r) => {
								if (r.message) frappe.show_alert({ message: __("CRM Lead {0} created", [r.message]), indicator: "green" });
								frm.reload_doc();
							});
					},
					__("Actions")
				);
			}
		}
	},
});

function money(value) {
	return format_currency(value || 0, frappe.defaults.get_default("currency"), 0);
}

function render_member(frm, data) {
	const p = data.profile;
	const esc = frappe.utils.escape_html;
	const next = p.next_tier
		? `${money(p.spend_to_next_tier)} ${__("more to reach")} <b>${esc(p.next_tier)}</b>`
		: __("Top tier reached");
	frm.fields_dict.card_html.$wrapper.html(`
		<div class="rl-member-head">
			<div class="rl-card" style="background:${esc(p.tier_color)}">
				<div class="rl-card-top"><span>${__("Member Card")}</span><span class="rl-chip">${esc(p.tier || "")}</span></div>
				<div class="rl-card-name">${esc(p.member_name)}</div>
				<div class="rl-card-no">${esc(p.card_number)}</div>
				<div class="rl-card-bottom"><span>${p.points_balance} ${__("pts")}</span><span>${money(p.points_value)}</span></div>
			</div>
			<div class="rl-qr-box">${p.qr_svg || ""}<div class="text-muted small">${__("Scan at the till")}</div></div>
			<div class="rl-facts">
				<div><span>${__("Points balance")}</span><b>${p.points_balance}</b></div>
				<div><span>${__("Worth")}</span><b>${money(p.points_value)}</b></div>
				<div><span>${__("Lifetime spend")}</span><b>${money(p.lifetime_spend)}</b></div>
				<div><span>${__("Orders")}</span><b>${p.total_orders}</b></div>
				<div class="rl-progress-row">
					<div class="rl-progress"><i style="width:${p.tier_progress}%"></i></div>
					<span class="small text-muted">${next}</span>
				</div>
			</div>
		</div>`);

	const invoices = (data.history || [])
		.map(
			(row) => `<tr>
				<td><a href="/app/sales-invoice/${encodeURIComponent(row.name)}">${esc(row.name)}</a></td>
				<td>${frappe.datetime.str_to_user(row.posting_date)}</td>
				<td>${esc(row.loyalty_store || "")}</td>
				<td>${(row.items || []).map((i) => `${esc(i.item_name)} × ${i.qty}`).join("<br>")}</td>
				<td class="text-right">${money(row.grand_total)}</td>
				<td class="text-right">${row.is_return ? "" : "+" + (row.points_earned || 0)}</td>
				<td class="text-right">${row.points_redeemed ? "-" + row.points_redeemed : ""}</td>
			</tr>`
		)
		.join("");
	const ledger = (data.ledger || [])
		.map(
			(row) => `<tr>
				<td>${frappe.datetime.str_to_user(row.posting_date)}</td>
				<td>${esc(row.invoice || row.discretionary_reason || "")}</td>
				<td class="text-right ${row.loyalty_points < 0 ? "text-danger" : "text-success"}">${row.loyalty_points > 0 ? "+" : ""}${row.loyalty_points}</td>
				<td>${frappe.datetime.str_to_user(row.expiry_date)}</td>
			</tr>`
		)
		.join("");
	frm.fields_dict.history_html.$wrapper.html(`
		<h6 class="mt-2">${__("Recent purchases")}</h6>
		<table class="table table-bordered rl-table"><thead><tr>
			<th>${__("Invoice")}</th><th>${__("Date")}</th><th>${__("Store")}</th><th>${__("Items")}</th>
			<th class="text-right">${__("Total")}</th><th class="text-right">${__("Earned")}</th><th class="text-right">${__("Redeemed")}</th>
		</tr></thead><tbody>${invoices || `<tr><td colspan="7" class="text-muted">${__("No purchases yet")}</td></tr>`}</tbody></table>
		<h6 class="mt-4">${__("Points ledger")}</h6>
		<table class="table table-bordered rl-table"><thead><tr>
			<th>${__("Date")}</th><th>${__("Source")}</th><th class="text-right">${__("Points")}</th><th>${__("Expires")}</th>
		</tr></thead><tbody>${ledger || `<tr><td colspan="4" class="text-muted">${__("No points yet")}</td></tr>`}</tbody></table>`);
}

function load_profile360(frm) {
	frappe
		.call("reckon_loyalty.services.profile.get_customer_profile", { member: frm.doc.name })
		.then((r) => r.message && render_profile360(frm, r.message));
}

function send_message(frm, channel, text, dry_run) {
	const fields = [{ fieldname: "message", fieldtype: "Small Text", label: __("Message"), reqd: 1, default: text || "" }];
	if (channel === "Email") fields.unshift({ fieldname: "subject", fieldtype: "Data", label: __("Subject"), reqd: 1, default: __("A message from us") });
	frappe.prompt(
		fields,
		(values) => {
			frappe
				.call("reckon_loyalty.services.campaigns.send_to_member", { member: frm.doc.name, channel, ...values })
				.then((r) => {
					const m = r.message || {};
					frappe.show_alert({
						message: m.status === "Simulated" ? __("Logged as a dry run, nothing was sent") : __("{0}: {1}", [channel, m.status]) + (m.error ? ` (${m.error})` : ""),
						indicator: m.status === "Failed" || m.status === "Skipped" ? "orange" : "green",
					});
					load_profile360(frm);
				});
		},
		dry_run ? __("Send {0} (dry run, not delivered)", [channel]) : __("Send {0}", [channel]),
		__("Send")
	);
}

function render_profile360(frm, d) {
	const esc = frappe.utils.escape_html;
	const info = d.info;
	const interest = d.interest
		.map(
			(c) => `<tr><td>${esc(c.category)}</td><td class="text-right">${c.share}%</td><td class="text-right">${c.overall_share}%</td>
				<td><span class="indicator-pill ${c.level === "High" ? "green" : c.level === "Low" ? "red" : "gray"}">${__(c.level)}</span></td></tr>`
		)
		.join("");
	const tips = d.suggestions
		.map(
			(s, i) => `<li class="mb-2"><b>${esc(s.category)}</b>: ${__("offer {0}% off", [s.discount_percent])}
				<div class="text-muted small">${esc(s.reason)}</div>
				<button class="btn btn-xs btn-default rl-offer" data-i="${i}" data-channel="SMS">${__("SMS this offer")}</button>
				<button class="btn btn-xs btn-default rl-offer" data-i="${i}" data-channel="Email">${__("Email this offer")}</button></li>`
		)
		.join("");
	const purchases = d.purchases
		.map(
			(p) => `<tr><td><a href="/app/sales-invoice/${encodeURIComponent(p.name)}">${esc(p.name)}</a></td><td>${frappe.datetime.str_to_user(p.posting_date)}</td>
				<td>${esc(p.loyalty_store || "")}</td><td>${(p.items || []).map((i) => `${esc(i.item_name)} × ${i.qty}`).join("<br>")}</td>
				<td class="text-right">${format_currency(p.grand_total, frappe.defaults.get_default("currency"), 0)}</td></tr>`
		)
		.join("");
	const comms = d.communications
		.map(
			(c) => `<tr><td>${frappe.datetime.str_to_user(c.sent_on)}</td><td>${esc(c.channel)}</td>
				<td>${c.campaign ? `<a href="/app/loyalty-campaign/${encodeURIComponent(c.campaign)}">${esc(c.campaign)}</a>` : __("One-to-one")}</td>
				<td>${esc(c.subject || "")} ${esc((c.message || "").slice(0, 120))}</td><td>${esc(c.status)}</td></tr>`
		)
		.join("");
	frm.fields_dict.profile360_html.$wrapper.html(`
		${d.dry_run ? `<div class="rl-banner">${__("Dry run: SMS and email are logged, not delivered.")}</div>` : ""}
		<div class="rl-facts mb-3">
			<div><span>${__("Mobile")}</span><b>${esc(info.mobile_no || "")}</b></div>
			<div><span>${__("Email")}</span><b>${esc(info.email || "")}</b></div>
			<div><span>${__("Consent")}</span><b>${d.consent.sms ? "SMS " : ""}${d.consent.email ? "Email" : ""}${!d.consent.sms && !d.consent.email ? __("None") : ""}</b></div>
			<div><span>${__("Home store")}</span><b>${esc(info.home_store || "")}</b></div>
		</div>
		<div class="mb-3">
			<button class="btn btn-sm btn-default rl-msg" data-channel="SMS">${__("Send SMS")}</button>
			<button class="btn btn-sm btn-default rl-msg" data-channel="Email">${__("Send Email")}</button>
		</div>
		<h6>${__("Interest by category")} <span class="text-muted small">(${__("last {0} days", [d.lookback_days])})</span></h6>
		<table class="table table-bordered rl-table"><thead><tr><th>${__("Category")}</th><th class="text-right">${__("Member share")}</th><th class="text-right">${__("Everyone")}</th><th>${__("Interest")}</th></tr></thead>
		<tbody>${interest || `<tr><td colspan="4" class="text-muted">${__("No purchases yet")}</td></tr>`}</tbody></table>
		${tips ? `<h6 class="mt-3">${__("Suggested promotions for low-interest categories")}</h6><ul class="list-unstyled">${tips}</ul>` : ""}
		<h6 class="mt-4">${__("Purchase history")}</h6>
		<table class="table table-bordered rl-table"><thead><tr><th>${__("Invoice")}</th><th>${__("Date")}</th><th>${__("Store")}</th><th>${__("Items")}</th><th class="text-right">${__("Total")}</th></tr></thead>
		<tbody>${purchases || `<tr><td colspan="5" class="text-muted">${__("No purchases yet")}</td></tr>`}</tbody></table>
		<h6 class="mt-4">${__("Communication history")}</h6>
		<table class="table table-bordered rl-table"><thead><tr><th>${__("Sent")}</th><th>${__("Channel")}</th><th>${__("Campaign")}</th><th>${__("Message")}</th><th>${__("Status")}</th></tr></thead>
		<tbody>${comms || `<tr><td colspan="5" class="text-muted">${__("No messages yet")}</td></tr>`}</tbody></table>`);
	const $w = frm.fields_dict.profile360_html.$wrapper;
	$w.find(".rl-msg").on("click", (e) => send_message(frm, $(e.currentTarget).data("channel"), "", d.dry_run));
	$w.find(".rl-offer").on("click", (e) => {
		const $b = $(e.currentTarget);
		send_message(frm, $b.data("channel"), d.suggestions[$b.data("i")].message, d.dry_run);
	});
}
