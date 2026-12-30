"""Publish only complete, public Review v1 snapshots; callers treat failure as optional."""

import json
import math
from datetime import date, datetime
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory


ROOT = Path(__file__).resolve().parents[1]
TIMEOUT_SECONDS = 120
PERIODS = {"week", "month", "quarter", "year"}
FINDING_CODES = {"labor_unavailable", "labor_estimated", "labor_high",
                 "department_drop", "slow_decline", "refunds_high"}
PUBLIC_GROUPS = {"Cafe", "Bar", "Bowling", "Parties", "Leagues", "Other"}
HOLIDAY_NAMES = {
    "Christmas Day", "Christmas Day (observed)", "Columbus Day",
    "Independence Day", "Independence Day (observed)",
    "Juneteenth National Independence Day",
    "Juneteenth National Independence Day (observed)",
    "Labor Day", "Martin Luther King Jr. Day", "Memorial Day",
    "New Year's Day", "New Year's Day (observed)", "Thanksgiving Day",
    "Veterans Day", "Veterans Day (observed)", "Washington's Birthday",
}
INSIGHT_CODES = {
    "streak", "reversal", "record", "weekday_count", "holiday", "mix",
    "weekday_pattern", "shape", "busy_day", "quiet_day", "closed",
    "momentum", "traffic_food",
}
# Public department names are a closed vocabulary, not arbitrary POS strings.
PUBLIC_LABELS = {
    "Food": "Cafe", "Bar": "Bar", "Bowling": "Bowling", "Parties": "Parties",
    "League Fees": "Leagues", "League Lineage": "Leagues", "Arcade": "Other",
    "Vending Machines": "Other", "General Income": "Other",
}


def _number(value):
    return type(value) in (int, float) and math.isfinite(value)


def _date(value):
    return isinstance(value, str) and date.fromisoformat(value).isoformat() == value


def _require(condition):
    if not condition:
        raise ValueError("invalid public review")


def _validate_supplements(review):
    thresholds = review.get("thresholds", {})
    _require(isinstance(thresholds, dict) and thresholds.keys() <= PERIODS | {"day"})
    for limits in thresholds.values():
        fields = {"deptDropPct", "deptDropMinLyCents", "refundsCents", "laborPctHigh"}
        _require(isinstance(limits, dict) and limits.keys() == fields)
        _require(all(_number(value) for value in limits.values()))

    findings = review.get("findings", {})
    _require(isinstance(findings, dict) and findings.keys() <= PERIODS)
    for finding in findings.values():
        _require(isinstance(finding, dict) and finding.keys() == {"period", "comparison", "codes"})
        for key in ("period", "comparison"):
            span = finding[key]
            _require(isinstance(span, list) and len(span) == 2 and all(map(_date, span)))
            _require(span[0] <= span[1])
        codes = finding["codes"]
        _require(isinstance(codes, list) and all(isinstance(c, str) and c in FINDING_CODES for c in codes))

    insights = review.get("insights", {})
    _require(isinstance(insights, dict) and insights.keys() <= PERIODS)
    for insight in insights.values():
        _require(isinstance(insight, dict) and insight.keys() == {"period", "comparison", "coverage", "facts"})
        _require(insight["coverage"] in ("complete", "partial"))
        for key in ("period", "comparison"):
            span = insight[key]
            _require(isinstance(span, list) and len(span) == 2 and all(map(_date, span)))
            _require(span[0] <= span[1])
        facts = insight["facts"]
        _require(isinstance(facts, list) and len(facts) <= 8)
        for fact in facts:
            _validate_fact(fact)


def _group(value):
    return value is None or value in PUBLIC_GROUPS


def _holidays(value):
    return isinstance(value, list) and all(isinstance(name, str) and name in HOLIDAY_NAMES for name in value)


def _validate_fact(fact):
    _require(isinstance(fact, dict) and isinstance(fact.get("code"), str) and fact["code"] in INSIGHT_CODES)
    code = fact["code"]
    if code == "streak":
        _require(fact.keys() == {"code", "count", "direction", "group"})
        _require(type(fact["count"]) is int and fact["count"] >= 2)
        _require(fact["direction"] in ("up", "down") and _group(fact["group"]))
    elif code == "reversal":
        _require(fact.keys() == {"code", "count", "group"})
        _require(type(fact["count"]) is int and fact["count"] >= 3 and _group(fact["group"]))
    elif code == "record":
        _require(fact.keys() == {"code", "scope", "since"})
        _require(fact["scope"] in ("all", "slot", "since"))
        _require(fact["since"] is None or _date(fact["since"]))
    elif code == "weekday_count":
        _require(fact.keys() == {"code", "weekday", "now", "then", "averageCents"})
        _require(type(fact["weekday"]) is int and 0 <= fact["weekday"] <= 6)
        _require(type(fact["now"]) is int and type(fact["then"]) is int and fact["now"] >= 0 and fact["then"] >= 0)
        _require(fact["now"] != fact["then"] and type(fact["averageCents"]) is int and fact["averageCents"] >= 0)
    elif code == "holiday":
        _require(fact.keys() == {"code", "now", "then"} and _holidays(fact["now"]) and _holidays(fact["then"]))
    elif code == "mix":
        _require(fact.keys() == {"code", "group", "share", "shareThen"})
        _require(fact["group"] in PUBLIC_GROUPS and _number(fact["share"]) and _number(fact["shareThen"]))
    elif code == "weekday_pattern":
        _require(fact.keys() == {"code", "weekday", "down", "weeks"})
        _require(type(fact["weekday"]) is int and 0 <= fact["weekday"] <= 6)
        _require(type(fact["weeks"]) is int and fact["weeks"] >= 3)
        _require(type(fact["down"]) is int and 0 <= fact["down"] <= fact["weeks"])
    elif code == "shape":
        _require(fact.keys() == {"code", "changePct"} and _number(fact["changePct"]))
    elif code in ("busy_day", "quiet_day"):
        _require(fact.keys() == {"code", "date", "weekday", "salesCents"})
        _require(_date(fact["date"]) and type(fact["weekday"]) is int and 0 <= fact["weekday"] <= 6)
        _require(type(fact["salesCents"]) is int)
    elif code == "closed":
        _require(fact.keys() == {"code", "now", "then"})
        _require(type(fact["now"]) is int and type(fact["then"]) is int)
        _require(fact["now"] >= 0 and fact["then"] >= 0 and fact["now"] != fact["then"])
    elif code == "momentum":
        _require(fact.keys() == {"code", "first", "mid", "last"})
        _require(all(_number(fact[k]) for k in ("first", "mid", "last")))
    elif code == "traffic_food":
        _require(fact.keys() == {"code", "gamesNow", "gamesThen", "foodNow", "foodThen"})
        _require(_number(fact["gamesNow"]) and _number(fact["gamesThen"]))
        _require(fact["gamesNow"] >= 0 and fact["gamesThen"] >= 0)
        _require(type(fact["foodNow"]) is int and type(fact["foodThen"]) is int)


def validate(review):
    """Allow only the public fields in app/lib/review.ts and aggregate supplements."""
    required = {"version", "through", "start", "generated", "days", "labels",
                "laborSource", "laborThrough", "pace"}
    optional = {"adjustments", "thresholds", "findings", "insights"}
    _require(isinstance(review, dict) and required <= review.keys() <= required | optional)
    _validate_supplements(review)
    _require(type(review["version"]) is int and review["version"] == 1)
    _require(_date(review["start"]) and _date(review["through"]) and review["start"] <= review["through"])
    _require(review["laborThrough"] is None or _date(review["laborThrough"]))
    _require(isinstance(review["generated"], str))
    datetime.fromisoformat(review["generated"].removesuffix("Z"))
    _require(review["laborSource"] in ("report", "estimated", "unavailable"))
    _require("adjustments" not in review or review["adjustments"] == "[Adjustments & Refunds]")

    labels = review["labels"]
    _require(isinstance(labels, dict) and bool(labels) and labels.keys() <= PUBLIC_LABELS.keys())
    _require(all(label == PUBLIC_LABELS[dept] for dept, label in labels.items()))
    group_names = set(labels.values())
    days = review["days"]
    _require(isinstance(days, dict) and review["through"] in days)
    # Every date, including closed days, has a row. Keys below are unique
    # canonical dates inside this range, so the count proves full coverage.
    span = date.fromisoformat(review["through"]) - date.fromisoformat(review["start"])
    _require(len(days) == span.days + 1)
    for stamp, day in days.items():
        _require(_date(stamp) and review["start"] <= stamp <= review["through"])
        _require(isinstance(day, dict) and day.keys() == {"net", "groups", "prize", "deductions", "labor", "hours"})
        _require(all(_number(day[k]) for k in ("net", "prize", "deductions")))
        _require(all(day[k] is None or _number(day[k]) for k in ("labor", "hours")))
        groups = day["groups"]
        _require(isinstance(groups, dict) and groups.keys() == group_names)
        _require(all(_number(v) for v in groups.values()))
        _require(sum(groups.values()) == day["net"])

    pace = review["pace"]
    if pace is not None:
        required_pace = {"month", "asOf", "events", "previous", "deposits", "previousDeposits"}
        optional_pace = {"payments", "previousPayments"}
        _require(isinstance(pace, dict) and required_pace <= pace.keys() <= required_pace | optional_pace)
        _require(isinstance(pace["month"], str) and _date(pace["month"] + "-01") and _date(pace["asOf"]))
        _require(_number(pace["events"]) and _number(pace["deposits"]))
        _require(all(pace[k] is None or _number(pace[k]) for k in ("previous", "previousDeposits")))
        if "payments" in pace:
            _require(_number(pace["payments"]) and pace["payments"] >= 0)
        if "previousPayments" in pace:
            _require(pace["previousPayments"] is None or (
                _number(pace["previousPayments"]) and pace["previousPayments"] >= 0))
            if pace.get("previous") is None:
                _require(pace["previousPayments"] is None)


def publish(root=ROOT, timeout=TIMEOUT_SECONDS):
    destination = root / "public" / "data" / "business_review.json"
    try:
        # /logs/* is ignored. Even a killed process or locked temp file must not
        # trip nightly's stray-file guard or get staged with public/data.
        logs = root / "logs"
        logs.mkdir(exist_ok=True)
        with TemporaryDirectory(dir=logs, prefix=".business-review-") as staging:
            candidate = Path(staging) / destination.name
            subprocess.run(
                [sys.executable, "scripts/business_review.py", "--output", str(candidate)],
                cwd=root, timeout=timeout, check=True,
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            review = json.loads(candidate.read_text(encoding="utf-8"))
            validate(review)
            # Bind the candidate to this POS export, including same-day reruns.
            summary = json.loads(destination.with_name("summary.json").read_text(encoding="utf-8"))
            _require(isinstance(summary, dict))
            _require(summary.get("dateRange") == [review["start"], review["through"]])
            _require(summary.get("generatedAt") == review["generated"])
            # Publish only the parsed fields, never unvalidated duplicate JSON keys.
            candidate.write_text(json.dumps(review, allow_nan=False, separators=(",", ":")) + "\n", encoding="utf-8")
            candidate.replace(destination)
        return True
    except (OSError, subprocess.SubprocessError, ValueError, OverflowError, RecursionError) as exc:
        print(f"WARN: business review unavailable ({type(exc).__name__}); continuing with previous data")
        return False


if __name__ == "__main__":
    sys.exit(0 if publish() else 1)
