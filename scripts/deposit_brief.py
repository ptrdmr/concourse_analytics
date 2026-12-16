#!/usr/bin/env python3
"""Build the private offline deposits brief (CSV + two-page HTML + local Canvas).

Reads `public/data/booking_snapshot.json` and queries `SyncJournal.dbo.TRNJournalLogs`
(read-only, WITH (NOLOCK)) to classify year+ open deposits into:
  - Should not be redeemed
  - Should be redeemed
  - Inconclusive

Outputs are written outside the repository (default: user home directory) so
customer names and transaction histories are never committed to GitHub.
"""
from __future__ import annotations

import argparse
import calendar
import csv
import json
import re
import sys
from collections import Counter, defaultdict
from datetime import date, datetime
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

SNAPSHOT_PATH = ROOT / "public/data/booking_snapshot.json"
CANVAS_PATH = (
    Path.home()
    / ".cursor/projects/c-repos-concourse-analytics/canvases/deposit-aging.canvas.tsx"
)

PRODUCT_HINTS = (
    "bowl",
    "lane",
    "shoe",
    "party",
    "game",
    "reservation",
    "supercharge",
    "pizza",
    "suite",
    "package",
    "time",
)
CATEGORY_ORDER = {
    "Should not be redeemed": 0,
    "Should be redeemed": 1,
    "Inconclusive": 2,
}


def shift(day: date, months: int) -> date:
    year, month = divmod(day.year * 12 + day.month - 1 + months, 12)
    return date(year, month + 1, min(day.day, calendar.monthrange(year, month + 1)[1]))


def usd(cents: int) -> str:
    return f"${cents / 100:,.2f}"


def money(value: float | str) -> str:
    return f"${float(value):,.2f}"


def indexed(snapshot: dict, key: str) -> dict[int, list]:
    out: dict[int, list] = defaultdict(list)
    for item in snapshot[key]:
        out[item["accountId"]].append(item)
    return out


def parse_event(name: str) -> date | None:
    match = re.match(r"^\s*(\d{1,2}/\d{1,2}/\d{4})\b", name or "")
    if not match:
        return None
    try:
        return datetime.strptime(match.group(1), "%m/%d/%Y").date()
    except ValueError:
        return None


def _normalize_journal_row(row: tuple) -> tuple:
    return (
        int(row[0]),
        str(row[1])[:10] if row[1] else None,
        row[2],
        int(row[3]) if row[3] is not None else None,
        float(row[4]) if row[4] is not None else None,
        int(row[5]) if row[5] is not None else None,
        bool(row[6]),
        bool(row[7]),
        float(row[8]) if row[8] is not None else None,
    )


def _fetch_journal_for_txns(db_mod, txn_ids: list[int]) -> list[tuple]:
    lines: list[tuple] = []
    for i in range(0, len(txn_ids), 400):
        batch = txn_ids[i : i + 400]
        placeholders = ",".join("?" for _ in batch)
        sql = (
            "SELECT TransactionID, TransactionFiscalDate, Name, ItemType, Total, "
            "TransactionType, IsDeleted, IsVoided, TransactionTotal "
            "FROM dbo.TRNJournalLogs WITH (NOLOCK) "
            f"WHERE TransactionID IN ({placeholders})"
        )
        lines.extend(_normalize_journal_row(r) for r in db_mod.fetch_all(sql, tuple(batch)))
    return lines


def _fetch_account_lines_for_names(db_mod, names: list[str]) -> list[tuple]:
    lines: list[tuple] = []
    for i in range(0, len(names), 80):
        batch = names[i : i + 80]
        placeholders = ",".join("?" for _ in batch)
        sql = (
            "SELECT TransactionID, TransactionFiscalDate, Name, ItemType, Total, "
            "TransactionType, IsDeleted, IsVoided, TransactionTotal "
            "FROM dbo.TRNJournalLogs WITH (NOLOCK) "
            f"WHERE ItemType = 1 AND Name IN ({placeholders})"
        )
        lines.extend(_normalize_journal_row(r) for r in db_mod.fetch_all(sql, tuple(batch)))
    return lines


def _analyze_txn(tid: int, lines: list[tuple]) -> dict:
    info = {
        "tid": tid,
        "products": [],
        "tenders": [],
        "deleted_neg": [],
        "live_neg": [],
        "live_prod": 0,
        "voided_prod": 0,
        "meriq": False,
        "cash_card": False,
        "lane_tender": False,
        "fiscal": None,
    }
    for _tid, fd, name, itype, total, _ttype, deleted, voided, _ttotal in lines:
        info["fiscal"] = info["fiscal"] or fd
        low = (name or "").lower()
        if itype == 1:
            if total is not None and total < 0:
                bucket = "deleted_neg" if deleted else "live_neg"
                info[bucket].append((name, total))
        elif itype == 7:
            if voided or deleted:
                info["voided_prod"] += 1
                info["products"].append((name, total, "voided" if voided else "deleted"))
            else:
                info["live_prod"] += 1
                info["products"].append((name, total, "live"))
        elif itype in (10, 11):
            info["tenders"].append((name, total, deleted, voided))
            if "meriq" in low:
                info["meriq"] = True
            if (
                any(k in low for k in ("cash", "visa", "master", "amex", "discover", "gift"))
                and not deleted
            ):
                info["cash_card"] = True
            if "lane reservation" in low and not deleted:
                info["lane_tender"] = True
    return info


def _has_bowling(txn_info: dict) -> bool:
    return any(
        any(hint in (prod[0] or "").lower() for hint in PRODUCT_HINTS)
        for prod in txn_info["products"]
    )


def _amount_matches(total: float, net_cents: int) -> bool:
    return abs(round(total * 100) + net_cents) < 2


def build_review_from_db(snapshot: dict, today: date) -> list[dict]:
    import db

    cutoff = shift(today, -12)
    ledger = indexed(snapshot, "ledger")

    candidates = []
    for account in snapshot["accounts"]:
        posts = sorted(ledger.get(account["id"], []), key=lambda x: x["at"])
        if not posts or account["collection"] == "League":
            continue
        net = sum(round(x["amount"] * 100) for x in posts)
        if net <= 0:
            continue
        name = account["name"] or ""
        event = parse_event(name)
        if not event or event > cutoff:
            continue
        candidates.append(
            {
                "id": account["id"],
                "name": name,
                "collection": account["collection"],
                "event": event.isoformat(),
                "first": posts[0]["at"][:10],
                "net": net,
                "txnIds": [x["txnId"] for x in posts],
                "posts": posts,
            }
        )

    dep_txns = sorted({t for c in candidates for t in c["txnIds"]})
    dep_lines = _fetch_journal_for_txns(db, dep_txns)
    name_lines = _fetch_account_lines_for_names(db, sorted({c["name"] for c in candidates}))
    related_txns = sorted({r[0] for r in name_lines} - set(dep_txns))
    rel_lines = _fetch_journal_for_txns(db, related_txns)

    by_txn: dict[int, list[tuple]] = defaultdict(list)
    by_name: dict[str, list[tuple]] = defaultdict(list)
    seen_txn_lines: dict[int, set[tuple]] = defaultdict(set)
    for row in dep_lines + name_lines + rel_lines:
        if row not in seen_txn_lines[row[0]]:
            seen_txn_lines[row[0]].add(row)
            by_txn[row[0]].append(row)
        if row[3] == 1:
            by_name[row[2]].append(row)

    rows_out: list[dict] = []
    for cand in candidates:
        name = cand["name"]
        net = cand["net"]
        amount = net / 100
        posts = cand["posts"]
        amounts = [round(p["amount"] * 100) for p in posts]
        restored = (
            amounts.count(net) >= 1
            and amounts.count(-net) >= 1
            and sum(amounts) == net
            and len(posts) > 1
        )
        meriq_txns = sorted(
            {
                tid
                for tid in {p["txnId"] for p in posts}
                if any(r[2] == "Meriq Online Deposit" for r in by_txn[tid])
            }
        )
        if not meriq_txns:
            meriq_txns = sorted({p["txnId"] for p in posts if p["amount"] > 0})

        meriq_set = set(meriq_txns)
        acct_lines = by_name.get(name, [])
        other_tids = sorted(
            {r[0] for r in acct_lines if r[0] not in meriq_set}
            | {p["txnId"] for p in posts if p["amount"] < 0 and p["txnId"] not in meriq_set}
        )
        others = [_analyze_txn(t, by_txn.get(t, [])) for t in other_tids]
        deps = [_analyze_txn(t, by_txn.get(t, [])) for t in meriq_txns]

        match_del = [
            o
            for o in others
            if any(n == name and _amount_matches(t, net) for n, t in o["deleted_neg"])
        ]
        match_live = [
            o
            for o in others
            if any(n == name and _amount_matches(t, net) for n, t in o["live_neg"])
        ]
        visit_strong = [
            o
            for o in others
            if o["live_prod"] or o["lane_tender"] or o["cash_card"] or o["voided_prod"]
        ]
        bowling = [o for o in others if _has_bowling(o)]

        reasons: list[str] = []
        if match_del and (
            bowling
            or any(
                o["lane_tender"] or o["cash_card"] or o["live_prod"] or o["voided_prod"]
                for o in match_del
            )
        ):
            cat = "Should not be redeemed"
            reasons.append("Staff put the deposit on a visit tab, then deleted that apply")
            if bowling:
                reasons.append("That visit had bowling or party items")
            if any(o["lane_tender"] for o in match_del):
                reasons.append("That visit used a Lane Reservation payment instead")
            if any(o["cash_card"] for o in match_del):
                reasons.append("That visit also shows cash or card")
        elif (match_live or restored) and (
            bowling
            or any(
                o["lane_tender"] or o["cash_card"] or o["live_prod"] or o["voided_prod"]
                for o in (match_live or others)
            )
        ):
            cat = "Should not be redeemed"
            reasons.append(
                "Sync shows the deposit was applied on a visit, then put back on the house account"
            )
            if bowling:
                reasons.append("That visit had bowling or party items")
        elif match_del or match_live:
            cat = "Inconclusive"
            reasons.append("A deposit apply was found, but the visit details are thin or missing")
        elif visit_strong:
            cat = "Inconclusive"
            reasons.append("Found a visit under this name, but no matching deposit apply amount")
        elif len(others) == 0:
            cat = "Should be redeemed"
            reasons.append(
                "Sync only shows the original Meriq deposit. No visit under this exact account name"
            )
        elif others:
            cat = "Inconclusive"
            reasons.append(
                "Extra account activity exists, but it is not a clear visit or matching apply"
            )
        else:
            cat = "Inconclusive"
            reasons.append("Not enough clear evidence in the journal")

        def describe(o: dict) -> str:
            bits = []
            if o["products"]:
                bits.append(
                    "items: " + ", ".join(f"{p[0]} ({p[2]})" for p in o["products"][:6])
                )
            if o["tenders"]:
                bits.append("payments: " + ", ".join(t[0] for t in o["tenders"][:6]))
            if o["deleted_neg"]:
                bits.append(
                    "deleted apply: "
                    + ", ".join(str(t) for n, t in o["deleted_neg"] if n == name)
                )
            if o["live_neg"]:
                bits.append(
                    "live apply: "
                    + ", ".join(str(t) for n, t in o["live_neg"] if n == name)
                )
            return f"Txn {o['tid']} on {o['fiscal']}: " + (
                "; ".join(bits) if bits else "no items/payments listed"
            )

        rows_out.append(
            {
                "Category": cat,
                "Account name": name,
                "Intended event date": cand["event"],
                "Open balance": f"{amount:.2f}",
                "Account ID": str(cand["id"]),
                "Collection": cand["collection"],
                "First deposit date": cand["first"],
                "Why we think this": "; ".join(reasons),
                "Deposit evidence": "; ".join(
                    f"Txn {o['tid']} on {o['fiscal']}: Meriq deposit" for o in deps
                )
                or "See ledger",
                "Visit / apply evidence": "; ".join(describe(o) for o in others)
                or "No other transactions under this account name",
            }
        )

    rows_out.sort(
        key=lambda r: (
            CATEGORY_ORDER[r["Category"]],
            r["Intended event date"],
            r["Account name"],
        )
    )
    return rows_out


def load_review_csv(path: Path) -> list[dict]:
    if not path.exists():
        raise SystemExit(f"Missing review sheet: {path}")
    with path.open(encoding="utf-8-sig", newline="") as handle:
        rows = list(csv.DictReader(handle))
    rows.sort(
        key=lambda r: (
            CATEGORY_ORDER[r["Category"]],
            r["Intended event date"],
            r["Account name"],
        )
    )
    return rows


def write_review_csvs(review: list[dict], out_dir: Path, today: date) -> tuple[Path, Path]:
    detail_path = out_dir / f"Deposits-year-plus-review-{today}.csv"
    summary_path = out_dir / f"Deposits-year-plus-summary-{today}.csv"

    if review:
        with detail_path.open("w", newline="", encoding="utf-8-sig") as handle:
            writer = csv.DictWriter(handle, fieldnames=list(review[0].keys()))
            writer.writeheader()
            writer.writerows(review)

    counts: Counter[str] = Counter()
    cents: Counter[str] = Counter()
    for row in review:
        cat = row["Category"]
        counts[cat] += 1
        cents[cat] += round(float(row["Open balance"]) * 100)

    cutoff = shift(today, -12)
    with summary_path.open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.writer(handle)
        writer.writerow(["Category", "Accounts", "Open balance USD", "What this means"])
        writer.writerow(
            [
                "Should not be redeemed",
                counts["Should not be redeemed"],
                round(cents["Should not be redeemed"] / 100, 2),
                "Guest looks like they already visited. Do not redeem this deposit again.",
            ]
        )
        writer.writerow(
            [
                "Should be redeemed",
                counts["Should be redeemed"],
                round(cents["Should be redeemed"] / 100, 2),
                "Sync only shows the original deposit. Treat as still unused in Sync. Guest may still have visited under another name.",
            ]
        )
        writer.writerow(
            [
                "Inconclusive",
                counts["Inconclusive"],
                round(cents["Inconclusive"] / 100, 2),
                "Some clues exist, but not enough to decide.",
            ]
        )
        writer.writerow(
            [
                "TOTAL year+ open",
                sum(counts.values()),
                round(sum(cents.values()) / 100, 2),
                f"Event date {cutoff} or earlier. Snapshot {today}.",
            ]
        )
        writer.writerow([])
        writer.writerow(["Notes"])
        writer.writerow([f"Year+ means the intended event date is at least 1 year before {today}."])
        writer.writerow(["This is a Sync research sheet, not a final accounting decision."])
        writer.writerow(
            [
                '"Should be redeemed" does NOT prove the guest never came. It only means Sync has no visit under that exact account name.'
            ]
        )

    return detail_path, summary_path


def build_balance_rows(snapshot: dict, today: date) -> list[dict]:
    ledger, bookings = indexed(snapshot, "ledger"), indexed(snapshot, "reservations")
    rows = []
    for account in snapshot["accounts"]:
        key = account["id"]
        log = sorted(ledger.get(key, []), key=lambda x: x["at"])
        net = sum(round(x["amount"] * 100) for x in log)
        if net <= 0 or account["collection"] == "League":
            continue
        res = bookings.get(key, [])
        created = min((r["created"][:10] for r in res if r["created"]), default=None)
        start = date.fromisoformat(
            created or next(x["at"][:10] for x in log if x["amount"] > 0)
        )
        events = {date.fromisoformat(r["event"]) for r in res if r["event"]}
        named = parse_event(account["name"] or "")
        if named:
            events.add(named)
        event = next(iter(events)) if len(events) == 1 else None
        expiry = shift(event, 12) if event else None
        if not event:
            state = 3
        elif event > today:
            state = 2
        elif expiry and expiry <= today:
            state = 0
        else:
            state = 1
        age = sum(shift(start, n) <= today for n in (3, 8, 12))
        title = f"{start}{'' if created else '*'} · {account['name']} · #{key} · {usd(net)}"
        detail = (
            f"{account['collection']} · "
            f"{['Expiration review', 'Within year', 'Future event', 'Verify date'][state]} · "
            f"Event: {', '.join(map(str, sorted(events))) or 'unknown'} · "
            f"Anniversary: {expiry or 'verify'}"
        )
        history = [
            f"{x['at'][:10]} · {usd(round(x['amount'] * 100))} · Transaction {x['txnId']}"
            for x in log
        ]
        rows.append(
            {
                "age": age,
                "state": state,
                "title": title,
                "detail": detail,
                "history": history,
                "net": net,
            }
        )
    rows.sort(key=lambda row: row["title"])
    return rows


def details_block(title: str, subtitle: str, items: list[dict], body_html: str) -> str:
    return (
        f"<details class='group'><summary><span>{escape(title)}"
        f"<small>{escape(subtitle)}</small></span>"
        f"<strong>{escape(money(sum(float(i['Open balance']) for i in items)))}"
        f"<small>{len(items)} accounts</small></strong></summary>"
        f"{body_html}</details>"
    )


def account_details(rows: list[dict]) -> str:
    parts = []
    for row in rows:
        parts.append(
            "<details class='acct'>"
            f"<summary><span>{escape(row['Account name'])}"
            f"<small>Event {escape(row['Intended event date'])} · "
            f"Deposit {escape(row['First deposit date'])} · "
            f"#{escape(row['Account ID'])}</small></span>"
            f"<strong>{escape(money(row['Open balance']))}</strong></summary>"
            f"<p><b>Why:</b> {escape(row['Why we think this'])}</p>"
            f"<p><b>Deposit:</b> {escape(row['Deposit evidence'])}</p>"
            f"<p><b>Visit / apply:</b> {escape(row['Visit / apply evidence'])}</p>"
            "</details>"
        )
    return "".join(parts)


def balance_details(label: str, items: list[dict]) -> str:
    if not items:
        return ""
    total = sum(r["net"] for r in items)
    body = []
    for row in items:
        hist = "".join(f"<div>{escape(line)}</div>" for line in row["history"])
        body.append(
            "<details class='acct'>"
            f"<summary><span>{escape(row['title'])}</span>"
            f"<strong>{escape(usd(row['net']))}</strong></summary>"
            f"<p>{escape(row['detail'])}</p>{hist}</details>"
        )
    return (
        f"<details class='group'><summary><span>{escape(label)}"
        f"<small>{len(items)} accounts</small></span>"
        f"<strong>{escape(usd(total))}</strong></summary>"
        + "".join(body)
        + "</details>"
    )


def bar_row(label: str, value: float, maximum: float, count: int, max_count: int) -> str:
    return (
        "<tr>"
        f"<td>{escape(label)}</td>"
        f"<td><div class='metric'>{escape(money(value))}"
        f"<progress max='{maximum or 1}' value='{value}'></progress></div></td>"
        f"<td><div class='metric'>{count}"
        f"<progress max='{max_count or 1}' value='{count}'></progress></div></td>"
        "</tr>"
    )


def build_html(snapshot: dict, today: date, review: list[dict], balances: list[dict]) -> str:
    cats = [
        (
            "Should not be redeemed",
            "Looks like the guest already visited. Do not redeem again.",
        ),
        (
            "Should be redeemed",
            "Sync only shows the original deposit. Treat as still unused in Sync.",
        ),
        (
            "Inconclusive",
            "Some clues exist, but not enough to decide yet.",
        ),
    ]
    by_cat = {label: [r for r in review if r["Category"] == label] for label, _ in cats}
    review_total = sum(float(r["Open balance"]) for r in review)
    review_cards = []
    review_groups = []
    for label, blurb in cats:
        items = by_cat[label]
        dollars = sum(float(r["Open balance"]) for r in items)
        review_cards.append(
            "<div class='card'>"
            f"<span>{escape(label)}</span>"
            f"<b>{escape(money(dollars))}</b>"
            f"<em>{len(items)} accounts</em>"
            f"<p>{escape(blurb)}</p>"
            "</div>"
        )
        review_groups.append(details_block(label, blurb, items, account_details(items)))

    ages = ["Under 3 mo", "3 to <8 mo", "8 to <12 mo", "12+ mo"]
    states = ["Expiration review", "Within year", "Future event", "Verify date"]
    bal_total = sum(r["net"] for r in balances)
    age_rows = []
    state_rows = []
    age_groups = []
    state_groups = []
    for i, label in enumerate(ages):
        items = [r for r in balances if r["age"] == i]
        if not items:
            continue
        age_rows.append(
            bar_row(label, sum(r["net"] for r in items) / 100, bal_total / 100, len(items), len(balances))
        )
        age_groups.append(balance_details(label, items))
    for i, label in enumerate(states):
        items = [r for r in balances if r["state"] == i]
        if not items:
            continue
        state_rows.append(
            bar_row(label, sum(r["net"] for r in items) / 100, bal_total / 100, len(items), len(balances))
        )
        state_groups.append(balance_details(label, items))

    old = [r for r in balances if r["age"] >= 2]
    expired = [r for r in balances if r["state"] == 0]

    css = """
:root { color-scheme: light; }
* { box-sizing: border-box; }
body {
  margin: 0; font: 15px/1.5 system-ui, sans-serif; color: #1c2b36;
  background: #f7f8fa;
}
header {
  position: sticky; top: 0; z-index: 5;
  background: #ffffff; border-bottom: 1px solid #d7dee5;
  padding: 14px 20px; display: flex; gap: 12px; flex-wrap: wrap; align-items: center;
}
header strong { font-size: 15px; margin-right: auto; }
header a {
  text-decoration: none; color: #1c2b36; border: 1px solid #c9d3dc;
  padding: 8px 12px; border-radius: 8px; background: #fff;
}
header a.active { background: #086958; color: #fff; border-color: #086958; }
main { display: none; max-width: 980px; margin: 0 auto; padding: 24px 18px 64px; }
main.active { display: block; }
.kicker { color: #5b6b78; font-size: 12px; letter-spacing: .04em; text-transform: uppercase; }
h1 { font-size: 28px; margin: 6px 0 8px; }
h2 { font-size: 18px; margin: 28px 0 10px; }
.lead { color: #3d4d5a; max-width: 60ch; }
.cards { display: flex; flex-wrap: wrap; gap: 12px; margin: 18px 0; }
.card {
  flex: 1 1 200px; background: #fff; border: 1px solid #d7dee5;
  border-radius: 12px; padding: 14px 16px;
}
.card span { color: #5b6b78; font-size: 13px; }
.card b { display: block; font-size: 24px; color: #086958; margin: 4px 0; font-variant-numeric: tabular-nums; }
.card em { font-style: normal; color: #3d4d5a; }
.card p { margin: 8px 0 0; color: #5b6b78; font-size: 13px; }
.statline { background: #fff; border: 1px solid #d7dee5; border-radius: 12px; padding: 14px 16px; margin: 12px 0; }
.statline b { color: #086958; }
table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #d7dee5; border-radius: 12px; overflow: hidden; }
th, td { padding: 10px 12px; border-bottom: 1px solid #e6ebf0; text-align: left; vertical-align: top; }
th { background: #f3f6f8; font-size: 13px; }
.metric { font-variant-numeric: tabular-nums; }
progress { width: 100%; height: 8px; accent-color: #086958; }
details.group { background: #fff; border: 1px solid #d7dee5; border-radius: 12px; margin: 10px 0; padding: 0 14px; }
details.group > summary, details.acct > summary {
  cursor: pointer; list-style: none; display: flex; justify-content: space-between;
  gap: 16px; padding: 14px 0; font-variant-numeric: tabular-nums;
}
details.group > summary::-webkit-details-marker,
details.acct > summary::-webkit-details-marker { display: none; }
details.group > summary span small, details.acct > summary span small {
  display: block; color: #5b6b78; font-weight: 400; margin-top: 2px;
}
details.group > summary strong small { display: block; text-align: right; color: #5b6b78; font-weight: 400; }
details.acct { border-top: 1px solid #e6ebf0; margin-left: 4px; }
details.acct p { color: #3d4d5a; margin: 0 0 10px; }
.note { color: #5b6b78; font-size: 13px; }
.pager { margin-top: 28px; }
.pager a { color: #086958; font-weight: 600; }
"""

    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Concourse deposits · {today}</title>
<style>{css}</style>
</head>
<body>
<header>
  <strong>Concourse · Deposits · {today}</strong>
  <a href="#review" id="nav-review" class="active">1. Year+ review</a>
  <a href="#balances" id="nav-balances">2. Open balances</a>
</header>

<main id="page-review" class="active">
  <div class="kicker">Page 1 · Research first</div>
  <h1>Year+ open deposits</h1>
  <p class="lead">These reservations are at least one year past their intended event date.
  We checked Sync journal logs, including deleted lines, to see whether the deposit
  already looks used.</p>

  <div class="statline">
    Total in this review:
    <b>{escape(money(review_total))}</b> across <b>{len(review)}</b> accounts
  </div>

  <div class="cards">{''.join(review_cards)}</div>

  <p class="note">This is Sync research, not a final accounting decision.
  “Should be redeemed” only means Sync has no visit under that exact account name.
  The guest may still have come in under another name.</p>

  <h2>Account drill-down</h2>
  <p class="note">Open a category, then an account for the evidence.</p>
  {''.join(review_groups)}

  <div class="pager">
    <a href="#balances">Next: open reservation balance breakdown →</a>
  </div>
</main>

<main id="page-balances">
  <div class="kicker">Page 2 · Full open balances</div>
  <h1>Open reservation balances</h1>
  <p class="lead">All positive house-account balances from Sync, excluding League.
  Booking age and event anniversary are shown as two separate views of the same accounts.</p>

  <div class="statline">
    <div><b>{escape(usd(bal_total))}</b> · {len(balances):,} accounts</div>
    <div>8+ months by booking age: <b>{escape(usd(sum(r['net'] for r in old)))}</b> · {len(old):,} accounts</div>
    <div>At or past event anniversary: <b>{escape(usd(sum(r['net'] for r in expired)))}</b> · {len(expired):,} accounts</div>
  </div>

  <h2>Booking age</h2>
  <table>
    <thead><tr><th>Group</th><th>Balance USD</th><th>Accounts</th></tr></thead>
    <tbody>{''.join(age_rows)}</tbody>
  </table>
  <p class="note">Bars show share of total dollars and accounts. Age uses reservation creation when present; otherwise first positive posting (*).</p>
  {''.join(age_groups)}

  <h2>Original event · one-year review</h2>
  <table>
    <thead><tr><th>Group</th><th>Balance USD</th><th>Accounts</th></tr></thead>
    <tbody>{''.join(state_rows)}</tbody>
  </table>
  {''.join(state_groups)}

  <p class="note">Source: Sync booking snapshot {escape(snapshot['pulledAt'])}.
  Positive net type-1 ledger changes excluding League. Confidential — internal use only.</p>

  <div class="pager">
    <a href="#review">← Back to year+ review</a>
  </div>
</main>

<script>
function showPage() {{
  var page = (location.hash || '#review').replace('#','');
  if (page !== 'review' && page !== 'balances') page = 'review';
  document.getElementById('page-review').classList.toggle('active', page === 'review');
  document.getElementById('page-balances').classList.toggle('active', page === 'balances');
  document.getElementById('nav-review').classList.toggle('active', page === 'review');
  document.getElementById('nav-balances').classList.toggle('active', page === 'balances');
  window.scrollTo(0, 0);
}}
window.addEventListener('hashchange', showPage);
showPage();
</script>
</body>
</html>
"""


def write_canvas(
    review: list[dict], balances: list[dict], today: date, report_path: Path
) -> bool:
    """Keep the local Cursor canvas aligned when the managed canvases folder exists."""
    if not CANVAS_PATH.parent.exists():
        return False
    cats = ["Should not be redeemed", "Should be redeemed", "Inconclusive"]
    blurbs = {
        "Should not be redeemed": "Looks already visited. Do not redeem again.",
        "Should be redeemed": "Only the original deposit shows in Sync.",
        "Inconclusive": "Not enough evidence to decide.",
    }
    payload = {
        "review": [
            {
                "category": r["Category"],
                "name": r["Account name"],
                "event": r["Intended event date"],
                "balance": float(r["Open balance"]),
                "why": r["Why we think this"],
                "deposit": r["Deposit evidence"],
                "visit": r["Visit / apply evidence"],
                "id": r["Account ID"],
            }
            for r in review
        ],
        "balances": balances,
        "cats": cats,
        "blurbs": blurbs,
        "today": today.isoformat(),
        "report": str(report_path),
    }
    CANVAS_PATH.write_text(
        "const data = "
        + json.dumps(payload)
        + """
const money = (n) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
export default function Deposits() {
  const balTotal = data.balances.reduce((s, r) => s + r.net, 0)
  const ages = ['Under 3 mo', '3 to <8 mo', '8 to <12 mo', '12+ mo']
  const states = ['Expiration review', 'Within year', 'Future event', 'Verify date']
  return (
    <main style={{ padding: 18, lineHeight: 1.55, fontVariantNumeric: 'tabular-nums' }}>
      <small>PAGE 1 · {data.today}</small>
      <h1 style={{ fontSize: 24 }}>Year+ open deposits</h1>
      <p>Sync journal research for events one year old or older. Open the HTML file for the full two-page brief.</p>
      {data.cats.map(cat => {
        const items = data.review.filter(r => r.category === cat)
        const total = items.reduce((s, r) => s + r.balance, 0)
        return (
          <details key={cat} open={cat === 'Should not be redeemed'} style={{ margin: '12px 0' }}>
            <summary style={{ cursor: 'pointer', padding: '10px 0' }}>
              <b style={{ float: 'right' }}>{money(total)}</b>
              {cat} · {items.length} accounts
              <div style={{ opacity: 0.7 }}>{data.blurbs[cat]}</div>
            </summary>
            {items.map(r => (
              <details key={r.id} style={{ marginLeft: 12, borderTop: '1px solid currentColor' }}>
                <summary style={{ cursor: 'pointer', padding: '8px 0' }}>
                  <b style={{ float: 'right' }}>{money(r.balance)}</b>
                  {r.name}
                  <div style={{ opacity: 0.7 }}>Event {r.event}</div>
                </summary>
                <p><b>Why:</b> {r.why}</p>
                <p><b>Deposit:</b> {r.deposit}</p>
                <p><b>Visit / apply:</b> {r.visit}</p>
              </details>
            ))}
          </details>
        )
      })}
      <hr />
      <small>PAGE 2 PREVIEW · open balances</small>
      <h2 style={{ fontSize: 20 }}>{money(balTotal / 100)} · {data.balances.length} accounts</h2>
      <h3>Booking age</h3>
      {ages.map((label, i) => {
        const items = data.balances.filter(r => r.age === i)
        if (!items.length) return null
        const total = items.reduce((s, r) => s + r.net, 0)
        return (
          <details key={label} style={{ margin: '10px 0' }}>
            <summary style={{ cursor: 'pointer' }}>
              <b style={{ float: 'right' }}>{money(total / 100)}</b>
              {label} · {items.length}
            </summary>
            {items.map(r => (
              <details key={r.title} style={{ marginLeft: 12 }}>
                <summary>{r.title}</summary>
                <p>{r.detail}</p>
                {r.history.map((h, j) => <div key={j}>{h}</div>)}
              </details>
            ))}
          </details>
        )
      })}
      <h3>Event anniversary</h3>
      {states.map((label, i) => {
        const items = data.balances.filter(r => r.state === i)
        if (!items.length) return null
        const total = items.reduce((s, r) => s + r.net, 0)
        return (
          <details key={label} style={{ margin: '10px 0' }}>
            <summary style={{ cursor: 'pointer' }}>
              <b style={{ float: 'right' }}>{money(total / 100)}</b>
              {label} · {items.length}
            </summary>
            {items.map(r => (
              <details key={r.title} style={{ marginLeft: 12 }}>
                <summary>{r.title}</summary>
                <p>{r.detail}</p>
                {r.history.map((h, j) => <div key={j}>{h}</div>)}
              </details>
            ))}
          </details>
        )
      })}
      <p style={{ opacity: 0.7 }}>Full two-page email file: {data.report}</p>
    </main>
  )
}
""",
        encoding="utf8",
    )
    return True


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build the private deposits brief")
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=Path.home(),
        help="Directory for private CSV and HTML outputs (default: user home)",
    )
    parser.add_argument(
        "--from-csv",
        type=Path,
        default=None,
        help="Reuse an existing review CSV instead of querying SyncJournal",
    )
    parser.add_argument(
        "--no-canvas",
        action="store_true",
        help="Skip updating the local Cursor canvas",
    )
    args = parser.parse_args(argv)

    snapshot = json.loads(SNAPSHOT_PATH.read_text(encoding="utf8"))
    today = date.fromisoformat(snapshot["pulledAt"][:10])
    out_dir = args.out_dir.expanduser().resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    if args.from_csv:
        review = load_review_csv(args.from_csv)
    else:
        review = build_review_from_db(snapshot, today)
        detail_csv, summary_csv = write_review_csvs(review, out_dir, today)
        print(f"Review CSV:  {detail_csv}")
        print(f"Summary CSV: {summary_csv}")

    balances = build_balance_rows(snapshot, today)
    report_path = out_dir / f"Deposits-{today}.html"
    report_path.write_text(build_html(snapshot, today, review, balances), encoding="utf8")
    print(f"HTML brief:  {report_path}")

    if not args.no_canvas and write_canvas(review, balances, today, report_path):
        print(f"Canvas:      {CANVAS_PATH}")

    counts = Counter(r["Category"] for r in review)
    dollars = defaultdict(float)
    for r in review:
        dollars[r["Category"]] += float(r["Open balance"])
    print(f"Year+ review: {len(review)} accounts")
    for cat in ("Should not be redeemed", "Should be redeemed", "Inconclusive"):
        print(f"  {cat}: {counts[cat]} accounts (${dollars[cat]:,.2f})")
    print(f"Open balances: {len(balances)} accounts (${sum(r['net'] for r in balances) / 100:,.2f})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
