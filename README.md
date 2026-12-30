# Concourse Analytics

POS sales analytics for **Concourse Bowl-Bar-Grill** — food, bar, bowling, parties, league fees, and more. A Next.js dashboard backed by a Python ETL over Brunswick Sync POS journals.

One repo. The Next.js app and the nightly pipeline live here. JSON is generated in `public/data/` and committed; Netlify deploys from `main`.

Data span: **2023 → present**.

---

## Quick start (laptop)

```bash
# 1. POS CSVs in data/ (gitignored) — on the server the nightly writes these

# 2. Regenerate dashboard JSON
npm run etl
# or: python scripts/export_dashboards.py

# 3. Run the dashboard
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Dashboard pages

The nav groups pages by subject. Home is the logo and the Home link. Everything else is under **Reports & tools**. When adding a page, put it in the group whose question it answers and add it to `groups` in `app/components/Nav.tsx`.

| Route | Group | Description |
|-------|-------|-------------|
| `/` | Home | Overview — department KPIs and summary cards |
| `/explorer` | Sales & menu | Data Explorer — filters, trends, top items, calendar |
| `/dayparts` | Sales & menu | Time of Day — item sales by time of day (30-min buckets), day-of-week comparison, item/category filters |
| `/compare` | Sales & menu | Side-by-side period comparisons |
| `/specials` | Sales & menu | Seasonal packages and specialty cocktails |
| `/leagues` | Sales & menu | League fee and prize-fund review |
| `/bowling` | Sales & menu | Bowling activity |
| `/reservations` | Demand | Weekly party and lane booking trends, optional year-over-year |
| `/holidays` | Demand | Holiday year-over-year analysis |
| `/employees` | Staff | Employee sales, hours, and wage (from POS + 7shifts). Page data stays behind the manager passcode |
| `/gratuity` | Staff | Tip pool report by daypart and terminal house. Worksheet data stays behind the tip passcode |
| `/payments` | Transactions | Payment tender breakdown and daily trends |
| `/tickets` | Transactions | Ticket lookup by month and transaction ID. Ticket files stay behind the manager passcode |

The app reads static JSON from `public/data/`. The homepage loads `business_review.json`. No database required at request time. Published output is `out/` after the build strips private files. Do not serve the source `public/` directory as a preview.

## Review in this worktree

Use this section for the isolated review. Do not run the nightly, a deploy, or a production refresh from here. Release waits on explicit approval.

Manager reads and the tip worksheet both use `TIP_WORKSHEET_PASSCODE`. If that value is missing, manager access stays unavailable. The rehearsal uses its own literals and does not read site secrets.

```powershell
node --experimental-strip-types --test C:/Users/PeteD/Documents/coding/concourse-review/tests/review-rollback.test.mjs
```

Commands, observed results, and limits: [docs/review-rollback.md](docs/review-rollback.md). Publisher and nightly control-flow faults: [docs/review-recovery.md](docs/review-recovery.md). The checkpoint record is [docs/review-acceptance.md](docs/review-acceptance.md).

---

## Rebuild the server (disaster recovery)

This is the whole procedure. There is no second folder to copy.

1. `git clone https://github.com/ptrdmr/concourse_analytics.git C:\repos\concourse_analytics`
2. Copy `.env.example` to `.env` and fill in `SQL_PASSWORD`, the 7shifts variables, and `LEADS_LANE_SYNC_SECRET`. Never commit `.env`.
3. `py -3 -m pip install -r requirements.txt`
4. `powershell -ExecutionPolicy Bypass -File register_task.ps1`
5. `powershell -ExecutionPolicy Bypass -File register_lane_task.ps1`

Git credentials must already be stored (fine-grained PAT). The first `git push` from this clone prompts; Git Credential Manager keeps them for the unattended nightly.

Do **not** hand-edit files on the server. A dirty working tree **aborts the nightly**. Edit on the workstation, push, and let the 05:30 job pull.

On the workstation clone, once: `git config pull.rebase true`. The server pushes a `chore(data)` commit around 05:30, so most mornings you start one commit behind.

---

## Prerequisites (SYNCSERVER)

| Component | Notes |
|-----------|-------|
| **Python 3.10+** | Add to PATH; `py -3` also works |
| **ODBC Driver 18 for SQL Server** | [Microsoft download](https://learn.microsoft.com/en-us/sql/connect/odbc/download-odbc-driver-for-sql-server) |
| **Git for Windows** | Includes Git Credential Manager |
| **SQL login** | `concourse_readonly` with `db_datareader` on `SyncJournal` + `Sync` |
| **Node.js** | Only for local dashboard work, not for the nightly |

## Configure secrets

```powershell
cd C:\repos\concourse_analytics
copy .env.example .env
notepad .env
```

Fill in:

- `SQL_PASSWORD` — `concourse_readonly` password (store in password manager)
- `SEVENSHIFTS_TOKEN` — 7shifts REST API bearer token
- `SEVENSHIFTS_COMPANY_ID` — 7shifts company id
- `SEVENSHIFTS_TIMEZONE` — `America/Los_Angeles`
- `SEVENSHIFTS_PULL_DAYS` — `365`, and see the warning below
- `LEADS_LANE_SYNC_SECRET` — same value as Netlify `LANE_SYNC_SECRET` on the leads site. `LEADS_LANE_SYNC_URL` is already set in the example.

`SEVENSHIFTS_GUID` is optional; the pull resolves it from `/companies` when blank.

> `SEVENSHIFTS_PULL_DAYS` is the **entire published labor history, not a nightly
> increment**. `labor.json` is rewritten in full every run and never merged
> with the existing file, so lowering this to a number that looks like a sensible
> delta (30, 90) silently deletes months of history from the live dashboard.
> `run_nightly.ps1` refuses to publish a `labor.json` with fewer than 300 days.

### GitHub authentication (fine-grained PAT)

Do **not** paste the token into chat or commit it.

1. GitHub → **Settings** → **Developer settings** → **Fine-grained tokens** → **Generate**
2. Name: `syncserver-dashboard-push`
3. Repository access: **Only** `concourse_analytics`
4. Permissions: **Contents: Read and write** (+ Metadata is auto-added)
5. Copy token → password manager only

On the server, the first `git push` will prompt:

- **Username:** your GitHub username
- **Password:** paste the **token** (not your GitHub password)

---

## Verification (do this before automation)

Run in order. Do not schedule the task until reconcile passes.

### A. Test DB connection

```powershell
py -3 -c "from scripts.db import connect; c=connect(); print('OK'); c.close()"
```

If SSL/certificate errors appear, the connection string already uses `TrustServerCertificate=yes`. In SSMS, also check **Trust server certificate** when connecting via SQL auth.

### B. Optional: re-verify enum map

```powershell
py -3 scripts/derive_enums.py --reference-csv path\to\manual_2026.csv --write
```

The repo ships with a pre-verified `config/enum_map.json`.

### C. Bulk pull (initial history)

Default span: **2023 → current year**.

```powershell
py -3 scripts/pull_journal.py --bulk
```

Writes `data/2023.csv`, `data/2024.csv`, … through the current year. Filter rule: `TransactionFiscalDate` per calendar year (matches Office exports). CSVs stay on the server and are gitignored.

### D. Reconcile against a manual export

```powershell
py -3 scripts/reconcile_pull.py --pulled data/2026.csv --reference path\to\manual_2026.csv
```

**PASS** = same row keys and fields. Fix mapping in `config/enum_map.json` if not.

### E. Run ETL locally

```powershell
py -3 scripts/export_dashboards.py
py -3 scripts/generate_specialty_cocktails_json.py
```

### E2. Compare generated JSON against what is already published

```powershell
py -3 scripts/compare_json.py --published path\to\snapshot\of\public\data
```

Every difference should be explainable before you push. Expected results:

- **Differing, timestamp only** — files carrying a `generatedAt` field.
- **Differing, tie ordering** — `intraday/voids/*` may order rows that share a date, slot and item differently. Same content.
- **Anything else** — investigate before pushing.

`bowling_forecast.json` is computed in-process by the ETL (level + seasonal blend from POS CSVs). `holiday_analysis.json` needs `scripts/holiday_analysis.py` plus the `holidays` package.

### E3. 7shifts labor and employee merge

```powershell
py -3 scripts/pull_7shifts_labor.py
py -3 scripts/build_employees.py
```

`pull_7shifts_labor.py` writes `labor.json`, `labor_intraday.json` and `_employees_labor.json`. `build_employees.py` then merges `_employees_pos.json` (from the ETL) with `_employees_labor.json` to produce `employees.json`, so it must run **after** the ETL.

**Check `source=` in the output.** The pull prefers the 7shifts *Daily Sales & Labor* report. If that endpoint returns 403 or 404 the script **silently falls back** to estimating cost from time punches, and still exits 0. `run_nightly.ps1` logs `Labor source=report` on the good path and a loud `WARN` otherwise.

> **The `MISMATCH` line on 2026-06-17 is expected.** The script self-checks that date against a hardcoded $2,829 recorded from the 7shifts website, but the report returns $2,912.98, so it prints `MISMATCH` on every run. Since `source=report` means the figure is 7shifts' own, the hardcoded target is treated as stale. Do not chase this.

Anyone showing sales but zero hours needs a line in `config/employee_map.txt`.

### E4. Daily review email

After the push, `scripts/daily_review.py` emails the previous business day to the addresses in `DAILY_REVIEW_TO`. It reads the JSON just written under `public/data`. It does not query SQL.

The message is plain Markdown plus an HTML version with inline styles, sent from `concoursebowling@gmail.com` through Gmail. A copy is kept in `reports/daily_review/` (gitignored, so it cannot trip the next night's dirty-tree check).

One-time setup on that Gmail account:

1. Turn on 2-Step Verification. Gmail will not create an app password without it.
2. Google Account → Security → App passwords → name it `syncserver-daily-review`.
3. Put the 16-character password in SYNCSERVER's `.env` as `GMAIL_APP_PASSWORD`. If it leaks, revoke that app password. The account password stays put.
4. Set `DAILY_REVIEW_TO` to the comma-separated recipient list.
5. Leave `DAILY_REVIEW_ENABLED=0` until a preview looks right.

```powershell
py -3 scripts/daily_review.py --date 2026-10-07 --preview
# open reports/preview/2026-10-07.html
py -3 scripts/daily_review.py --date 2026-10-07 --to you@example.com
```

`--to` sends even while the switch is off. Set `DAILY_REVIEW_ENABLED=1` only after that test lands. A rehearsal (`run_nightly.ps1 -SkipPush`) writes a preview and does not send.

What the email contains, in one column so it reads on a phone:

- Net sales in large type, compared with the same weekday last year only. Labor (cost and % of sales) and tips sit under that as two lines. There is no same-calendar-date comparison, and labor is not compared with last year. Labor % divides by net sales, so league-heavy stretches pull the percentage down.
- One department table: Cafe (the Food department), Bar, Bowling, Parties, Leagues (fees + lineage) and Other. League prize fund is a side note, not part of net sales. That is the same rule as the Overview page.
- A short details block: bowling games, lane hours, shoe rentals and online reservations on one line; top sellers by name; week, month and year to date on one line; hours by the role punched that day. Lane hours are Time Bowling quantity divided by 60. The POS stores that quantity in minutes.
- A Needs Attention block: labor above 35% of sales; a department (Cafe, Bar or Bowling) down more than 40% against last year when last year was at least $200; adjustments and refunds of $470 or more; tip % outside 3–10% of sales; labor missing or estimated; an employee who rang at least $25 and did not clock in, but who did clock in sometime in the prior 28 days. People who never clock in are not listed. Leagues, Parties and Other are not drop-flagged. Thresholds live in `config/daily_review.json`.

Role hours come from each punch's role, stored as `byRole` on the employee day. One nightly 7shifts pull fills that for the year already on file. Until then the email falls back to the older role list.

A closed day (fresh POS data, zero sales) sends nothing. If the nightly fails, the email is only a banner, unless the POS file for that morning is already in place, in which case the numbers go out with the banner on top. A failed 7shifts pull shows labor as unavailable. It never repeats the previous day's labor.

### E5. Week, month, quarter, and year emails

After the daily review, `scripts/period_review.py --due` sends whichever of those periods just ended. Same Gmail account, same JSON, no SQL. A send failure is a warning and does not fail the night. A failed nightly does not attempt these; the next successful morning catches up, as long as the period ended within the last 7 days. That window is also why turning this on does not dump last quarter and last year on the first run.

`PERIOD_REVIEW_TO` falls back to `DAILY_REVIEW_TO`. Leave `PERIOD_REVIEW_ENABLED=0` until a preview looks right. Set optional `DASHBOARD_URL` and the footer links to it.

```powershell
py -3 scripts/period_review.py --period week --as-of 2026-10-12 --preview
py -3 scripts/period_review.py --period month --as-of 2026-09-30 --preview
py -3 scripts/period_review.py --period quarter --as-of 2026-09-30 --preview
py -3 scripts/period_review.py --period year --as-of 2025-12-31 --preview
# open reports/preview/<label>.html
py -3 scripts/period_review.py --period month --as-of 2026-09-30 --to you@example.com
```

`--as-of` is the review date, and the email is the period that had finished by then. `--to` sends while the switch is off and does not mark the period sent, so the real one still goes out. Copies land in `reports/period_review/` (gitignored).

What each email contains, shortest at the top:

- The period total, compared with the same calendar period last year. Weeks use the same ISO week number. There is no last-year labor comparison.
- A short paragraph, at most five sentences: what moved the total, an extra Saturday, a streak such as a second month down vs last year, a record since 2023. Quiet periods say so in one line instead of filling space.
- Needs Attention, capped at five items. Thresholds are per period in `config/daily_review.json` and were set against 2023–2026 history so a department flags about one period in ten, not most of them. Week: Cafe, Bar, or Bowling down more than 20% vs last year when last year was at least $1,000, labor above 35%, adjustments and refunds of $2,000 or more. Month: 12%, $4,000, labor above 33%, refunds $7,400. Quarter: 10%, $12,000, labor above 32%, refunds $21,200. Year: 5%, $50,000, labor above 32%, refunds $90,000. Tips outside 3–10% flag in every period. A department down vs last year for three periods, even when none of them crossed the line, is flagged as a slow decline.
- One line of key numbers, then the department table, a short breakdown (the week by day, the month's busiest and quietest day, the quarter or year by month), top sellers, and labor by role except on the weekly email.

```powershell
py -3 scripts/period_review.py --due
```

That is what the nightly runs. The week goes out on Monday morning. The month goes out on the 1st, the quarter on Jan 1, Apr 1, Jul 1, and Oct 1, and the year on Jan 1. If that morning's run failed, the next successful run within 7 days sends it.

### F. End-to-end rehearsal (no push)

```powershell
powershell -ExecutionPolicy Bypass -File run_nightly.ps1 -SkipPush
```

The job **pulls first**. A dirty tree or a failed pull aborts the whole run so yesterday's published JSON stays put.

`tests/test_git_push.ps1` covers a clean push, a remote-ahead rebase, a genuine conflict, the upfront pull, and a dirty-tree abort:

```powershell
powershell -ExecutionPolicy Bypass -File tests\test_git_push.ps1
```

### G. Register scheduled task

```powershell
powershell -ExecutionPolicy Bypass -File register_task.ps1
```

Default: daily **5:30 AM** (after the 4 AM business-day cutoff).
Logs: `logs/nightly_YYYYMMDD_HHMMSS.log`

Do **not** move this to 5:00 AM. SYNCSERVER reboots every morning between 05:00:01 and 05:00:49, and a run starting at 05:00 is killed mid-flight — it shows up as `LastTaskResult 267014` (`SCHED_S_TASK_TERMINATED`) and a truncated log of 100-200 bytes instead of the usual ~760. SQL Server is back and accepting connections by about 05:02.

### H. Register the lane chart task

Posts the POS lane book to the leads site every 10 minutes. This task only runs `scripts/push_lane_chart.py`. It does not pull, commit, or push, so it cannot dirty the tree the nightly refuses to publish from.

The 05:30 nightly still posts the book once. If this task is stopped, that morning post is the backup.

```powershell
powershell -ExecutionPolicy Bypass -File register_lane_task.ps1
```

Task name: `Concourse Lane Chart`. It runs while logged off, skips a new start if the previous one is still going, and is stopped if a run exceeds 8 minutes. A start missed during the 05:00 reboot runs when the machine is back.

Logs: `logs/lane_chart_YYYYMMDD.log` (one file per day).

```powershell
Start-ScheduledTask -TaskName 'Concourse Lane Chart'
Get-ScheduledTaskInfo -TaskName 'Concourse Lane Chart'   # LastTaskResult 0 = success
```

Requires `LEADS_LANE_SYNC_URL` and `LEADS_LANE_SYNC_SECRET` in `.env`.

---

## Nightly behavior

1. `git pull --rebase` (aborts if the tree is dirty or the pull fails)
2. Refresh the current-year POS CSV (`--nightly`; in January, also the prior year)
3. ETL + specialty cocktails JSON + 7shifts labor + employee merge
4. Fail if anything outside `public/data` changed
5. `git add public/data`, commit `chore(data): nightly refresh YYYY-MM-DD`, rebase onto `origin/main` if needed, push
6. Email the daily review, then any week, month, quarter, or year review that just ended. A send failure is logged and does not fail the night. If an earlier step threw, the daily email is a "data incomplete" banner instead. The period emails wait for the next successful night.

Netlify builds with `npm run build` only. It never runs Python.

| Mode | What it exports |
|------|-----------------|
| `--nightly` (scheduled) | Current fiscal year CSV, full re-export. In **January**, also re-exports the prior year. |
| `--bulk` (one-time) | All years from `START_DATE` through current year |
| `--year 2026` | Single year |

---

## Data

CSV files are **not committed**. On the server they live in `data/`:

```
data/
├── 2023.csv
├── 2024.csv
├── 2025.csv
├── 2026.csv
└── ...
```

**Business day:** sales before 4:00 AM roll to the previous calendar day.

**Modifiers:** modifier revenue is rolled into parent product totals (no double-counting).

### Key ETL outputs

| Path | Contents |
|------|----------|
| `public/data/transactions.json` | Item × business-day aggregates (all departments) |
| `public/data/summary.json` | Department KPIs and date ranges |
| `public/data/intraday/{dept}/YYYY.json` | Item × date × 30-min slot (Dayparts page) |
| `public/data/intraday/index.json` | Intraday catalog (departments, years) |
| `public/data/tickets/YYYY-MM.json` | Full ticket receipts by month |
| `public/data/payments.json` | Payment type breakdown |
| `public/data/bowling_forecast.json` | Bowling forecast vs actuals |
| `public/data/holiday_analysis.json` | Holiday YoY analysis |
| `public/data/labor.json` | Daily labor cost and hours from 7shifts |

---

## Project structure

```
├── app/                  # Next.js 15 dashboard (App Router)
├── config/               # Category overrides, enum map, cocktail list, employee map
├── data/                 # POS CSV exports (gitignored, server-local)
├── logs/                 # Nightly and lane-chart logs (gitignored)
├── public/data/          # Generated JSON (committed, what Netlify serves)
├── scripts/              # Python ETL, journal pull, 7shifts, analysis
├── tests/                # Push/rebase/pull fixtures
├── run_nightly.ps1       # Orchestrator
├── register_task.ps1     # Nightly Task Scheduler setup
├── run_lane_chart.ps1    # POS lane book to the leads site
├── register_lane_task.ps1 # Every-10-minute lane task
└── netlify/functions/    # Serverless chat (optional)
```

## Stack

- **Frontend:** Next.js 15, React 19, Tailwind CSS, Recharts
- **ETL / nightly:** Python 3, PowerShell, Git
- **Deploy:** Static export to Netlify (`npm run build`)

## Scripts

### Dashboard ETL

```bash
npm run etl
```

### Other Python scripts

```bash
python scripts/pull_journal.py --nightly
python scripts/export_clean_csv.py
python scripts/forecast_food_sales.py
python scripts/forecast_bar_sales.py
python scripts/build_dashboard.py        # needs matplotlib
python scripts/build_bar_dashboard.py    # needs matplotlib
python scripts/reconcile_day.py
python scripts/reconcile_month.py
python scripts/daily_review.py --preview
python scripts/derive_review_thresholds.py
```

### npm scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start dev server |
| `npm run build` | Production build |
| `npm run etl` | Run full ETL pipeline |
| `npm run labor` | Pull 7shifts labor into `public/data/labor.json` |
| `npm run specialty` | Regenerate specialty cocktails JSON |

---

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| `SQL_PASSWORD is not set` | Create `.env` from `.env.example` |
| `No ODBC driver found` | Install ODBC Driver 18 for SQL Server |
| Certificate / SSL error | Already handled in `db.py`; also trust cert in SSMS |
| `Unmapped ItemType code` | Run `derive_enums.py` or update `config/enum_map.json` |
| Reconcile fails on Ended/Shift columns | DB column mapping may need tweak — check `pull_journal.py` |
| `git push` auth fails | Re-enter PAT via Credential Manager; confirm token not expired |
| `working tree is dirty` | Someone edited files on the server. Commit/stash/reset, or copy the edit to the workstation and push from there |
| `git pull --rebase ... failed` | Conflict or network. Yesterday's JSON is still published. Resolve by hand, then rerun |
| `changes outside public/data` | A script or a hand-edit touched source. The nightly will not sweep that into the data commit |
| `rebase ... conflicted and was aborted` | Front-end work and the nightly both changed the same file under `public/data`. Ordinary front-end commits are absorbed; a conflict means published JSON was hand-edited |
| `FAIL: missing SEVENSHIFTS_TOKEN` | Variable absent from `.env` |
| `FAIL: 401 Unauthorized` | 7shifts token expired or revoked — regenerate in 7shifts admin |
| `Missing dependency` on `requests` | `py -3 -m pip install -r requirements.txt` |
| `WARN: 7shifts labor pull failed` | Working as designed: POS data still published and the previous labor JSON ships |
| Lane chart `LastTaskResult` is not 0 | Read `logs/lane_chart_YYYYMMDD.log`. The 05:30 nightly still posts a book if this task is down |
| `WARN: labor source is 'punches_estimated'` | 7shifts plan no longer exposes the Daily Sales & Labor report |
| `WARN: labor.json has only N days` | `SEVENSHIFTS_PULL_DAYS` was lowered; publishing was refused to protect history |
| Employee shows sales but zero hours | Missing or wrong line in `config/employee_map.txt` |
| Labor JSON reverts every morning | Something other than this server is also writing `public/data` |
| Daily review did not arrive | `DAILY_REVIEW_ENABLED` is not `1`, or `GMAIL_APP_PASSWORD` is missing. A closed day (zero sales) also sends nothing |
| Daily review says data incomplete | The nightly failed before the POS JSON was refreshed. The log line above the email has the reason |
| Period review did not arrive | The period ended more than 7 days ago, it was already sent, or `PERIOD_REVIEW_ENABLED` is not `1`. A closed period (every day dark) also sends nothing |

### Check earliest data in DB

```sql
USE SyncJournal;
SELECT MIN(TransactionFiscalDate), MAX(TransactionFiscalDate), COUNT(*) FROM dbo.TRNJournalLogs;
```

To include 2022 bowling-only history, set `START_DATE=2022-01-01` in `.env` and run `--bulk` again.

---

## Safety

- Uses **read-only** SQL login only (`concourse_readonly` / `db_datareader`)
- Queries use `WITH (NOLOCK)` — no write locks on live POS tables
- Run after close (5:30 AM default, after the SYNCSERVER reboot window)
- Manual Office export remains a fallback: drop CSVs in `data/` and run ETL manually
- Reconcile before trusting automation
