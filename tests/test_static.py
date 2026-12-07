"""Checks that need no Frappe site: JSON validity and tenant-scoping guards in the SQL."""

import json
import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent / "reckon_loyalty"


class StaticTests(unittest.TestCase):
    def test_json_files_parse(self):
        files = list(ROOT.rglob("*.json"))
        self.assertTrue(files)
        for path in files:
            with self.subTest(path=path.name):
                json.loads(path.read_text(encoding="utf-8"))

    def test_report_files_exist(self):
        base = ROOT / "retail_loyalty" / "report" / "loyalty_sales_report"
        for suffix in ("py", "js", "json"):
            self.assertTrue((base / f"loyalty_sales_report.{suffix}").exists())

    def test_analysis_queries_are_company_scoped(self):
        for name in ("profile.py", "reports.py", "dashboard.py"):
            source = (ROOT / "services" / name).read_text(encoding="utf-8")
            for block in re.findall(r'"""\s*select.*?"""', source, flags=re.DOTALL | re.IGNORECASE):
                if ("tabSales Invoice" in block or "tabLoyalty Member" in block) and "{" not in block:
                    with self.subTest(file=name):
                        self.assertRegex(block, r"company")

    def test_endpoints_check_member_access(self):
        profile = (ROOT / "services" / "profile.py").read_text(encoding="utf-8")
        self.assertIn("check_member_access(doc)", profile)
        campaigns = (ROOT / "services" / "campaigns.py").read_text(encoding="utf-8")
        self.assertIn("check_member_access(doc)", campaigns)

    def test_campaign_delivery_goes_through_the_guard(self):
        source = (ROOT / "services" / "campaigns.py").read_text(encoding="utf-8")
        self.assertIn("delivery_mode(", source)
        self.assertIn("in_test=", source)
