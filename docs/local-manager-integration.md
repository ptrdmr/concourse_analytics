# Local manager and tip integration check

Repeatable offline check in the isolated `concourse-review` worktree. It calls the real `netlify/functions/manager-data.mts` and `netlify/functions/tip-data.mts` handlers against synthetic gzip fixtures and a fake `Netlify.env`. The sanitized export stays on `http://127.0.0.1:4179`. Edge loads that preview through Playwright from `concourse-review-deps`. Outgoing routes are intercepted. Repo `netlify/manager-data` and `netlify/tip-data` bundles are not opened.

The preview must already be running. This check does not build, deploy, or start a server.

```powershell
node --experimental-strip-types C:/Users/PeteD/Documents/coding/concourse-review/tests/local-manager-integration.mjs
```

Working directory: `C:/Users/PeteD/Documents/coding/concourse-review`.

## Observed result

December 18, 2026. The command exited 0 in about 10 seconds. Node printed its experimental type-stripping warning. The run printed fixture markers and request evidence, not passcodes or bundle contents.

Existing checks run first, same day:

- Node review tests (`tests/*.test.mjs` listed in the review set, plus `app/lib/booking-pace.test.ts` and `app/lib/tips/engine.test.ts`): 61 passed.
- `node tests/review-browser.cjs`: passed against the same preview. That older check still fulfills manager gzip in the page; it does not call the Netlify handlers.
- `python -m unittest discover -s tests -q`: 61 ran; `test_daily_review` and `test_period_review` failed to import because `markdown` is not installed in this environment.

## What the check does

1. Confirm `out/data` has no private names, the preview returns 404 for those `/data/` URLs, and `/data/business_review.json` still returns 200.
2. Write synthetic manager and tip gzip files under a temporary directory, `chdir` there, and set fake env values that are distinct fixture literals.
3. Import the handlers only after that `chdir`, so `process.cwd()` finds the synthetic `months.json.gz` and `gratuity.json.gz` first. Each authorized manager body is compared by SHA-256 to the fixture file, which fails if the handler fell back to a repo bundle.
4. Read permissions: missing or equal manager/tip configuration returns 503. A blank header, the other role’s code, or a wrong code returns 401. Each correct code returns `{ "ok": true }` on `check=1`. Invalid manager file or part returns 400. A missing manager month returns 404. Tip `month=2026-1` returns 400. Responses stay `private, no-store`. Manager bodies are gzip bytes with no `Content-Encoding`. Tip bodies are gunzipped JSON from the handler.
5. Edge, channel `msedge`: intercept every request. Abort anything that is not `127.0.0.1`, `data:`, or `blob:`. Forward `/api/manager-data` and `/api/tip-data` to the real handlers. `/api/tip-worksheet` GET returns an empty synthetic JSON body so the page does not call Netlify Blobs.
6. Locked Ticket Lookup, Employees, and Booking pace make no `file=` or `check=` calls. The tip code is rejected on the manager form. After the manager code, the browser gunzips the handler bytes and shows `SYN-INT-REFUND`, Synthetic Integrator, and Synthetic Integration Party. Lock returns the passcode form.
7. Locked Gratuity makes no tip file or month calls. The manager code is rejected. After the tip code, POS records shows Synthetic Tipper from the handler’s gratuity JSON. Lock returns the locked screen.
8. No private static URL is requested. No request leaves `127.0.0.1`. The temp fixture directory is deleted when the process ends.

## Limits

- Static preview cannot host Netlify functions. The handlers run in the Node test process; Playwright fulfills the browser calls with those handler responses.
- Tip worksheet persistence is not exercised. Blobs, payroll save, and production passcodes are out of scope.
- Multipart manager reads above 3,000,000 bytes are covered by `tests/manager-data.test.mjs`, not by this browser path. These fixtures fit in one part.
- Wrong codes wait about half a second inside the handlers. The browser console records those expected 401s.
- This is not a POS reconcile, a live payroll run, or release acceptance. Configure different real `MANAGER_READ_PASSCODE` and `TIP_WORKSHEET_PASSCODE` values only when a release is approved.
