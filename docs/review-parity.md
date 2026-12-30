# Review snapshot financial parity

Read-only local check. Compares the published Review snapshot
`public/data/business_review.json` with the unsent Python email calculators
`gather_review` and `gather_period`. Does not send mail, write reports, refresh
POS files, or change source data.

```powershell
cd C:/Users/PeteD/Documents/coding/concourse-review
$env:PYTHONPATH='../concourse-review-deps'
python -B scripts/check_review_parity.py
```

Exit 0 means every sampled comparison matched. The script prints check counts,
freshness notes, labor-coverage notes, and field names on failure. It does not
print money amounts, employee rows, ticket ids, or other private file contents.

## What is compared

- Snapshot `generated`, `start`, and `through` against `summary.json`.
- POS freshness for the snapshot through-date, and labor freshness for
  `laborThrough`.
- Daily email net, department groups, prize fund, labor cost, and hours.
- Daily email week-to-date, month-to-date, and year-to-date net against the
  snapshot day rollup.
- Completed week, month, quarter, and year email net, department groups, prize
  fund, labor cost, labor hours, and labor-day coverage against the same
  snapshot rollup.
- Email last-year bounds against `ly_bounds`. Current-period money is the
  match target; last-year email totals are not a separate money check.

Money from the email calculators is converted with the same cent rounding as
`scripts/business_review.py`. Department names use the public group labels
already stored on the snapshot.

## Sample set

The dates are real snapshot days, chosen to be repeatable:

- Range ends: 2023-01-01, 2026-12-16, 2026-12-17
- Year, leap-day, quarter, month, and week edges, including 2024-02-29,
  2025-12-18 / 2025-12-19 labor start, and 2026-12-13 / 2026-12-14
- Closed or zero days 2023-02-12 and 2026-11-26
- Completed periods: first in-range week 2023-W01, latest complete week
  2026-W50, cross-year weeks, leap February 2024, 2023 and 2024 years, 2025
  year, 2025-Q4, 2026-Q1, 2026-Q3, January 2023, November 2026, December 2025,
  January 2026

Incomplete current week, month, quarter, and year are not completed period
emails. Those spans are covered only through the daily running totals on the
sampled days.

## Observed result, 2026-12-18

448 checks, 0 failures. Result: match.

- Snapshot through 2026-12-17; POS generated 2026-12-18T04:31:33.065312
- Labor generated 2026-12-18T04:37:30.152391-08:00; `laborThrough` 2026-12-17
- 28 days and 20 completed periods
- 2025 year, 2025-Q4, and December 2025 labor cover 13 days, matching the
  email labor-day count. Labor history in this tree starts 2025-12-19.

## Gaps

- This is a sample, not every one of the 1,447 snapshot days.
- `labor.json` also contains 2026-12-18, which is after the snapshot through
  date and is outside the public day map.
- Periods that end before 2025-12-19 have no labor on either side.
- Partial 2025 labor is present and matched, but coverage is below a full
  year, quarter, or December.
- The first snapshot day is a Sunday, so the ISO week that contains
  2023-01-01 starts in 2022 and is not a completed in-range email week.
- Last-year sales, tips, refunds, bowling counts, findings text, and rendered
  email HTML are outside this check.
- No mail send, nightly job, payroll pull, or dashboard render was run.
