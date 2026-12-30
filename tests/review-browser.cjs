/**
 * Local browser checks against an already-running sanitized export.
 * Manager payloads are synthetic gzip bodies fulfilled in the page.
 * No live passcodes, no production, no network beyond 127.0.0.1:4179.
 */
const { chromium } = require('playwright');
const zlib = require('zlib');

const BASE = 'http://127.0.0.1:4179';
const CODE = 'synthetic-review';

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

const files = {
  months: ['2026-12'],
  '2026-12': [{
    txnId: 'SYN-REFUND',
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
      id: 'syn-1',
      displayName: 'Synthetic Staff',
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
      txnId: 'SYN-PACE',
      paid: '2026-12-01',
      amount: 25,
      accountId: null,
      party: 'Synthetic Party',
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

function gzipJson(value) {
  return zlib.gzipSync(Buffer.from(JSON.stringify(value)));
}

function fulfillManager(route) {
  const url = new URL(route.request().url());
  const header = route.request().headers()['x-manager-passcode'];
  if (header !== CODE) {
    return route.fulfill({ status: 401, contentType: 'application/json', body: '{"ok":false}' });
  }
  if (url.searchParams.get('check') === '1') {
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'cache-control': 'private, no-store' },
      body: '{"ok":true}',
    });
  }
  const file = url.searchParams.get('file');
  const part = url.searchParams.get('part');
  if (part !== '0' || !Object.prototype.hasOwnProperty.call(files, file)) {
    return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  }
  return route.fulfill({
    status: 200,
    contentType: 'application/octet-stream',
    headers: { 'X-Parts': '1', 'cache-control': 'private, no-store' },
    body: gzipJson(files[file]),
  });
}

const PRIVATE = /\/data\/(employees|booking_pace|punches|tips)(\/|\.json)|\/data\/tickets\/|employees\.json|booking_pace\.json/;

async function main() {
  const evidence = {
    base: BASE,
    channel: 'msedge',
    external: [],
    privateStatic: [],
    managerCallsBeforeUnlock: [],
    pages: {},
    homepage: {},
    pageErrors: [],
    consoleErrors: [],
  };
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage();
  const managerSeen = [];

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
  await page.route('**/api/manager-data**', (route) => {
    managerSeen.push(route.request().url());
    return fulfillManager(route);
  });

  async function locked(title) {
    await page.getByRole('heading', { name: title }).waitFor({ timeout: 15000 });
    const text = await page.locator('form').innerText();
    if (!text.includes('Tip worksheet passcode')) throw new Error(title + ' lock form missing');
  }

  async function unlock(title) {
    const before = managerSeen.length;
    await page.locator('input[type="password"]').fill(CODE);
    await page.getByRole('button', { name: 'Unlock' }).click();
    await page.getByRole('button', { name: 'Lock ' + title }).waitFor({ timeout: 15000 });
    const during = managerSeen.slice(before);
    if (!during.some((url) => url.includes('check=1'))) throw new Error(title + ' did not check access');
    return during;
  }

  async function lock(title) {
    const before = managerSeen.length;
    await page.getByRole('button', { name: 'Lock ' + title }).click();
    await page.getByRole('heading', { name: title }).waitFor({ timeout: 10000 });
    return managerSeen.slice(before);
  }

  const DAY = '2026-12-14';
  const home = `${BASE}/?kind=Day&from=${DAY}&to=${DAY}`;
  await page.goto(home, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Labor & productivity' }).waitFor({ timeout: 15000 });
  const laborLink = page.getByRole('link', { name: /Labor exceeded/ });
  const refundLink = page.getByRole('link', { name: /Adjustments and refunds/ });
  const paceLink = page.getByRole('link', { name: 'Review reservations' });
  evidence.homepage.laborWarning = await laborLink.count();
  evidence.homepage.refundWarning = await refundLink.count();
  evidence.homepage.paceHref = await paceLink.getAttribute('href');
  evidence.homepage.laborHref = await laborLink.count() ? await laborLink.first().getAttribute('href') : null;
  if (await laborLink.count()) {
    await laborLink.first().click();
    await page.locator('#labor').waitFor();
    evidence.homepage.laborHash = new URL(page.url()).hash;
    evidence.homepage.laborInView = await page.locator('#labor').evaluate((el) => {
      const box = el.getBoundingClientRect();
      return box.top >= 0 && box.top < window.innerHeight;
    });
  } else {
    evidence.homepage.laborSection = await page.locator('#labor').count();
  }
  await paceLink.click();
  await page.waitForURL(/view=pace/);
  evidence.homepage.paceLanded = page.url();
  await locked('Booking pace');
  const paceFilesWhileLocked = managerSeen.filter((url) => url.includes('file='));
  evidence.homepage.paceFilesBeforeUnlock = paceFilesWhileLocked.length;

  if (!evidence.homepage.refundWarning) throw new Error('refund warning missing on ' + DAY);
  await page.goto(home, { waitUntil: 'domcontentloaded' });
  await page.getByRole('link', { name: /Adjustments and refunds/ }).first().click();
  await page.waitForURL(/\/tickets/);
  evidence.homepage.refundLanded = page.url();
  const refundUrl = new URL(page.url());
  if (refundUrl.searchParams.get('from') !== DAY || refundUrl.searchParams.get('to') !== DAY ||
      refundUrl.searchParams.get('refunds') !== '1') {
    throw new Error('refund link dates: ' + page.url());
  }
  await locked('Ticket Lookup');
  evidence.homepage.refundFilesBeforeUnlock = managerSeen.filter((url) => url.includes('file=')).length;

  await page.goto(home, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Labor & productivity' }).waitFor({ timeout: 15000 });
  const tools = [
    ['Bowling activity', '/bowling'],
    ['Leagues', '/leagues'],
    ['Payments', '/payments'],
  ];
  evidence.homepage.tools = {};
  for (const [name, path] of tools) {
    const errorsBefore = evidence.pageErrors.length;
    await page.getByRole('navigation', { name: 'Tools' }).getByRole('link', { name, exact: true }).click();
    await page.waitForURL(new RegExp(path));
    const landed = new URL(page.url());
    if (landed.searchParams.get('from') !== DAY || landed.searchParams.get('to') !== DAY) {
      throw new Error(name + ' dates: ' + page.url());
    }
    const shown = path === '/bowling' ? 'Dec 14, 2026' : DAY;
    await page.getByText(shown, { exact: false }).first().waitFor({ timeout: 15000 });
    if (path === '/payments' && landed.searchParams.get('mode') !== 'range') {
      throw new Error('payments mode: ' + page.url());
    }
    evidence.homepage.tools[name] = {
      url: page.url().replace(BASE, ''),
      pageErrors: evidence.pageErrors.length - errorsBefore,
    };
    await page.goto(home, { waitUntil: 'domcontentloaded' });
  }

  const cases = [
    {
      key: 'tickets',
      url: '/tickets?from=2026-12-14&to=2026-12-14&refunds=1',
      title: 'Ticket Lookup',
      ready: async () => {
        await page.getByText('SYN-REFUND').waitFor({ timeout: 15000 });
        const box = page.getByRole('checkbox', { name: /Refund tickets only/ });
        if (!(await box.isChecked())) throw new Error('refunds filter not checked');
      },
    },
    {
      key: 'employees',
      url: '/employees',
      title: 'Employees',
      ready: async () => {
        await page.getByRole('heading', { name: 'Synthetic Staff' }).waitFor({ timeout: 15000 });
      },
    },
    {
      key: 'pace',
      url: '/reservations?view=pace&month=2027-01',
      title: 'Booking pace',
      ready: async () => {
        await page.getByText('Synthetic Party').waitFor({ timeout: 15000 });
      },
    },
  ];

  for (const item of cases) {
    managerSeen.length = 0;
    const privateBefore = evidence.privateStatic.length;
    await page.goto(BASE + item.url, { waitUntil: 'domcontentloaded' });
    await locked(item.title);
    const beforeUnlock = managerSeen.filter((url) => url.includes('file=') || url.includes('check='));
    evidence.managerCallsBeforeUnlock.push(...beforeUnlock.map((url) => item.key + ' ' + url));
    if (beforeUnlock.some((url) => url.includes('file='))) throw new Error(item.key + ' fetched data while locked');
    await unlock(item.title);
    await item.ready();
    const afterLock = await lock(item.title);
    evidence.pages[item.key] = {
      unlockedMarker: true,
      relocked: true,
      fileCallsAfterLock: afterLock.filter((url) => url.includes('file=')).length,
      privateStaticDelta: evidence.privateStatic.length - privateBefore,
    };
  }

  await browser.close();
  evidence.privateStatic = [...new Set(evidence.privateStatic)];
  evidence.external = [...new Set(evidence.external)];
  if (evidence.privateStatic.length || evidence.external.length || evidence.managerCallsBeforeUnlock.length) {
    console.log(JSON.stringify(evidence, null, 2));
    throw new Error('Privacy or network assertion failed');
  }
  for (const item of cases) {
    if (evidence.pages[item.key].fileCallsAfterLock !== 0) throw new Error(item.key + ' fetched after lock');
  }
  if (evidence.homepage.refundFilesBeforeUnlock !== 0) throw new Error('refund page fetched while locked');
  if (evidence.pageErrors.length) throw new Error('page errors: ' + evidence.pageErrors.join(' | '));
  const runtime = evidence.consoleErrors.filter((text) => /TypeError|ReferenceError|Unhandled|Minified React error/i.test(text));
  if (runtime.length) throw new Error('console runtime: ' + runtime.join(' | '));
  console.log(JSON.stringify(evidence, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
