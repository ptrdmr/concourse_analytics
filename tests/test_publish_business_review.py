import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from scripts.publish_business_review import publish, validate


class PublishTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory(dir=Path(__file__).resolve().parents[1])
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.script = self.root / "scripts" / "business_review.py"
        self.script.parent.mkdir()
        self.destination = self.root / "public" / "data" / "business_review.json"
        self.destination.parent.mkdir(parents=True)
        self.destination.write_bytes(b'{"previous":true}')
        self.summary = self.destination.with_name("summary.json")
        self.summary.write_text(json.dumps({
            "dateRange": ["2026-12-01", "2026-12-01"],
            "generatedAt": "2026-12-02T00:00:00Z",
        }), encoding="utf-8")
        self.day = {"net": 300, "groups": {"Cafe": 300}, "prize": 0,
                    "deductions": 0, "labor": None, "hours": None}
        self.review = {
            "version": 1, "start": "2026-12-01", "through": "2026-12-01",
            "generated": "2026-12-02T00:00:00Z", "days": {"2026-12-01": self.day},
            "labels": {"Food": "Cafe"}, "laborSource": "unavailable", "laborThrough": None,
            "pace": None,
            "thresholds": {"week": {"deptDropPct": 20, "deptDropMinLyCents": 10000,
                                    "refundsCents": 200000, "laborPctHigh": 35}},
            "findings": {"week": {"period": ["2026-11-23", "2026-11-29"],
                                  "comparison": ["2025-11-24", "2025-11-30"],
                                  "codes": ["labor_unavailable"]}},
        }

    def generator(self, content, after=""):
        self.script.write_text(
            "import sys\nfrom pathlib import Path\n"
            "assert sys.argv[1] == '--output'\n"
            "out = Path(sys.argv[2])\n"
            "assert out.is_absolute() and out.parent.parent == Path.cwd() / 'logs'\n"
            f"out.write_text({content!r}, encoding='utf-8')\n{after}\n",
            encoding="utf-8",
        )

    def assert_preserved(self, timeout=5):
        self.assertFalse(publish(self.root, timeout=timeout))
        self.assertEqual(self.destination.read_bytes(), b'{"previous":true}')
        self.assertEqual(list(self.root.rglob(".business-review-*")), [])

    def test_success(self):
        self.review["pace"] = {"month": "2026-12", "asOf": "2026-12-01", "events": 2,
                               "previous": None, "deposits": 100, "previousDeposits": None}
        self.generator(json.dumps(self.review))
        self.assertTrue(publish(self.root))
        self.assertEqual(json.loads(self.destination.read_bytes()), self.review)
        self.assertEqual(list(self.root.rglob(".business-review-*")), [])

    def test_reject_private_strings_and_unknown_codes(self):
        finding = self.review["findings"]["week"]
        for change in ({"titles": ["PRIVATE"]}, {"codes": ["tips_high"]}, {"codes": ["PRIVATE"]}):
            with self.assertRaises(ValueError):
                validate(dict(self.review, findings={"week": {**finding, **change}}))
        with self.assertRaises(ValueError):
            validate(dict(self.review, labels={"PRIVATE": "Cafe"}))
        self.review["thresholds"]["week"]["tipPctHigh"] = 50
        with self.assertRaises(ValueError):
            validate(self.review)

    def test_older_snapshot_without_insights_or_payment_counts(self):
        validate(self.review)
        self.review["pace"] = {"month": "2026-12", "asOf": "2026-12-01", "events": 2,
                               "previous": None, "deposits": 100, "previousDeposits": None}
        validate(self.review)

    def test_reject_insight_free_text_and_unknown_holidays(self):
        insight = {
            "period": ["2026-11-23", "2026-11-29"],
            "comparison": ["2025-11-24", "2025-11-30"],
            "coverage": "complete",
            "facts": [{"code": "holiday", "now": ["Labor Day"], "then": []}],
        }
        validate(dict(self.review, insights={"week": insight}))
        with self.assertRaises(ValueError):
            validate(dict(self.review, insights={"week": {**insight, "facts": [
                {"code": "holiday", "now": ["PRIVATE"], "then": []},
            ]}}))
        with self.assertRaises(ValueError):
            validate(dict(self.review, insights={"week": {**insight, "note": "Cafe did most of the lifting"}}))
        with self.assertRaises(ValueError):
            validate(dict(self.review, insights={"week": {**insight, "facts": [
                {"code": "mix", "group": "Cafe", "share": 20, "shareThen": 18, "sentence": "PRIVATE"},
            ]}}))

    def test_missing_generator_and_missing_output(self):
        self.assert_preserved()
        self.script.write_text("pass\n", encoding="utf-8")
        self.assert_preserved()

    def test_missing_or_invalid_pos_summary(self):
        self.generator(json.dumps(self.review))
        self.summary.unlink()
        self.assert_preserved()
        for content in ("{", "null", "{}", '{"generatedAt":"2026-12-02T00:00:00Z"}'):
            self.summary.write_text(content, encoding="utf-8")
            self.assert_preserved()

    def test_missing_interior_day(self):
        self.review["through"] = "2026-12-03"
        self.review["days"]["2026-12-03"] = self.day
        with self.assertRaises(ValueError):
            validate(self.review)

    def test_corrupt_or_wrong_contract(self):
        for content in ("{", "{}", json.dumps(dict(self.review, version=2)),
                        json.dumps(dict(self.review, employees=[]))):
            with self.subTest(content=content):
                self.generator(content)
                self.assert_preserved()

    def test_nested_private_fields(self):
        self.day["email"] = "private@example.invalid"
        self.generator(json.dumps(self.review))
        self.assert_preserved()

    def test_failed_exit_after_writing(self):
        self.generator(json.dumps(self.review), "sys.exit(1)")
        self.assert_preserved()

    def test_timeout(self):
        self.generator(json.dumps(self.review), "import time; time.sleep(10)")
        self.assert_preserved(timeout=0.3)
