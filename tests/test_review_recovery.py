"""Exercise refresh control flow without running ETL, Git or a real generator."""

import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from scripts import publish_business_review as publisher
from scripts import refresh_dashboard as refresh


ROOT = Path(__file__).resolve().parents[1]


def snapshot(end, generated):
    day = {"net": 100, "groups": {"Cafe": 100}, "prize": 0,
           "deductions": 0, "labor": None, "hours": None}
    return {
        "version": 1, "start": "2026-12-01", "through": f"2026-12-{end:02}",
        "generated": generated, "labels": {"Food": "Cafe"}, "pace": None,
        "laborSource": "unavailable", "laborThrough": None,
        "days": {f"2026-12-{n:02}": day for n in range(1, end + 1)},
    }


class RecoveryTests(unittest.TestCase):
    def test_refresh_then_recovery(self):
        for fault in ("missing", "stale", "old_timestamp", "gap", "corrupt", "timeout"):
            with self.subTest(fault=fault), TemporaryDirectory(dir=ROOT) as folder:
                self.rehearse(Path(folder), fault)

    def rehearse(self, root, fault):
        data = root / "public" / "data"
        data.mkdir(parents=True)
        dest = data / "business_review.json"
        previous = snapshot(1, "2026-12-02T06:00:00Z")
        original = json.dumps(previous).encode()
        dest.write_bytes(original)
        current = snapshot(3, "2026-12-04T06:00:00Z")
        summary = json.dumps({"dateRange": [current["start"], current["through"]],
                              "generatedAt": current["generated"]}).encode()
        (data / "summary.json").write_bytes(summary)
        real_publish, real_replace = publisher.publish, Path.replace

        def replace(path, target):
            self.assertEqual(target, dest)
            self.assertEqual(path.parent.parent, root / "logs")
            calls.append("replace")
            return real_replace(path, target)

        def fake_run(argv, **kwargs):
            self.assertEqual(kwargs["cwd"], root)
            if argv[0] == "git":
                calls.append(tuple(argv))
                return subprocess.CompletedProcess(argv, 0, stdout=" M public/data/summary.json")
            if argv == [sys.executable, str(root / "scripts" / "export_dashboards.py")]:
                calls.append("etl")
                return subprocess.CompletedProcess(argv, 0)
            self.assertEqual(argv[:-1], [sys.executable, "scripts/business_review.py", "--output"])
            calls.append("generate")
            out = Path(argv[-1])
            self.assertEqual(out.parent.parent, root / "logs")
            if case == "missing":
                return subprocess.CompletedProcess(argv, 0)
            candidate = json.loads(json.dumps(current))
            if case == "stale":
                candidate = dict(previous, generated=current["generated"])
            if case == "old_timestamp":
                candidate["generated"] = "2026-12-04T05:59:00Z"
            if case == "gap":
                del candidate["days"]["2026-12-02"]
            out.write_text("{" if case == "corrupt" else json.dumps(candidate), encoding="utf-8")
            if case == "timeout":
                raise subprocess.TimeoutExpired(argv, kwargs["timeout"])
            return subprocess.CompletedProcess(argv, 0)

        def validate_pos():
            calls.append("validate")
            return current["through"]

        with (patch.object(refresh, "_ROOT", root), patch.object(refresh, "DATA_DIR", str(data)),
              patch.object(refresh, "validate", validate_pos),
              patch.object(publisher, "publish", lambda: real_publish(root)),
              patch.object(subprocess, "run", fake_run), patch.object(Path, "replace", replace),
              patch.object(sys, "argv", ["refresh_dashboard.py"])):
            for case in (fault, "healthy"):
                calls = []
                refresh.main()
                self.assertEqual(calls, [
                    "etl", "validate", "generate",
                    *(["replace"] if case == "healthy" else []),
                    ("git", "status", "--porcelain", "--", "public/data"),
                    ("git", "add", "--", "public/data"),
                    ("git", "commit", "-m", "Refresh dashboard data through 2026-12-03"),
                ])
                self.assertEqual((data / "summary.json").read_bytes(), summary)
                self.assertEqual(list((root / "logs").iterdir()), [])
                if case == "healthy":
                    self.assertEqual(json.loads(dest.read_bytes()), current)
                else:
                    self.assertEqual(dest.read_bytes(), original)
