# Review acceptance record

Baseline `17b5df4`, before application changes, 2026-12-18. Synthetic fixtures only.

- `python -m unittest discover -s tests -q`: 80 passed with Markdown and holidays installed. The unavailable booking database warning is from the fallback fixture.
- `node --experimental-strip-types --test app/lib/booking-pace.test.ts app/lib/tips/engine.test.ts`: 33 passed including as-of cutoffs and worksheet calculations.
- `powershell -NoProfile -ExecutionPolicy Bypass -File tests/test_git_push.ps1`: all five disposable local Git scenarios passed.

Preserve the assertions in `tests/test_daily_review.py`: net 1120 vs 1800 (-680), 90 prize fund excluded, 40 games, two lane hours, two parties. Closed days skip delivery; missing labor preserves sales but flags coverage. In `tests/test_period_review.py` the cross-month week has net 200, prize 15, two refund tickets and 2/7 labor days. Booking pace stops at the as-of date, not month end.

Existing discrepancies: Overview uses the preceding period instead of email comparison dates, counts product rows as tickets, and substitutes zero for missing labor. Hourly data omits deductions and untimed rows. Do not use those displays as financial truth. Keep email fixtures unchanged. No production send, live payroll or deployment tested.

## Local checkpoint, 2026-12-18

- 92 Python and 45 Node tests passed including the new synthetic publisher, access, financial and navigation cases. `npm run build` completed, including private output stripping and separate manager and tip bundles. `MANAGER_READ_PASSCODE` and `TIP_WORKSHEET_PASSCODE` must be configured separately before release. Static preview cannot run Netlify functions. Do not serve the source `public/` directory as a preview.
- Verified exported homepage in Edge at 1366 and 390 CSS pixels, with keyboard department activation, four Back steps and switch to Week. Only business_review.json loaded initially under /data; opening Cafe loaded transactions and summary. No horizontal page overflow. Repeat on the default date and `/?kind=Day&from=2026-12-15&to=2026-12-15`. For the latter, compare with 2025-12-16: Cafe → Beverages (-554.70) → Unlimited Soda (-360.00) → date (0 vs 360). These are recorded sales, not causal claims.
- Isolated failure rehearsal is recorded in `docs/review-recovery.md`. Isolated rollback rehearsal is recorded in `docs/review-rollback.md`. Still required: design approval, remaining report work, authorized integration checks, and explicit release approval. This checkpoint is not production acceptance.

## Local browser, 2026-12-18

`node tests/review-browser.cjs` against the already-running sanitized export at `http://127.0.0.1:4179`, Playwright from `concourse-review-deps`, Edge channel `msedge`. Manager responses were synthetic gzip fulfilled in the page. No request left `127.0.0.1`. No private static URL (`employees`, `booking_pace`, `tickets`, `tips`, `punches`) was requested. Locked screens made no `file=` or `check=` calls. After the synthetic unlock, each page showed its marker, then Lock returned the passcode form with no further `file=` calls.

- Day `/?kind=Day&from=2026-12-14&to=2026-12-14`: “Labor exceeded” (`#labor`) scrolled the labor section into view. “Review reservations” opened `/reservations?view=pace&month=2027-01` and stayed locked. “Adjustments and refunds” opened `/tickets?from=2026-12-14&to=2026-12-14&refunds=1` and stayed locked, with no `file=` call before unlock. The synthetic refund ticket is dated 2026-12-14 (`SYN-REFUND`).
- From that day’s Tools navigation, with no page or console runtime errors: Bowling activity `/bowling?kind=Day&from=2026-12-14&to=2026-12-14` showed Dec 14, 2026. Leagues `/leagues?from=2026-12-14&to=2026-12-14&bFrom=2025-12-15&bTo=2025-12-15&kind=Day` showed 2026-12-14. Payments `/payments?from=2026-12-14&to=2026-12-14&bFrom=2025-12-15&bTo=2025-12-15&kind=Day&mode=range` showed 2026-12-14 in range mode.
- Direct routes after unlock only: that refunds URL showed `SYN-REFUND` with “Refund tickets only” checked; `/employees` showed Synthetic Staff; pace showed Synthetic Party for month `2027-01`.
- Limits: the preview does not run the manager function. This did not exercise a real passcode, payroll, or production. Not release acceptance.
