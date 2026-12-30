"""Offline checks against synthetic POS files and the actual email calculators."""

import json
import sys
import unittest
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))

from business_review import booking_pace, build_review, cents, finding_codes, insight_facts
from publish_business_review import validate
from daily_review_data import DEDUCTION_NAME, gather_review
from period_review_data import gather_period


class BusinessReviewTests(unittest.TestCase):
    def write(self, name, data):
        (self.root / name).write_text(json.dumps(data), encoding='utf-8')

    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.summary = {
            'generatedAt': '2026-07-06T05:00:00', 'dateRange': ['2025-06-30', '2026-07-05'],
            'totalRevenue': 2608.77, 'nonRevenue': {'departments': {'League Prize Fund': 42}},
        }
        self.write('summary.json', self.summary)
        self.rows = [
            dict(date='2025-06-30', department='Food', revenue=2000),
            dict(date='2026-06-29', department='League Fees', revenue=7),
            dict(date='2026-07-05', department='League Lineage', revenue=1),
            dict(date='2026-07-05', department='Food', revenue=2600.89, name='PRIVATE'),
            dict(date='2026-07-05', department='Food', revenue=-2000.12, name=DEDUCTION_NAME),
            dict(date='2026-07-05', department='League Prize Fund', revenue=42),
        ]
        self.write('transactions.json', self.rows)

    def test_daily_and_weekly_email_parity(self):
        self.write('labor.json', {
            'generatedAt': '2026-07-06', 'source': 'report', 'companyId': 'PRIVATE',
            'days': {'2026-07-05': {'laborCost': 20.71, 'laborHours': 1.25}},
        })
        (self.root / 'tickets').mkdir()
        self.write('tickets/2026-07.json', [
            dict(date='2026-07-05', type='Refund', txnId='PRIVATE', total=-2000.12),
        ])
        review = build_review(self.root)
        self.assertNotIn('PRIVATE', json.dumps(review))
        days = review['days']
        self.assertEqual(days[review['start']]['net'], 200000)
        self.assertEqual(days['2026-07-01']['net'], 0)
        self.assertIsNone(days['2026-07-01']['labor'])
        self.assertEqual(review['labels']['Food'], 'Cafe')
        self.assertEqual(review['laborThrough'], '2026-07-05')
        last = days[review['through']]
        self.assertEqual((last['labor'], last['hours']), (2071, 1.25))
        self.assertEqual((last['net'], last['deductions'], last['prize']), (60177, 200012, 4200))
        email = gather_review(date(2026, 7, 5), str(self.root))
        self.assertEqual(last['net'], cents(email['net_sales']))
        self.assertEqual(last['labor'], cents(email['labor']['cost']))
        self.assertEqual(last['groups'], {g['label']: cents(g['sales']) for g in email['departments']})
        week = gather_period('week', date(2026, 6, 29), date(2026, 7, 5), str(self.root))
        current = list(days.values())[-7:]
        self.assertEqual(sum(d['net'] for d in current), cents(week['net_sales']))
        self.assertEqual(sum(d['groups']['Leagues'] for d in current), 800)
        self.assertEqual(review['findings']['week']['codes'], finding_codes(week['flags']))
        self.assertIn('refunds_high', review['findings']['week']['codes'])
        self.assertEqual(review['thresholds']['week']['refundsCents'], 200000)
        insight = review['insights']['week']
        self.assertEqual(insight['period'], review['findings']['week']['period'])
        self.assertEqual(insight['comparison'], review['findings']['week']['comparison'])
        self.assertEqual(insight['coverage'], 'complete')
        self.assertEqual(insight['facts'], insight_facts(week))
        blob = json.dumps(review['insights'])
        self.assertNotIn('PRIVATE', blob)
        self.assertNotIn('came in at', blob)
        validate(review)

    def test_only_public_aggregate_codes(self):
        flags = [
            {'title': 'Tip % unusual (99.9%)'},
            {'title': 'PRIVATE', 'detail': 'PRIVATE'},
            {'title': 'Labor 50% of sales'},
            {'title': 'PRIVATE down 70% vs last year', 'group': 'PRIVATE'},
            {'title': 'PRIVATE down vs last year for 3 weeks in a row', 'group': 'PRIVATE'},
        ]
        self.assertEqual(finding_codes(flags), ['department_drop', 'labor_high', 'slow_decline'])

    def test_missing_and_stale_labor(self):
        self.assertIsNone(build_review(self.root)['laborThrough'])
        self.write('labor.json', {
            'generatedAt': '2026-07-05', 'source': 'PRIVATE',
            'days': {'2026-07-04': {'laborCost': 0}, '2026-07-05': {'laborCost': 15}},
        })
        review = build_review(self.root)
        self.assertEqual(review['laborThrough'], '2026-07-04')
        self.assertEqual(review['days']['2026-07-04']['labor'], 0)
        self.assertIsNone(review['days']['2026-07-04']['hours'])
        self.assertIsNone(review['days']['2026-07-05']['labor'])
        self.assertNotIn('PRIVATE', json.dumps(review))

    def test_reject_bad_totals_and_unmapped_sales(self):
        self.write('transactions.json', self.rows[1:])
        with self.assertRaisesRegex(ValueError, 'reconcile'):
            build_review(self.root)
        self.rows[0]['department'] = 'Unclassified'
        self.write('transactions.json', self.rows)
        with self.assertRaisesRegex(ValueError, 'Unmapped'):
            build_review(self.root)

    def test_pace_equal_lead_days_across_leap_year(self):
        def payment(year, paid, first=True, status='open'):
            return dict(event=f'{year}-03-12', paid=paid, party='PRIVATE', status=status,
                        amount=10.42, isFirstPayment=first)

        through = date(2024, 2, 28)
        payload = {'dataThrough': through.isoformat(), 'payments': [
            payment(2024, '2024-02-27'), payment(2024, '2024-02-28', False),
            payment(2024, '2024-02-20', status='cancelled'),
            payment(2023, '2023-02-27'), payment(2023, '2023-02-28'),
        ]}
        self.assertEqual(booking_pace(payload, through), {
            'month': '2024-03', 'asOf': '2024-02-28', 'events': 1, 'deposits': 2084,
            'payments': 2, 'previous': 1, 'previousDeposits': 1042, 'previousPayments': 1,
        })
        payload['payments'] = payload['payments'][:1]
        self.assertIsNone(booking_pace(payload, through)['previous'])
        self.assertIsNone(booking_pace(payload, through)['previousPayments'])
        self.assertIsNone(booking_pace(payload, date(2024, 2, 29)))

    def test_insight_facts_are_structured_and_skip_item_text(self):
        metrics = {
            'kind': 'month', 'label': '2026-09', 'start': '2026-09-01', 'show_numbers': True,
            'net_sales': 20000, 'closed_days': 2, 'closed_days_ly': 0,
            'holidays': ['Labor Day'], 'holidays_ly': [],
            'daily': (
                [{'weekday_index': 5, 'sales': 3000, 'closed': False, 'date': f'2026-09-{d:02d}'}
                 for d in (5, 12, 19, 26)]
                + [{'weekday_index': 1, 'sales': 100, 'closed': False, 'date': '2026-09-01'}] * 0
                + [{'sales': 100, 'closed': False, 'weekday_index': 1, 'date': f'2026-09-{d:02d}'}
                   for d in range(1, 11)]
                + [{'sales': 50, 'closed': False, 'weekday_index': 2, 'date': f'2026-09-{d:02d}'}
                   for d in range(11, 21)]
            ),
            'daily_ly': [{'weekday_index': 5, 'sales': 3000, 'closed': False} for _ in range(3)],
            'departments': [
                {'id': 'bar', 'label': 'Bar', 'share': 24, 'share_ly': 21, 'sales': 4800, 'ly': 3780},
                {'id': 'food', 'label': 'Cafe', 'share': 40, 'share_ly': 40, 'sales': 8000, 'ly': 8000},
            ],
            'history': [
                {'label': '2026-06', 'start': '2026-06-01', 'sales': 10000, 'sales_ly': 10400, 'delta_pct': -4,
                 'groups': {'food': {'label': 'Cafe', 'delta_pct': -4}}},
                {'label': '2026-07', 'start': '2026-07-01', 'sales': 11000, 'sales_ly': 11300, 'delta_pct': -3,
                 'groups': {'food': {'label': 'Cafe', 'delta_pct': -3}}},
                {'label': '2026-08', 'start': '2026-08-01', 'sales': 12000, 'sales_ly': 12200, 'delta_pct': -2,
                 'groups': {'food': {'label': 'Cafe', 'delta_pct': -2}}},
                {'label': '2026-09', 'start': '2026-09-01', 'sales': 20000, 'sales_ly': 19000, 'delta_pct': 5,
                 'groups': {'food': {'label': 'Cafe', 'delta_pct': 5}}},
            ],
            'days': 24,
            'bowling': {'games': 120, 'games_ly': 100},
            'best_day': {'date': '2026-09-12', 'weekday': 'Saturday', 'sales': 9000},
            'drop_groups': ['food', 'bar', 'bowling'],
        }
        facts = insight_facts(metrics)
        codes = [fact['code'] for fact in facts]
        self.assertIn('holiday', codes)
        self.assertIn('shape', codes)
        self.assertTrue(all('PRIVATE' not in json.dumps(fact) for fact in facts))
        self.assertTrue(all(isinstance(fact['code'], str) for fact in facts))
        holiday = next(fact for fact in facts if fact['code'] == 'holiday')
        self.assertEqual(holiday['now'], ['Labor Day'])
        traffic = next((fact for fact in facts if fact['code'] == 'traffic_food'), None)
        self.assertIsNotNone(traffic)
        self.assertEqual(traffic['gamesNow'], 120)
        self.assertEqual(traffic['foodNow'], 800000)
        none = insight_facts({**metrics, 'bowling': {'games': 0, 'games_ly': 0}})
        self.assertFalse(any(fact['code'] == 'traffic_food' for fact in none))
        weekday = next((fact for fact in facts if fact['code'] == 'weekday_count'), None)
        if weekday:
            self.assertIn('averageCents', weekday)
            self.assertNotIn('worthCents', weekday)
        uncovered = insight_facts({
            **metrics,
            'history': [{**row, 'sales_ly': None, 'delta_pct': None} for row in metrics['history']],
        })
        self.assertFalse(any(fact['code'] == 'streak' for fact in uncovered))
        short = insight_facts({**metrics, 'daily': metrics['daily'][:5]})
        self.assertEqual(short, [])
