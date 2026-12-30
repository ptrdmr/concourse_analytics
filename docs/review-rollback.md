# Isolated rollback rehearsal

Verified in the isolated `concourse-review` worktree. This does not publish, deploy, or change `out/`. The checkpoint UI is read and copied into a temporary directory. Checkpoint JSON under `out/data` is not copied. Financial figures below are synthetic.

```powershell
node --experimental-strip-types --test C:/Users/PeteD/Documents/coding/concourse-review/tests/review-rollback.test.mjs
```

Failure handling for the publisher and the nightly control flow is in [review-recovery.md](review-recovery.md). Run that separately. Do not start from `run_nightly.ps1`.

## Observed result

December 18, 2026. One test passed (`duration_ms` 2954). Node printed its experimental type-stripping warning and a module-type warning for `app/lib/review.ts`. The run did not print fixture JSON, passcodes, or checkpoint file contents.

## What the rehearsal does

1. Build a synthetic Review v1 snapshot for `business_review.json` (the file the homepage loads): `version`, `through`, `start`, `generated`, `days`, `labels`, `laborSource`, `laborThrough`, and `pace`. One day, 2026-12-17. Cafe 800 and Bar 320 sum to net 1120. Prize fund is 90 and is not part of that net. `python -B` runs `scripts.publish_business_review.validate` on stdin. `rollup` from `app/lib/review.ts` returns net 1120.
2. Copy the stripped checkpoint UI (`out` except `out/data`) and that snapshot into a disposable prior tree.
3. Break the live copy: replace `index.html`, delete `explorer.html`, add synthetic `employees.json` and `tickets/2026-12.json`, and set the day net to 1800 while the groups still sum to 1120. `validate` and `rollup` both reject that candidate.
4. Restore the prior snapshot. Menu routes, including Bowling activity, match the checkpoint file bytes. `business_review.json` matches the prior text. The private names are gone.
5. Plant `employees.json` on a copy of that tree and run `scripts/strip_private_data.mjs` with the temp directory as the working directory. Published data is only `business_review.json`.
6. Pack synthetic manager and tip files from that temp `public/data` (empty JSON, not checkpoint data). `TIP_WORKSHEET_PASSCODE` must be set. A missing value returns 503. A wrong or blank passcode returns 401. The tip worksheet code returns `{ "ok": true }` from both `check=1` routes. Responses are `private, no-store`.
7. A rejected candidate does not write. The next healthy snapshot (Cafe 1000 and Bar 800, net 1800, prize still 90, new `generated`) passes `validate` and `rollup` and writes once. A later candidate whose groups no longer sum to net does not write. `index.html` stays the checkpoint hash.

## Limits

- No Git, network, `npm run build`, nightly job, SQL, payroll, email, or Netlify call.
- `out/` is not modified. The temp tree is deleted when the test ends.
- `validate` checks the public Review v1 shape. `rollup` checks the net for that one synthetic day. This is not a POS reconcile and does not run `publish()`.
- Passcode values in the test are literals for the fixture. Configure different real values before any release. Equal or blank manager/tip configuration stays unavailable.
- Static HTML is compared by hash. The test does not boot Next or a browser. Functions are the local handlers only.
- A wrong passcode waits about half a second inside the handler.
- Release still needs explicit approval. This rehearsal is not production acceptance.
