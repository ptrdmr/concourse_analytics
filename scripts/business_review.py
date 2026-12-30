"""Offline public projection of the review emails (app/lib/review.ts, v1).

start..through are inclusive POS business dates; generated is the POS timestamp.
Every day has all display groups. Net includes deductions (shown separately as
a positive magnitude), excludes held money including prize funds. All money
is integer cents; hours are decimal hours. Null labor means absent or not yet
final for that day. laborThrough is the last usable cost, not a coverage guarantee.
pace compares next YYYY-MM at equal lead days; null means unsupported coverage.
Supplemental thresholds by kind use percentage points and cents. findings by
kind contain only the latest completed period, comparison bounds and aggregate codes.
insights by kind reuse period synopsis rules as structured numeric facts for the
same completed period, comparison and coverage. pace may include payment counts
so average payment stays distinct from deposit dollars per party.
"""

from __future__ import annotations

import argparse
import json
import re
from datetime import date, timedelta
from pathlib import Path

import daily_review_data as daily
import period_review_data as periods
import period_review_synopsis as synopsis
from publish_business_review import HOLIDAY_NAMES, PUBLIC_GROUPS, validate


def cents(value: float) -> int:
    return round(value * 100)


def booking_pace(payload: dict, through: date) -> dict | None:
    """Mirror paymentsForMonth, paceTotals and compareAsOf in booking-pace.ts."""
    payments = payload.get('payments')
    if not payments or payload.get('dataThrough') != through.isoformat():
        return None
    month = periods.add_months(through, 1)
    prior = periods.add_months(month, -12)
    cutoff = prior - (month - through)

    def totals(start, as_of):
        rows = [r for r in payments if r['status'] != 'cancelled'
                and (r.get('event') or '')[:7] == start.isoformat()[:7]
                and r['paid'] <= as_of.isoformat()]
        return (sum(bool(r['isFirstPayment']) for r in rows),
                sum(cents(r['amount']) for r in rows),
                len(rows))

    events, deposits, payments_n = totals(month, through)
    previous = previous_deposits = previous_payments = None
    # Do not turn an unobserved comparison month into a zero baseline.
    if any((r.get('event') or '')[:7] == prior.isoformat()[:7] for r in payments):
        previous, previous_deposits, previous_payments = totals(prior, cutoff)
    return {
        'month': month.isoformat()[:7], 'asOf': through.isoformat(),
        'events': events, 'deposits': deposits, 'payments': payments_n,
        'previous': previous, 'previousDeposits': previous_deposits,
        'previousPayments': previous_payments,
    }


def thresholds(config: dict) -> dict:
    result = {}
    for kind in ('day', *periods.KINDS):
        limits = (config['thresholds'] if kind == 'day'
                  else config['periodThresholds'][kind])
        result[kind] = {
            'deptDropPct': float(limits['deptDropPct']),
            'deptDropMinLyCents': cents(limits['deptDropMinLyDollars']),
            'refundsCents': cents(limits['refundsDollars']),
            'laborPctHigh': float(limits['laborPctHigh']),
        }
    return result


def finding_codes(flags: list[dict]) -> list[str]:
    """Email copy is private. Drop unknown flags and never copy titles or details."""
    codes = set()
    for flag in flags:
        title = flag.get('title', '')
        if title == 'Labor unavailable':
            codes.add('labor_unavailable')
        elif title == 'Labor is estimated':
            codes.add('labor_estimated')
        elif re.fullmatch(r'Labor \d+% of sales', title):
            codes.add('labor_high')
        elif re.fullmatch(r'Adjustments and refunds \$[\d,]+', title):
            codes.add('refunds_high')
        elif flag.get('group') and re.fullmatch(r'.+ down \d+% vs last year', title):
            codes.add('department_drop')
        elif flag.get('group') and re.fullmatch(r'.+ down vs last year for \d+ \w+ in a row', title):
            codes.add('slow_decline')
    return sorted(codes)


def _public_group(label) -> str | None:
    return label if label in PUBLIC_GROUPS else None


def _holiday_names(names) -> list[str]:
    return [name for name in names or [] if name in HOLIDAY_NAMES]


def _weekday_count_facts(metrics: dict) -> list[dict]:
    daily = metrics.get('daily') or []
    daily_ly = metrics.get('daily_ly') or []
    if not daily:
        return []
    net = abs(metrics.get('net_sales') or 0)
    facts = []
    for weekday in range(7):
        now_rows = [row for row in daily if row.get('weekday_index') == weekday]
        then_rows = [row for row in daily_ly if row.get('weekday_index') == weekday]
        if len(now_rows) == len(then_rows):
            continue
        this_sales = sum(row.get('sales') or 0 for row in now_rows)
        ly_sales = sum(row.get('sales') or 0 for row in then_rows)
        if now_rows:
            average = this_sales / len(now_rows)
        elif then_rows:
            average = ly_sales / len(then_rows)
        else:
            continue
        worth = (len(now_rows) - len(then_rows)) * average
        if abs(worth) < max(500, 0.03 * net):
            continue
        facts.append({
            'code': 'weekday_count', 'weekday': weekday,
            'now': len(now_rows), 'then': len(then_rows), 'averageCents': cents(average),
        })
    return facts


def _comparison_covered(history: list[dict], count: int) -> bool:
    tail = history[-count:]
    return len(tail) == count and all(row.get('sales_ly') is not None for row in tail)


def _streak_fact(metrics: dict) -> dict | None:
    history = list(metrics.get('history') or [])
    if len(history) < 2:
        return None
    minimum = 3 if metrics.get('kind') == 'week' else 2
    best = None
    for direction in ('down', 'up'):
        run = synopsis._run([row.get('delta_pct') for row in history], direction)
        if run >= minimum and _comparison_covered(history, run) and (best is None or run > best[0]):
            best = (run, None, direction)
    group_ids = {row.get('id') for row in (metrics.get('departments') or [])}
    if not group_ids and history:
        group_ids = set((history[-1].get('groups') or {}).keys())
    allowed = set(metrics.get('drop_groups') or [])
    if allowed:
        group_ids = {gid for gid in group_ids if gid in allowed}
    labels = {row.get('id'): row.get('label') for row in (metrics.get('departments') or [])}
    for gid in group_ids:
        values = [((row.get('groups') or {}).get(gid) or {}).get('delta_pct') for row in history]
        label = _public_group(((history[-1].get('groups') or {}).get(gid) or {}).get('label')
                              or labels.get(gid))
        if label is None:
            continue
        for direction in ('down', 'up'):
            run = synopsis._run(values, direction)
            if run >= minimum and _comparison_covered(history, run) and (best is None or run > best[0]):
                best = (run, label, direction)
    if best is None:
        return None
    return {'code': 'streak', 'count': best[0], 'direction': best[2], 'group': best[1]}


def _reversal_fact(metrics: dict) -> dict | None:
    history = list(metrics.get('history') or [])
    if len(history) < 4:
        return None
    best = None

    def consider(current, preceding_values, subject):
        nonlocal best
        if current is None or current <= 0.5:
            return
        preceding = 0
        for delta in reversed(preceding_values):
            if delta is None or delta >= -0.5:
                break
            preceding += 1
        if preceding >= 3 and _comparison_covered(history, preceding + 1) and (
            best is None or preceding > best[0]
        ):
            best = (preceding, subject)

    consider(history[-1].get('delta_pct'), [row.get('delta_pct') for row in history[:-1]], None)
    group_ids = set((history[-1].get('groups') or {}).keys())
    allowed = set(metrics.get('drop_groups') or [])
    if allowed:
        group_ids = {gid for gid in group_ids if gid in allowed}
    for gid in group_ids:
        values = [((row.get('groups') or {}).get(gid) or {}).get('delta_pct') for row in history]
        label = _public_group(((history[-1].get('groups') or {}).get(gid) or {}).get('label') or gid)
        if label is None:
            continue
        consider(values[-1] if values else None, values[:-1], label)
    if best is None:
        return None
    return {'code': 'reversal', 'count': best[0], 'group': best[1]}


def _record_fact(metrics: dict) -> dict | None:
    raw = list(metrics.get('history') or [])
    if not raw or any(row.get('sales') is None for row in raw):
        return None
    history = [row for row in raw if float(row.get('sales') or 0) >= 100]
    if len(history) < 2:
        return None
    current = history[-1]
    if current.get('label') != metrics.get('label'):
        return None
    daily = metrics.get('daily') or []
    if metrics.get('days') and len(daily) != int(metrics['days']):
        return None
    sales = float(current.get('sales') or 0)
    kind = metrics.get('kind')

    def beats(rows: list[dict]) -> bool:
        others = [float(row.get('sales') or 0) for row in rows if row is not current]
        if not others:
            return False
        return sales >= max(others) * 1.03

    slot = synopsis._slot(kind, current.get('start') or metrics.get('start'))
    same = [row for row in history if synopsis._slot(kind, row.get('start') or '') == slot]
    if beats(history) and len(history) >= 3:
        return {'code': 'record', 'scope': 'all', 'since': None}
    if kind != 'year' and beats(same) and len(same) >= 2:
        return {'code': 'record', 'scope': 'slot', 'since': None}
    higher = [index for index, row in enumerate(history[:-1]) if float(row.get('sales') or 0) > sales]
    if not higher:
        return None
    last_higher = higher[-1]
    if len(history) - 1 - last_higher < 3:
        return None
    since = history[last_higher].get('start')
    if not since:
        return None
    return {'code': 'record', 'scope': 'since', 'since': since}


def _mix_fact(metrics: dict) -> dict | None:
    best = None
    for group in metrics.get('departments') or []:
        share = group.get('share')
        share_ly = group.get('share_ly')
        label = _public_group(group.get('label'))
        if share is None or share_ly is None or label is None:
            continue
        points = float(share) - float(share_ly)
        if abs(points) < 2:
            continue
        if best is None or abs(points) > abs(best[0]):
            best = (points, label, float(share), float(share_ly))
    if best is None:
        return None
    return {'code': 'mix', 'group': best[1], 'share': best[2], 'shareThen': best[3]}


def _weekday_pattern_fact(metrics: dict) -> dict | None:
    found = synopsis._weekday_pattern(metrics)
    if not found:
        return None
    current = metrics.get('daily') or []
    previous = metrics.get('daily_ly') or []
    buckets = {}
    for row in previous:
        buckets.setdefault(row.get('weekday_index'), []).append(row)
    used = {}
    grouped = {}
    for row in current:
        index = row.get('weekday_index')
        spot = used.get(index, 0)
        used[index] = spot + 1
        ly_rows = buckets.get(index) or []
        if spot >= len(ly_rows):
            continue
        ly = ly_rows[spot]
        if ly.get('closed') or float(ly.get('sales') or 0) < 200:
            continue
        grouped.setdefault(index, []).append((row, ly))
    best = None
    for index, pairs in grouped.items():
        if len(pairs) < 3:
            continue
        down = sum(1 for row, ly in pairs if float(row.get('sales') or 0) <= float(ly.get('sales') or 0) * 0.9)
        if down / len(pairs) < 0.75:
            continue
        cur_total = sum(float(row.get('sales') or 0) for row, _ in pairs)
        ly_total = sum(float(ly.get('sales') or 0) for _, ly in pairs)
        change = synopsis._pct(cur_total, ly_total)
        if change is None or change > -8:
            continue
        if best is None or change < best[0]:
            best = (change, index, down, len(pairs))
    if best is None:
        return None
    return {'code': 'weekday_pattern', 'weekday': best[1], 'down': best[2], 'weeks': best[3]}


def _shape_fact(metrics: dict) -> dict | None:
    if not synopsis._shape(metrics):
        return None
    sales = [float(row.get('sales') or 0) for row in (metrics.get('daily') or [])]
    first = sum(sales[:10]) / 10
    last = sum(sales[-10:]) / 10
    return {'code': 'shape', 'changePct': (last - first) / first * 100.0}


def _extreme_facts(metrics: dict) -> list[dict]:
    daily = [row for row in (metrics.get('daily') or []) if not row.get('closed')]
    if len(daily) < 7:
        return []
    ordered = sorted(float(row.get('sales') or 0) for row in daily)
    median = ordered[len(ordered) // 2]
    if median <= 0:
        return []
    facts = []
    best = metrics.get('best_day')
    if best and float(best.get('sales') or 0) >= median * 1.8 and best.get('date'):
        day = date.fromisoformat(best['date'][:10])
        facts.append({
            'code': 'busy_day', 'date': best['date'][:10],
            'weekday': day.weekday(), 'salesCents': cents(best.get('sales') or 0),
        })
    slow = metrics.get('slowest_day')
    if slow and 0 < float(slow.get('sales') or 0) <= median * 0.45 and slow.get('date'):
        day = date.fromisoformat(slow['date'][:10])
        facts.append({
            'code': 'quiet_day', 'date': slow['date'][:10],
            'weekday': day.weekday(), 'salesCents': cents(slow.get('sales') or 0),
        })
    return facts


def _traffic_food_fact(metrics: dict) -> dict | None:
    bowling = metrics.get('bowling') or {}
    games = bowling.get('games')
    games_ly = bowling.get('games_ly')
    if games is None or games_ly is None:
        return None
    if float(games) < 0 or float(games_ly) < 0:
        return None
    # Games quantity is the visit proxy. Bowling dollars are sales, not traffic.
    if float(games) == 0 and float(games_ly) == 0:
        return None
    food = next((row for row in (metrics.get('departments') or []) if row.get('id') == 'food'), None)
    if not food:
        return None
    return {
        'code': 'traffic_food',
        'gamesNow': float(games), 'gamesThen': float(games_ly),
        'foodNow': cents(food.get('sales') or 0), 'foodThen': cents(food.get('ly') or 0),
    }


def insight_facts(metrics: dict) -> list[dict]:
    """Structured synopsis facts. Sentence text from the email is never copied."""
    if not metrics.get('show_numbers'):
        return []
    daily = metrics.get('daily') or []
    daily_ly = metrics.get('daily_ly') or []
    if metrics.get('days') and len(daily) != int(metrics['days']):
        return []
    if daily and not daily_ly:
        return []
    ranked = []
    for rule in (
        synopsis._calendar, synopsis._holidays, synopsis._closed_days, synopsis._shape,
        synopsis._extreme_day, synopsis._mix, synopsis._streaks, synopsis._reversals,
        synopsis._momentum, synopsis._records, synopsis._weekday_pattern,
    ):
        ranked.extend(rule(metrics))
    ranked.sort(key=lambda item: -item[0])
    facts = []
    used = set()

    def add(tag, produced):
        if tag in used or not produced:
            return
        rows = produced if isinstance(produced, list) else [produced]
        for row in rows:
            if len(facts) >= 8:
                return
            facts.append(row)
        used.add(tag)

    for _score, _text, tag in ranked:
        if tag == 'calendar':
            add(tag, _weekday_count_facts(metrics))
        elif tag == 'holiday':
            now, then = _holiday_names(metrics.get('holidays')), _holiday_names(metrics.get('holidays_ly'))
            if set(now) != set(then):
                add(tag, {'code': 'holiday', 'now': now, 'then': then})
        elif tag == 'closed':
            current = int(metrics.get('closed_days') or 0)
            previous = int(metrics.get('closed_days_ly') or 0)
            if current != previous:
                add(tag, {'code': 'closed', 'now': current, 'then': previous})
        elif tag == 'shape':
            add(tag, _shape_fact(metrics))
        elif tag in ('busy-day', 'quiet-day'):
            add('extreme', _extreme_facts(metrics))
        elif tag == 'mix':
            add(tag, _mix_fact(metrics))
        elif tag == 'streak':
            add(tag, _streak_fact(metrics))
        elif tag == 'reversal':
            add(tag, _reversal_fact(metrics))
        elif tag == 'momentum':
            history = list(metrics.get('history') or [])
            deltas = [row.get('delta_pct') for row in history[-3:]]
            if len(deltas) == 3 and all(delta is not None for delta in deltas):
                add(tag, {'code': 'momentum', 'first': deltas[0], 'mid': deltas[1], 'last': deltas[2]})
        elif tag == 'record':
            add(tag, _record_fact(metrics))
        elif tag == 'weekday':
            add(tag, _weekday_pattern_fact(metrics))
    if 'calendar' not in used:
        add('calendar', _weekday_count_facts(metrics))
    traffic = _traffic_food_fact(metrics)
    if traffic:
        facts = [fact for fact in facts if fact['code'] != 'traffic_food'][:7]
        facts.append(traffic)
    return facts[:8]


def completed_findings(context: dict, first: date, last: date) -> dict:
    findings, _insights = completed_period_supplements(context, first, last)
    return findings


def completed_period_supplements(context: dict, first: date, last: date) -> tuple[dict, dict]:
    findings = {}
    insights = {}
    for kind in periods.KINDS:
        start, end, _ = periods.period_bounds(kind, last)
        if periods.ly_bounds(kind, start, end)[0] < first:
            continue
        metrics = periods.gather_period(kind, start, end, context=context)
        if metrics['show_numbers']:
            findings[kind] = {
                'period': [metrics['start'], metrics['end']],
                'comparison': [metrics['ly_start'], metrics['ly_end']],
                'codes': finding_codes(metrics['flags']),
            }
            insights[kind] = {
                'period': [metrics['start'], metrics['end']],
                'comparison': [metrics['ly_start'], metrics['ly_end']],
                'coverage': 'complete',
                'facts': insight_facts(metrics),
            }
    return findings, insights


def build_review(data_dir: Path = Path(daily.DEFAULT_DATA_DIR)) -> dict:
    config = daily.load_review_config()
    summary = daily._read_json(data_dir / 'summary.json')
    first, last = map(date.fromisoformat, summary['dateRange'])
    if first > last or not daily.file_is_fresh(summary.get('generatedAt'), last):
        raise ValueError('Invalid or unfinished POS date range')
    rows = daily._read_json(data_dir / 'transactions.json')
    held = daily._non_revenue_names(summary)
    groups = {g['id']: g['label'] for g in config['departmentGroups']}
    labels = {dept: groups[gid] for dept, gid in daily._group_lookup(config).items()
              if dept not in held}
    if any(row['department'] not in held and row['department'] not in labels for row in rows):
        raise ValueError('Unmapped POS department; update daily review configuration')
    index = daily.build_sales_index(rows, config, held, first, last)
    labor = daily._read_json(data_dir / 'labor.json', required=False) or {}
    days = {}
    sources = set()
    labor_through = None
    for offset in range((last - first).days + 1):
        day = first + timedelta(days=offset)
        key = day.isoformat()
        bucket = index.get(key) or daily._empty_day()
        sales = {label: cents(bucket['groups'].get(gid, {}).get('sales', 0))
                 for gid, label in groups.items()}
        net = cents(bucket['net'])
        if net != sum(sales.values()):
            raise ValueError(f'Group sales do not reconcile on {key}')
        cost = hours = None
        entry = (labor.get('days') or {}).get(key)
        if entry and daily.file_is_fresh(labor.get('generatedAt'), day):
            values = daily._labor_day(labor, key)
            if entry.get('laborCost') is not None:
                cost = cents(values['cost'])
                labor_through = key
                sources.add(values['source'])
            if entry.get('laborHours') is not None:
                hours = values['hours']
        days[key] = {
            'net': net, 'groups': sales, 'prize': cents(bucket['prize']),
            'deductions': cents(bucket['deductions']), 'labor': cost, 'hours': hours,
        }
    if sum(day['net'] for day in days.values()) != cents(summary['totalRevenue']):
        raise ValueError('Daily net does not reconcile with summary.json')

    source = 'unavailable'
    if sources:
        source = 'report' if sources == {'report'} else 'estimated'
    context = {
        'config': config, 'data_dir': str(data_dir), 'summary': summary,
        'index': index, 'labor': labor, 'holidays': {}, 'employees': {}, 'reservations': {},
        'gratuity': {},
    }
    findings, insights = completed_period_supplements(context, first, last)
    return {
        'version': 1, 'start': first.isoformat(), 'through': last.isoformat(),
        'generated': summary['generatedAt'], 'days': days, 'labels': labels,
        'adjustments': daily.DEDUCTION_NAME,
        'laborSource': source, 'laborThrough': labor_through,
        'pace': booking_pace(daily._read_json(data_dir / 'booking_pace.json', required=False) or {}, last),
        'thresholds': thresholds(config), 'findings': findings, 'insights': insights,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    review = build_review()
    validate(review)
    text = json.dumps(review, separators=(',', ':'), allow_nan=False)
    args.output.write_text(text + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
