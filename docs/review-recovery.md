# Optional business review recovery rehearsal

Verified December 18, 2026 in the isolated `concourse-review` worktree. From that
directory, run only the test entry points below. The nightly script itself is
not a test entry point, even with `-SkipPush`.

```powershell
$env:PYTHONPATH='../concourse-review-deps'
$tests = 'C:/Users/PeteD/Documents/coding/concourse-review/tests'
python -B -m unittest discover -s $tests -p test_publish_business_review.py -b -v
python -B -m unittest discover -s $tests -p test_review_recovery.py -b -v
powershell -NoProfile -NonInteractive -File "$tests/test_review_recovery.ps1"
```

## Observed results

- Publisher: 9 tests passed. Disposable generator scripts exercised missing
  script/output, bad contracts, missing or invalid POS metadata, incomplete
  dates, nonzero exit after writing, and a real 0.3-second subprocess timeout.
- Manual refresh: 1 test passed with six failure/recovery pairs. Missing output,
  wrong date range, old same-day timestamp, missing interior day, malformed JSON
  and a simulated timeout after writing all left the previous valid snapshot
  byte-for-byte intact. Each next healthy refresh replaced it exactly once.
  The POS summary stayed unchanged and staging was empty after every attempt.
  Each trace contained one ETL, validation, generation, Git status, add and
  commit in order. The test runs `refresh_dashboard.main()` and the real
  publisher with fixture paths, a stub POS validator and recorded subprocesses.
- Nightly control flow: four traces passed (nonzero, healthy, thrown launch
  error, healthy). Each fault produced one review warning; healthy runs produced
  none. Every trace returned success with one pull, journal, ETL, specialty
  export, labor pull and validation, employee merge, review, lane push, each
  expected Git check/write, daily email and due-period email command. No
  failed-run notification was requested.

## Boundaries

The PowerShell harness parses the two step functions and outer try/catch,
redirects command tokens to recorders or no-ops before evaluation, and rejects
unknown commands. It models changed data and healthy labor. No actual Git, SQL,
payroll/labor, lane, notification or email job runs. The two suites meet at
the publisher's exit-code contract; they do not launch nightly or test delivery,
remote effects, concurrent runs, or recipient-level deduplication. Counts are
per refresh, not across separate scheduled invocations.

Freshness means matching the current POS `summary.json` date range and exact
generation timestamp. This catches an earlier export of the same business day,
but does not prove that POS itself is current. A rejected candidate leaves the
prior snapshot in place; without a prior snapshot the review remains absent
until a successful refresh.
