/**
 * Offline integration check: real manager-data and tip-data handlers,
 * synthetic gzip fixtures, fake Netlify env, sanitized preview at 4179.
 * Does not read repo manager-data or tip-data bundles.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

const require = createRequire('C:/Users/PeteD/Documents/coding/concourse-review-deps/package.json');
const { chromium } = require('playwright');

const BASE = 'http://127.0.0.1:4179';
const MANAGER_CODE = 'synthetic-manager-read';
const TIP_CODE = 'synthetic-tip-read';
const REPO = fileURLToPath(new URL('..', import.meta.url));
const PRIVATE = /\/data\/(employees|booking_pace|punches|tips|tickets|gratuity|service_charges)(\/|\.json)/;
const PRIVATE_URLS = [
  '/data/employees.json',
  '/data/booking_pace.json',
  '/data/tickets/months.json',
  '/data/tickets/2026-12.json',
  '/data/tips/months.json',
  '/data/tips/2026-12.json',
  '/data/punches.json',
  '/data/gratuity.json',
  '/data/service_charges.json',
];

const day = {
  sales: 40,
  tickets: 1,
  gratuity: 0,
  serviceChargeVip: 0,
  serviceChargeParty: 0,
  serviceChargeOther: 0,
  hours: 2,
  laborCost: 30,
  scheduledShifts: 1,
  lateMinutes: 0,
  noShow: 0,
};

const managerFiles = {
  months: ['2026-12'],
  '2026-12': [{
    txnId: 'SYN-INT-REFUND',
    date: '2026-12-14',
    time: '12:00',
    closedTime: '12:05',
    total: -12.5,
    user: 'Synthetic',
    terminal: 'T1',
    type: 'Refund',
    items: [],
  }],
  employees: {
    generatedAt: '2026-12-18T00:00:00Z',
    dateRange: ['2026-12-01', '2026-12-31'],
    laborDateRange: ['2026-12-01', '2026-12-31'],
    employees: [{
      id: 'syn-int-1',
      displayName: 'Synthetic Integrator',
      posNames: ['Synthetic'],
      sevenShiftsUserId: null,
      roles: ['Server'],
      wage: 0,
      hiredAt: '2026-01-01',
      active: true,
      days: { '2026-12-15': day },
      deptMix: { Cafe: 40 },
      topItems: [],
    }],
  },
  booking_pace: {
    generatedAt: '2026-12-18T00:00:00Z',
    dataThrough: '2026-12-15',
    dbStatus: 'synthetic',
    dbAsOf: '2026-12-15',
    unknownEvent: { count: 0, amount: 0 },
    conflicts: 0,
    payments: [{
      txnId: 'SYN-INT-PACE',
      paid: '2026-12-01',
      amount: 25,
      accountId: null,
      party: 'Synthetic Integration Party',
      isFirstPayment: true,
      event: '2027-01-15',
      eventSource: 'synthetic',
      eventConflict: false,
      group: 'Parties',
      type: 'Party',
      status: 'booked',
    }],
  },
};

const tipFiles = {
  'tips/months.json': ['2026-12'],
  'tips/2026-12.json': {
    generatedAt: '2026-12-18T00:00:00Z',
    month: '2026-12',
    rules: {
      daypartHour: 17,
      businessDayCutoffHour: 4,
      floorPercent: 10,
      kitchenPercent: 10,
      coordinatorPercent: 60,
      bartenderSalesPercent: 10,
      pools: {
        bar: ['Bartender', 'Server'],
        cafe: ['Cafe Front'],
        coordinator: ['Party Server'],
        floor: ['Front Desk', 'Scoretech'],
        kitchen: ['Dish/Prep', 'Line', 'Prep/Pizza'],
      },
      partyBartenderRoles: ['Bartender'],
    },
    directory: [{
      id: 'syn-tip-1',
      name: 'Synthetic Tipper',
      posNames: ['Synthetic Tipper'],
      userId: null,
    }],
    days: {
      '2026-12-14': { tabs: [], punches: [], reservations: [] },
      '2026-12-18': { tabs: [], punches: [], reservations: [] },
    },
  },
  'gratuity.json': {
    generatedAt: '2026-12-18T00:00:00Z',
    daypartHour: 17,
    dates: {
      '2026-12-14': {
        pre17: { Bar: { 'Synthetic Tipper': 12.5 }, Cafe: {}, Other: {} },
        post17: { Bar: {}, Cafe: {}, Other: {} },
        meta: { lines: 1, zeroLines: 0, tipOut: 0, unmappedTerminals: [] },
      },
    },
  },
  'service_charges.json': {
    generatedAt: '2026-12-18T00:00:00Z',
    tabs: [{
      date: '2026-12-14',
      time: '18:00',
      txnId: 'SYN-INT-SC',
      party: 'Synthetic Charge Party',
      accountNames: [],
      partyTypes: [],
      chargeType: 'party',
      server: 'Synthetic Tipper',
      terminal: 'BAR1',
      charges: {},
      serviceCharge: 8,
      gratuity: 0,
      tabTotal: 40,
      accountApplied: 0,
    }],
    meta: { cancelledSkipped: 0, noAccount: 0, multiAccount: 0 },
  },
};

function gzipJson(value) {
  return gzipSync(Buffer.from(JSON.stringify(value)));
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function writeGzip(file, value) {
  await mkdir(dirname(file), { recursive: true });
  const packed = gzipJson(value);
  await writeFile(file, packed);
  return packed;
}

async function callHandler(handler, url, headers = {}, method = 'GET') {
  return handler(new Request(url, { method, headers }), {});
}

async function fulfillFromHandler(route, handler) {
  const incoming = route.request();
  const headers = new Headers();
  for (const [key, value] of Object.entries(incoming.headers())) headers.set(key, value);
  const response = await handler(new Request(incoming.url(), {
    method: incoming.method(),
    headers,
  }), {});
  const body = Buffer.from(await response.arrayBuffer());
  const outHeaders = {};
  response.headers.forEach((value, key) => {
    outHeaders[key] = value;
  });
  await route.fulfill({ status: response.status, headers: outHeaders, body });
  return { status: response.status, headers: outHeaders, body };
}

async function main() {
  const preview = await fetch(BASE + '/');
  assert.equal(preview.status, 200, 'sanitized preview must already be running at ' + BASE);

  const published = await readdir(join(REPO, 'out', 'data'));
  for (const name of ['employees.json', 'booking_pace.json', 'tickets', 'tips', 'punches.json', 'gratuity.json', 'service_charges.json']) {
    assert.equal(published.includes(name), false, 'published out/data still has ' + name);
  }
  for (const path of PRIVATE_URLS) {
    const res = await fetch(BASE + path);
    assert.equal(res.status, 404, path);
  }
  const publicReview = await fetch(BASE + '/data/business_review.json');
  assert.equal(publicReview.status, 200);

  const root = await mkdtemp(join(tmpdir(), 'local-manager-integration-'));
  const cwd = process.cwd();
  const fixtureHashes = {};
  try {
    for (const [name, value] of Object.entries(managerFiles)) {
      const packed = await writeGzip(join(root, 'netlify', 'manager-data', `${name}.json.gz`), value);
      fixtureHashes['manager:' + name] = sha256(packed);
    }
    for (const [rel, value] of Object.entries(tipFiles)) {
      const packed = await writeGzip(join(root, 'netlify', 'tip-data', `${rel}.gz`), value);
      fixtureHashes['tip:' + rel] = sha256(packed);
    }

    process.chdir(root);
    const env = {};
    globalThis.Netlify = { env: { get: (key) => env[key] } };
    const { default: manager } = await import('../netlify/functions/manager-data.mts');
    const { default: tips } = await import('../netlify/functions/tip-data.mts');

    const managerUrl = (query) => BASE + '/api/manager-data?' + query;
    const tipUrl = (query) => BASE + '/api/tip-data?' + query;

    assert.equal((await callHandler(manager, managerUrl('check=1'), { 'x-manager-passcode': TIP_CODE })).status, 503);
    env.TIP_WORKSHEET_PASSCODE = TIP_CODE;
    assert.equal((await callHandler(tips, tipUrl('check=1'), { 'x-tip-passcode': TIP_CODE })).status, 200);

    assert.equal((await callHandler(manager, managerUrl('check=1'))).status, 401);
    assert.equal((await callHandler(manager, managerUrl('file=employees'), { 'x-manager-passcode': MANAGER_CODE })).status, 401);
    assert.equal((await callHandler(manager, managerUrl('check=1'), { 'x-manager-passcode': 'wrong-manager' })).status, 401);
    assert.equal((await callHandler(tips, tipUrl('check=1'))).status, 401);
    assert.equal((await callHandler(tips, tipUrl('file=gratuity'), { 'x-tip-passcode': MANAGER_CODE })).status, 401);
    assert.equal((await callHandler(tips, tipUrl('check=1'), { 'x-tip-passcode': 'wrong-tip' })).status, 401);
    assert.equal((await callHandler(manager, managerUrl('check=1'), { 'x-manager-passcode': TIP_CODE }, 'POST')).status, 405);

    const managerCheck = await callHandler(manager, managerUrl('check=1'), { 'x-manager-passcode': TIP_CODE });
    assert.equal(managerCheck.status, 200);
    assert.equal(managerCheck.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(await managerCheck.json(), { ok: true });

    const tipCheck = await callHandler(tips, tipUrl('check=1'), { 'x-tip-passcode': TIP_CODE });
    assert.equal(tipCheck.status, 200);
    assert.equal(tipCheck.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(await tipCheck.json(), { ok: true });

    for (const query of ['file=../employees', 'file=2026-13', 'file=booking_snapshot', 'file=months&part=-1']) {
      assert.equal((await callHandler(manager, managerUrl(query), { 'x-manager-passcode': TIP_CODE })).status, 400);
    }
    assert.equal((await callHandler(manager, managerUrl('file=2025-01'), { 'x-manager-passcode': TIP_CODE })).status, 404);
    assert.equal((await callHandler(tips, tipUrl('month=2026-1'), { 'x-tip-passcode': TIP_CODE })).status, 400);
    assert.equal((await callHandler(tips, tipUrl('month=2025-01'), { 'x-tip-passcode': TIP_CODE })).status, 404);

    for (const name of Object.keys(managerFiles)) {
      const res = await callHandler(manager, managerUrl(`file=${name}&part=0`), { 'x-manager-passcode': TIP_CODE });
      assert.equal(res.status, 200, name);
      assert.equal(res.headers.get('content-type'), 'application/octet-stream');
      assert.equal(res.headers.get('content-encoding'), null);
      assert.equal(res.headers.get('cache-control'), 'private, no-store');
      assert.equal(res.headers.get('x-parts'), '1');
      const bytes = Buffer.from(await res.arrayBuffer());
      assert.equal(bytes[0], 0x1f);
      assert.equal(bytes[1], 0x8b);
      assert.equal(sha256(bytes), fixtureHashes['manager:' + name], name + ' was not the synthetic fixture');
      assert.deepEqual(JSON.parse(gunzipSync(bytes).toString('utf8')), managerFiles[name]);
    }

    const tipReads = [
      ['file=gratuity', 'gratuity.json'],
      ['file=service_charges', 'service_charges.json'],
      ['month=2026-12', 'tips/2026-12.json'],
    ];
    for (const [query, rel] of tipReads) {
      const res = await callHandler(tips, tipUrl(query), { 'x-tip-passcode': TIP_CODE });
      assert.equal(res.status, 200, query);
      assert.equal(res.headers.get('content-type'), 'application/json');
      assert.equal(res.headers.get('cache-control'), 'private, no-store');
      const text = await res.text();
      assert.deepEqual(JSON.parse(text), tipFiles[rel]);
      assert.equal(sha256(gzipJson(tipFiles[rel])), fixtureHashes['tip:' + rel]);
    }

    const evidence = {
      base: BASE,
      channel: 'msedge',
      handlers: 'manager-data.mts + tip-data.mts',
      fixtureRoot: 'tmpdir synthetic bundles',
      external: [],
      privateStatic: [],
      managerCallsBeforeUnlock: [],
      tipCallsBeforeUnlock: [],
      gzipFileReads: [],
      tipJsonReads: [],
      pages: {},
      pageErrors: [],
      consoleErrors: [],
    };

    const browser = await chromium.launch({ channel: 'msedge', headless: true });
    const page = await browser.newPage();
    const managerSeen = [];
    const tipSeen = [];

    page.on('request', (request) => {
      const url = request.url();
      let host = '';
      try { host = new URL(url).hostname; } catch { host = url; }
      if (host !== '127.0.0.1' && !url.startsWith('data:') && !url.startsWith('blob:')) {
        evidence.external.push(url);
      }
      if (PRIVATE.test(url)) evidence.privateStatic.push(url);
    });
    page.on('pageerror', (error) => evidence.pageErrors.push(String(error)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') evidence.consoleErrors.push(msg.text());
    });

    await page.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith(BASE) || url.startsWith('data:') || url.startsWith('blob:')) return route.fallback();
      evidence.external.push('blocked:' + url);
      return route.abort();
    });
    await page.route('**/api/manager-data**', async (route) => {
      managerSeen.push(route.request().url());
      const result = await fulfillFromHandler(route, manager);
      const parsed = new URL(route.request().url());
      if (parsed.searchParams.get('file') && result.status === 200) {
        evidence.gzipFileReads.push({
          file: parsed.searchParams.get('file'),
          gzip: result.body[0] === 0x1f && result.body[1] === 0x8b,
          hashMatch: sha256(result.body) === fixtureHashes['manager:' + parsed.searchParams.get('file')],
        });
      }
    });
    await page.route('**/api/tip-data**', async (route) => {
      tipSeen.push(route.request().url());
      const result = await fulfillFromHandler(route, tips);
      const parsed = new URL(route.request().url());
      if (result.status === 200 && parsed.searchParams.get('check') !== '1') {
        evidence.tipJsonReads.push(parsed.search);
      }
    });
    await page.route('**/api/tip-worksheet**', (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() !== 'GET') {
        return route.fulfill({ status: 405, contentType: 'application/json', body: '{"error":"read only"}' });
      }
      const date = url.searchParams.get('date');
      const body = date ? { date, decisions: null } : { days: {} };
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'cache-control': 'private, no-store' },
        body: JSON.stringify(body),
      });
    });
    await page.route('**/api/**', (route) => {
      const url = route.request().url();
      if (url.includes('/api/manager-data') || url.includes('/api/tip-data') || url.includes('/api/tip-worksheet')) {
        return route.fallback();
      }
      evidence.external.push('blocked-api:' + url);
      return route.abort();
    });

    async function lockedManager(title) {
      await page.getByRole('heading', { name: title }).waitFor({ timeout: 15000 });
      const text = await page.locator('form').innerText();
      if (!text.includes('Tip worksheet passcode')) throw new Error(title + ' lock form missing');
    }

    async function unlockManager(title, code) {
      await page.locator('input[type="password"]').fill(code);
      await page.getByRole('button', { name: 'Unlock' }).click();
    }

    const managerCases = [
      {
        key: 'tickets',
        url: '/tickets?from=2026-12-14&to=2026-12-14&refunds=1',
        title: 'Ticket Lookup',
        ready: async () => {
          await page.getByText('SYN-INT-REFUND').waitFor({ timeout: 15000 });
        },
      },
      {
        key: 'employees',
        url: '/employees',
        title: 'Employees',
        ready: async () => {
          await page.getByRole('heading', { name: 'Synthetic Integrator' }).waitFor({ timeout: 15000 });
        },
      },
      {
        key: 'pace',
        url: '/reservations?view=pace&month=2027-01',
        title: 'Booking pace',
        ready: async () => {
          await page.getByText('Synthetic Integration Party').waitFor({ timeout: 15000 });
        },
      },
    ];

    for (const item of managerCases) {
      managerSeen.length = 0;
      await page.goto(BASE + item.url, { waitUntil: 'domcontentloaded' });
      await lockedManager(item.title);
      const beforeUnlock = managerSeen.filter((url) => url.includes('file=') || url.includes('check='));
      evidence.managerCallsBeforeUnlock.push(...beforeUnlock.map((url) => item.key + ' ' + url));
      if (beforeUnlock.some((url) => url.includes('file='))) throw new Error(item.key + ' fetched data while locked');

      await unlockManager(item.title, MANAGER_CODE);
      await page.getByRole('alert').waitFor({ timeout: 15000 });
      await lockedManager(item.title);

      const beforeGood = managerSeen.length;
      await unlockManager(item.title, TIP_CODE);
      await page.getByRole('button', { name: 'Lock ' + item.title }).waitFor({ timeout: 15000 });
      const during = managerSeen.slice(beforeGood);
      if (!during.some((url) => url.includes('check=1'))) throw new Error(item.key + ' did not check access');
      await item.ready();
      await page.getByRole('button', { name: 'Lock ' + item.title }).click();
      await lockedManager(item.title);
      evidence.pages[item.key] = { unlockedMarker: true, relocked: true };
    }

    tipSeen.length = 0;
    await page.goto(BASE + '/gratuity', { waitUntil: 'domcontentloaded' });
    await page.getByText('Unlock to review tips.').waitFor({ timeout: 15000 });
    evidence.tipCallsBeforeUnlock = tipSeen.filter((url) => !url.includes('check='));
    if (evidence.tipCallsBeforeUnlock.length) throw new Error('gratuity fetched tip data while locked');

    await page.getByRole('button', { name: 'Unlock' }).click();
    await page.locator('input[type="password"]').fill(MANAGER_CODE);
    await page.locator('form').getByRole('button', { name: 'Unlock' }).click();
    await page.getByText('Wrong passcode').waitFor({ timeout: 15000 });

    await page.locator('input[type="password"]').fill(TIP_CODE);
    await page.locator('form').getByRole('button', { name: 'Unlock' }).click();
    await page.getByRole('button', { name: 'Lock', exact: true }).waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: 'POS records' }).click();
    await page.getByText('Synthetic Tipper').waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: 'Lock', exact: true }).click();
    await page.getByText('Unlock to review tips.').waitFor({ timeout: 10000 });
    evidence.pages.gratuity = { unlockedMarker: true, relocked: true };

    await browser.close();

    evidence.privateStatic = [...new Set(evidence.privateStatic)];
    evidence.external = [...new Set(evidence.external)];
    assert.equal(evidence.privateStatic.length, 0, 'private static URL requested');
    assert.equal(evidence.external.length, 0, 'request left 127.0.0.1');
    assert.equal(evidence.managerCallsBeforeUnlock.length, 0);
    assert.ok(evidence.gzipFileReads.length >= 3);
    assert.ok(evidence.gzipFileReads.every((row) => row.gzip && row.hashMatch));
    assert.ok(evidence.tipJsonReads.some((query) => query.includes('file=gratuity')));
    assert.equal(evidence.pageErrors.length, 0, evidence.pageErrors.join(' | '));
    const runtime = evidence.consoleErrors.filter((text) => /TypeError|ReferenceError|Unhandled|Minified React error/i.test(text));
    assert.equal(runtime.length, 0, runtime.join(' | '));
    console.log(JSON.stringify(evidence, null, 2));
  } finally {
    process.chdir(cwd);
    delete globalThis.Netlify;
    await rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
