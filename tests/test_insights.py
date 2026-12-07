import unittest
from datetime import date

from reckon_loyalty.services import insights as i

OVERALL = [
    {"category": "Grocery", "revenue": 500},
    {"category": "Beauty", "revenue": 300},
    {"category": "Toys", "revenue": 200},
]


class PeriodTests(unittest.TestCase):
    today = date(2026, 12, 7)

    def test_named_periods(self):
        self.assertEqual(i.resolve_period("last_1_year", self.today)[0], date(2025, 12, 8))
        self.assertEqual(i.resolve_period("last_1_month", self.today), (date(2026, 11, 8), self.today))
        self.assertEqual(i.resolve_period("this_month", self.today)[0], date(2026, 12, 1))
        self.assertEqual(i.resolve_period("this_year", self.today)[0], date(2026, 1, 1))

    def test_custom_range_is_ordered(self):
        start, end = i.resolve_period("custom", self.today, date(2026, 5, 1), date(2026, 2, 1))
        self.assertEqual((start, end), (date(2026, 2, 1), date(2026, 5, 1)))

    def test_unknown_period(self):
        with self.assertRaises(ValueError):
            i.resolve_period("forever", self.today)


class InterestTests(unittest.TestCase):
    def test_levels(self):
        mine = [{"category": "Grocery", "revenue": 900, "orders": 3}, {"category": "Beauty", "revenue": 100, "orders": 1}]
        by_cat = {row["category"]: row for row in i.member_interest(mine, OVERALL)}
        self.assertEqual(by_cat["Grocery"]["level"], "High")
        self.assertEqual(by_cat["Beauty"]["level"], "Low")
        self.assertEqual(by_cat["Toys"]["level"], "Low")
        self.assertEqual(by_cat["Toys"]["share"], 0)

    def test_high_needs_repeat_purchase(self):
        mine = [{"category": "Grocery", "revenue": 900, "orders": 1}]
        self.assertEqual(i.member_interest(mine, OVERALL)[0]["level"], "Normal")

    def test_no_history_means_everything_low(self):
        levels = {row["level"] for row in i.member_interest([], OVERALL)}
        self.assertEqual(levels, {"Low"})

    def test_promotions_target_low_interest_and_rank_by_overall_share(self):
        mine = [{"category": "Grocery", "revenue": 900, "orders": 3}]
        tips = i.suggest_promotions(i.member_interest(mine, OVERALL), base_percent=10)
        self.assertEqual([t["category"] for t in tips], ["Beauty", "Toys"])
        self.assertEqual(tips[0]["discount_percent"], 15)  # never bought: 1.5x the base

    def test_discount_cap(self):
        self.assertEqual(i.discount_for(0, 30), 25)
        self.assertEqual(i.discount_for(5, 10), 10)

    def test_overall_interest(self):
        rows = [
            {"category": "A", "revenue": 800, "buyers": 60, "members": 100, "recent": 500, "previous": 300},
            {"category": "B", "revenue": 50, "buyers": 4, "members": 100, "recent": 10, "previous": 40},
        ]
        by_cat = {row["category"]: row for row in i.overall_interest(rows)}
        self.assertEqual(by_cat["A"]["level"], "High")
        self.assertEqual(by_cat["B"]["level"], "Low")
        self.assertEqual(by_cat["B"]["trend"], -75.0)
        promos = i.overall_promotions(list(by_cat.values()))
        self.assertEqual([p["category"] for p in promos], ["B"])

    def test_offer_text(self):
        self.assertIn("15% off Toys", i.offer_text("Sailor", "Ayesha", "Toys", 15))


class DeliveryTests(unittest.TestCase):
    def test_never_live_in_tests_or_demo(self):
        self.assertEqual(i.delivery_mode(False, True, in_test=True), "dry_run")
        self.assertEqual(i.delivery_mode(True, True), "dry_run")
        self.assertEqual(i.delivery_mode(False, True, force_dry_run=True), "dry_run")

    def test_live_only_when_everything_allows(self):
        self.assertEqual(i.delivery_mode(False, True), "live")

    def test_channel_off_wins(self):
        self.assertEqual(i.delivery_mode(False, False), "off")
        self.assertEqual(i.delivery_mode(True, False), "off")


class TenantTests(unittest.TestCase):
    def test_company_allowed(self):
        self.assertTrue(i.company_allowed("A", None))
        self.assertTrue(i.company_allowed("A", [{"doc": "A"}]))
        self.assertFalse(i.company_allowed("B", [{"doc": "A"}]))


if __name__ == "__main__":
    unittest.main()


class ListHelperTests(unittest.TestCase):
    def test_sort_whitelist(self):
        self.assertEqual(i.safe_sort("spend"), "m.lifetime_spend desc")
        self.assertEqual(i.safe_sort("1; drop table x"), i.SORTS["recent"])

    def test_like_term_escapes_wildcards(self):
        self.assertEqual(i.like_term("50%_a"), "%50\%\_a%")

    def test_initials(self):
        self.assertEqual(i.initials("Emma Carter Jones"), "EC")
        self.assertEqual(i.initials(""), "?")
