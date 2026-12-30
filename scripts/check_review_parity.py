#!/usr/bin/env python3
"""Read-only financial parity: public Review snapshot vs unsent email calculators.

Compares public/data/business_review.json with gather_review and gather_period.
Does not send mail, write reports, refresh POS data, or print money amounts.
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "scripts"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

from daily_review_data import file_is_fresh, gather_review  # noqa: E402
from period_review_data import (  # noqa: E402
    KINDS,
    gather_period,
    iter_periods,
    load_context,
    ly_bounds,
    period_bounds,
)
from publish_business_review import validate  # noqa: E402


DATA_DIR = ROOT / "public" / "data"
SNAPSHOT_PATH = DATA_DIR / "business_review.json"


def cents(value: float) -> int:
    return round(float(value) * 100)


def _read_json(path: Path):
    with path.open(encoding="utf-8") as handle:
        return json.load(handle)


def _iso(day: date) -> str:
    return day.isoformat()


def _in_range(day: date, first: date, last: date) -> bool:
    return first <= day <= last


def sample_days(first: date, last: date, closed: list[str], labor_days: list[str]) -> list[date]:
    """Deterministic real dates, including calendar and coverage boundaries."""
    wanted: list[date] = [
        first,
        last,
        last - timedelta(days=1),
        date(2023, 12, 31),
        date(2024, 1, 1),
        date(2024, 2, 28),
        date(2024, 2, 29),
        date(2024, 3, 1),
        date(2024, 12, 31),
        date(2025, 1, 1),
        date(2025, 12, 18),
        date(2025, 12, 19),
        date(2025, 12, 31),
        date(2026, 1, 1),
        date(2026, 3, 31),
        date(2026, 4, 1),
        date(2026, 6, 30),
        date(2026, 7, 1),
        date(2026, 9, 30),
        date(2026, 10, 1),
        date(2026, 11, 30),
        date(2026, 12, 1),
        date(2026, 12, 13),
        date(2026, 12, 14),
        date(2026, 7, 4),
        date(2025, 7, 4),
    ]
    if closed:
        wanted.append(date.fromisoformat(closed[0]))
        wanted.append(date.fromisoformat(closed[-1]))
    if labor_days:
        start_labor = date.fromisoformat(labor_days[0])
        wanted.append(start_labor)
        wanted.append(start_labor - timedelta(days=1))
    seen = []
    for day in wanted:
        if _in_range(day, first, last) and day not in seen:
            seen.append(day)
    return seen


def sample_periods(first: date, last: date) -> list[tuple[str, date, date, str]]:
    """Completed email periods: first, latest, and calendar-boundary spans."""
    chosen: list[tuple[str, date, date, str]] = []

    def add(kind: str, start: date, end: date, label: str) -> None:
        if start < first or end > last or start > end:
            return
        item = (kind, start, end, label)
        if item not in chosen:
            chosen.append(item)

    for kind in KINDS:
        completed = list(iter_periods(kind, first, last))
        if not completed:
            continue
        add(kind, *completed[0])
        add(kind, *completed[-1])
        latest = period_bounds(kind, last)
        add(kind, *latest)

    # Cross-year and cross-month weeks, leap February, quarter and year ends.
    extras = [
        ("week", date(2023, 1, 2), date(2023, 1, 8), "2023-W01"),
        ("week", date(2023, 12, 25), date(2023, 12, 31), "2023-W52"),
        ("week", date(2024, 1, 1), date(2024, 1, 7), "2024-W01"),
        ("week", date(2024, 12, 30), date(2025, 1, 5), "2025-W01"),
        ("week", date(2025, 12, 29), date(2026, 1, 4), "2026-W01"),
        ("week", date(2026, 11, 30), date(2026, 12, 6), "2026-W49"),
        ("month", date(2024, 2, 1), date(2024, 2, 29), "2024-02"),
        ("month", date(2025, 12, 1), date(2025, 12, 31), "2025-12"),
        ("month", date(2026, 1, 1), date(2026, 1, 31), "2026-01"),
        ("quarter", date(2023, 4, 1), date(2023, 6, 30), "2023-Q2"),
        ("quarter", date(2025, 10, 1), date(2025, 12, 31), "2025-Q4"),
        ("quarter", date(2026, 1, 1), date(2026, 3, 31), "2026-Q1"),
        ("year", date(2024, 1, 1), date(2024, 12, 31), "2024"),
        ("year", date(2023, 1, 1), date(2023, 12, 31), "2023"),
    ]
    for item in extras:
        add(*item)
    return chosen


def rollup(days: dict, start: date, end: date) -> dict:
    groups: dict[str, int] = {}
    net = prize = deductions = labor = 0
    hours = 0.0
    covered = 0
    hours_ok = True
    day = start
    while day <= end:
        row = days[_iso(day)]
        net += row["net"]
        prize += row["prize"]
        deductions += row["deductions"]
        for name, value in row["groups"].items():
            groups[name] = groups.get(name, 0) + value
        if row["labor"] is not None:
            labor += row["labor"]
            covered += 1
            if row["hours"] is None:
                hours_ok = False
            else:
                hours += float(row["hours"])
        day += timedelta(days=1)
    return {
        "net": net,
        "groups": groups,
        "prize": prize,
        "deductions": deductions,
        "labor": labor if covered else None,
        "hours": hours if covered and hours_ok else None,
        "covered": covered,
        "days": (end - start).days + 1,
    }


class Report:
    def __init__(self) -> None:
        self.checks = 0
        self.failures: list[str] = []
        self.notes: list[str] = []

    def ok(self) -> None:
        self.checks += 1

    def fail(self, message: str) -> None:
        self.checks += 1
        self.failures.append(message)

    def expect(self, condition: bool, message: str) -> None:
        if condition:
            self.ok()
        else:
            self.fail(message)

    def note(self, message: str) -> None:
        if message not in self.notes:
            self.notes.append(message)


def check_freshness(report: Report, review: dict, summary: dict, labor: dict) -> None:
    report.expect(review.get("generated") == summary.get("generatedAt"),
                  "freshness snapshot generated != summary generatedAt")
    report.expect(review.get("start") == (summary.get("dateRange") or [None, None])[0],
                  "freshness snapshot start != summary dateRange start")
    report.expect(review.get("through") == (summary.get("dateRange") or [None, None])[1],
                  "freshness snapshot through != summary dateRange end")
    through = date.fromisoformat(review["through"])
    report.expect(file_is_fresh(summary.get("generatedAt"), through),
                  "freshness POS summary is not fresh for snapshot through")
    labor_through = review.get("laborThrough")
    labor_generated = labor.get("generatedAt")
    labor_days = labor.get("days") or {}
    if labor_through:
        report.expect(file_is_fresh(labor_generated, date.fromisoformat(labor_through)),
                      "freshness labor file is not fresh for laborThrough")
        report.expect(labor_through in labor_days,
                      "freshness laborThrough missing from labor.json days")
        report.expect(labor_through <= review["through"],
                      "freshness laborThrough is after snapshot through")
    else:
        report.note("laborThrough is null; snapshot has no usable labor day")
    extra_labor = sorted(day for day in labor_days if day > review["through"])
    if extra_labor:
        report.note(
            f"labor.json has {len(extra_labor)} day(s) after snapshot through; "
            "those days are outside the public snapshot"
        )
    labor_keys = sorted(labor_days)
    if labor_keys:
        report.note(
            f"labor coverage in labor.json is {labor_keys[0]} to {labor_keys[-1]} "
            f"({len(labor_keys)} days)"
        )
    report.note(
        f"POS generated {summary.get('generatedAt')}; snapshot through {review['through']}; "
        f"labor generated {labor_generated}; laborThrough {labor_through}"
    )


def compare_day(report: Report, review: dict, day: date, data_dir: str) -> None:
    key = _iso(day)
    snap = review["days"][key]
    email = gather_review(day, data_dir)
    prefix = f"day {key}"
    report.expect(email.get("pos_generated_at") == review.get("generated"),
                  f"{prefix} email POS generated_at != snapshot generated")
    if email.get("net_sales") is None:
        report.fail(f"{prefix} email hid net sales")
        return
    report.expect(cents(email["net_sales"]) == snap["net"],
                  f"{prefix} net delta_cents {cents(email['net_sales']) - snap['net']}")
    email_groups = {row["label"]: cents(row["sales"]) for row in email.get("departments") or []}
    report.expect(email_groups == snap["groups"],
                  f"{prefix} department groups differ")
    if email.get("prize_fund") is None:
        report.fail(f"{prefix} email hid prize fund")
    else:
        report.expect(cents(email["prize_fund"]) == snap["prize"],
                      f"{prefix} prize delta_cents {cents(email['prize_fund']) - snap['prize']}")
    labor = email.get("labor") or {}
    if labor.get("available"):
        report.expect(snap["labor"] is not None,
                      f"{prefix} email labor available but snapshot labor is null")
        if snap["labor"] is not None:
            report.expect(cents(labor.get("cost") or 0) == snap["labor"],
                          f"{prefix} labor delta_cents {cents(labor.get('cost') or 0) - snap['labor']}")
        email_hours = labor.get("hours")
        if snap["hours"] is None:
            report.expect(email_hours in (None, 0, 0.0),
                          f"{prefix} snapshot hours null but email hours present")
        else:
            report.expect(email_hours is not None and abs(float(email_hours) - float(snap["hours"])) < 1e-9,
                          f"{prefix} labor hours differ")
    else:
        report.expect(snap["labor"] is None,
                      f"{prefix} email labor unavailable but snapshot labor is present")
        report.expect(snap["hours"] is None,
                      f"{prefix} email labor unavailable but snapshot hours are present")

    running = email.get("running") or {}
    spans = {
        "wtd": (day - timedelta(days=day.weekday()), day),
        "mtd": (day.replace(day=1), day),
        "ytd": (date(day.year, 1, 1), day),
    }
    first = date.fromisoformat(review["start"])
    for name, (start, end) in spans.items():
        block = running.get(name)
        if not block or start < first:
            continue
        rolled = rollup(review["days"], start, end)
        report.expect(cents(block["sales"]) == rolled["net"],
                      f"{prefix} {name} net delta_cents {cents(block['sales']) - rolled['net']}")


def compare_period(report: Report, review: dict, kind: str, start: date, end: date,
                   label: str, context: dict) -> None:
    email = gather_period(kind, start, end, context=context)
    prefix = f"{kind} {label} { _iso(start)}..{_iso(end)}"
    report.expect(email.get("pos_generated_at") == review.get("generated"),
                  f"{prefix} email POS generated_at != snapshot generated")
    report.expect(email.get("start") == _iso(start) and email.get("end") == _iso(end),
                  f"{prefix} email bounds differ from requested period")
    ly_start, ly_end = ly_bounds(kind, start, end)
    report.expect(email.get("ly_start") == _iso(ly_start) and email.get("ly_end") == _iso(ly_end),
                  f"{prefix} email last-year bounds differ from ly_bounds")
    if email.get("net_sales") is None:
        report.fail(f"{prefix} email hid net sales")
        return
    rolled = rollup(review["days"], start, end)
    report.expect(cents(email["net_sales"]) == rolled["net"],
                  f"{prefix} net delta_cents {cents(email['net_sales']) - rolled['net']}")
    email_groups = {row["label"]: cents(row["sales"]) for row in email.get("departments") or []}
    report.expect(email_groups == rolled["groups"],
                  f"{prefix} department groups differ")
    if email.get("prize_fund") is None:
        report.fail(f"{prefix} email hid prize fund")
    else:
        report.expect(cents(email["prize_fund"]) == rolled["prize"],
                      f"{prefix} prize delta_cents {cents(email['prize_fund']) - rolled['prize']}")
    labor = email.get("labor") or {}
    if labor.get("available"):
        report.expect(rolled["labor"] is not None,
                      f"{prefix} email labor available but snapshot labor rollup is empty")
        if rolled["labor"] is not None:
            report.expect(cents(labor.get("cost") or 0) == rolled["labor"],
                          f"{prefix} labor delta_cents {cents(labor.get('cost') or 0) - rolled['labor']}")
        report.expect(int(labor.get("days_with_labor") or 0) == rolled["covered"],
                      f"{prefix} labor day coverage email {labor.get('days_with_labor')} "
                      f"snapshot {rolled['covered']}")
        if rolled["hours"] is None:
            report.note(f"{prefix} snapshot hours incomplete across labor days")
        elif labor.get("hours") is not None:
            report.expect(abs(float(labor["hours"]) - float(rolled["hours"])) < 1e-6,
                          f"{prefix} labor hours differ")
        if rolled["covered"] < rolled["days"]:
            report.note(
                f"{prefix} labor covers {rolled['covered']} of {rolled['days']} days"
            )
    else:
        report.expect(rolled["covered"] == 0,
                      f"{prefix} email labor unavailable but snapshot has "
                      f"{rolled['covered']} labor day(s)")


def run(data_dir: Path = DATA_DIR) -> Report:
    report = Report()
    snapshot_path = data_dir / "business_review.json"
    review = _read_json(snapshot_path)
    summary = _read_json(data_dir / "summary.json")
    labor = _read_json(data_dir / "labor.json") if (data_dir / "labor.json").is_file() else {}
    try:
        validate(review)
        report.ok()
    except ValueError:
        report.fail("snapshot failed public Review v1 validate")
        return report

    first = date.fromisoformat(review["start"])
    last = date.fromisoformat(review["through"])
    expected_days = (last - first).days + 1
    report.expect(len(review["days"]) == expected_days, "snapshot day count != inclusive date span")
    for key, row in review["days"].items():
        if sum(row["groups"].values()) != row["net"]:
            report.fail(f"snapshot {key} groups do not sum to net")
            break
    else:
        report.ok()

    check_freshness(report, review, summary, labor)

    closed = [key for key, row in review["days"].items() if row["net"] == 0 and row["prize"] == 0]
    labor_present = [key for key, row in review["days"].items() if row["labor"] is not None]
    days = sample_days(first, last, closed, labor_present)
    periods = sample_periods(first, last)
    report.note(f"checked {len(days)} days and {len(periods)} completed periods")

    data_dir_s = str(data_dir)
    for day in days:
        compare_day(report, review, day, data_dir_s)

    context = load_context(data_dir_s)
    for kind, start, end, label in periods:
        compare_period(report, review, kind, start, end, label, context)
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=DATA_DIR)
    args = parser.parse_args()
    report = run(args.data_dir)
    print(f"parity checks {report.checks}; failures {len(report.failures)}")
    for line in report.notes:
        print(f"note: {line}")
    for line in report.failures:
        print(f"FAIL {line}")
    if report.failures:
        print("result: mismatch")
        return 1
    print("result: match")
    return 0


if __name__ == "__main__":
    sys.exit(main())
