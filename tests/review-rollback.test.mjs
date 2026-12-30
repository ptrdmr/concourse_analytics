import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { rollup } from '../app/lib/review.ts';

const repo = fileURLToPath(new URL('..', import.meta.url));
const checkpoint = join(repo, 'out');
const menuRoutes = [
  'explorer', 'dayparts', 'compare', 'specials', 'leagues', 'bowling', 'reservations',
  'holidays', 'employees', 'gratuity', 'payments', 'tickets',
];
const day = '2026-12-17';

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function review(generated, net, cafe) {
  return {
    version: 1,
    through: day,
    start: day,
    generated,
    days: {
      [day]: {
        net,
        groups: { Cafe: cafe, Bar: net - cafe },
        prize: 90,
        deductions: 0,
        labor: null,
        hours: null,
      },
    },
    labels: { Food: 'Cafe', Bar: 'Bar' },
    laborSource: 'unavailable',
    laborThrough: null,
    pace: null,
  };
}

function pythonValidate(candidate) {
  execFileSync('python', ['-B', '-c',
    'import json,sys; from scripts.publish_business_review import validate; validate(json.load(sys.stdin))',
  ], { cwd: repo, input: JSON.stringify(candidate), stdio: ['pipe', 'pipe', 'pipe'] });
}

function accept(candidate) {
  try {
    pythonValidate(candidate);
  } catch {
    return false;
  }
  const rolled = rollup(candidate, [candidate.start, candidate.through]);
  return Boolean(rolled && rolled.valid && rolled.prize === 90 && rolled.net === candidate.days[day].net);
}

test('rollback restores checkpoint UI and a validated review snapshot', async t => {
  const root = await mkdtemp(join(tmpdir(), 'review-rollback-'));
  const prior = join(root, 'prior');
  const live = join(root, 'live');
  const cwd = process.cwd();
  t.after(async () => {
    process.chdir(cwd);
    delete globalThis.Netlify;
    await rm(root, { recursive: true, force: true });
  });

  const priorReview = review('2026-12-17T12:00:00Z', 1120, 800);
  assert.equal(accept(priorReview), true);
  assert.equal(rollup(priorReview, [day, day]).net, 1120);
  assert.equal(rollup(priorReview, [day, day]).groups.Cafe + rollup(priorReview, [day, day]).groups.Bar, 1120);

  await cp(checkpoint, prior, {
    recursive: true,
    filter: src => {
      const rel = relative(checkpoint, src);
      return rel === '' || (rel !== 'data' && !rel.startsWith(`data${sep}`));
    },
  });
  await mkdir(join(prior, 'data'), { recursive: true });
  const priorText = JSON.stringify(priorReview);
  await writeFile(join(prior, 'data', 'business_review.json'), priorText);
  await cp(prior, live, { recursive: true });

  const uiBefore = digest(await readFile(join(checkpoint, 'index.html')));
  assert.equal(digest(await readFile(join(live, 'index.html'))), uiBefore);
  for (const route of menuRoutes) {
    assert.equal(digest(await readFile(join(live, `${route}.html`))), digest(await readFile(join(checkpoint, `${route}.html`))));
  }

  await writeFile(join(live, 'index.html'), 'incompatible');
  await rm(join(live, 'explorer.html'));
  await mkdir(join(live, 'data', 'tickets'), { recursive: true });
  await writeFile(join(live, 'data', 'employees.json'), '{"id":"synthetic"}');
  await writeFile(join(live, 'data', 'tickets', '2026-12.json'), '[]');
  const broken = review('2026-12-18T00:00:00Z', 1120, 800);
  broken.days[day].net = 1800;
  assert.equal(accept(broken), false);
  await writeFile(join(live, 'data', 'business_review.json'), JSON.stringify(broken));

  await rm(live, { recursive: true, force: true });
  await cp(prior, live, { recursive: true });
  assert.equal(digest(await readFile(join(live, 'index.html'))), uiBefore);
  assert.equal(digest(await readFile(join(live, 'explorer.html'))), digest(await readFile(join(checkpoint, 'explorer.html'))));
  assert.equal(await readFile(join(live, 'data', 'business_review.json'), 'utf8'), priorText);
  assert.equal((await readdir(join(live, 'data'))).includes('employees.json'), false);

  await writeFile(join(live, 'data', 'employees.json'), '{"id":"synthetic"}');
  const publish = join(root, 'out');
  await cp(live, publish, { recursive: true });
  execFileSync(process.execPath, [join(repo, 'scripts', 'strip_private_data.mjs')], { cwd: root });
  assert.deepEqual(await readdir(join(publish, 'data')), ['business_review.json']);
  await cp(join(publish, 'data', 'business_review.json'), join(live, 'data', 'business_review.json'));
  await rm(join(live, 'data', 'employees.json'), { force: true });

  const publicDir = join(root, 'public', 'data');
  for (const [path, text] of Object.entries({
    'employees.json': '[]',
    'booking_pace.json': '{}',
    'tickets/months.json': '["2026-12"]',
    'tickets/2026-12.json': '[]',
    'tips/months.json': '["2026-12"]',
    'tips/2026-12.json': '{"days":[]}',
    'gratuity.json': '[]',
    'service_charges.json': '[]',
  })) {
    const file = join(publicDir, path);
    await mkdir(join(file, '..'), { recursive: true });
    await writeFile(file, text);
  }
  execFileSync(process.execPath, [join(repo, 'scripts', 'pack_manager_data.mjs')], { cwd: root });
  execFileSync(process.execPath, [join(repo, 'scripts', 'pack_tip_data.mjs')], { cwd: root });
  assert.equal((await readdir(join(root, 'netlify', 'manager-data'))).includes('employees.json.gz'), true);
  assert.equal((await readdir(join(publish, 'data'))).includes('employees.json'), false);

  process.chdir(root);
  const env = {};
  globalThis.Netlify = { env: { get: key => env[key] } };
  const { default: manager } = await import('../netlify/functions/manager-data.mts');
  const { default: tips } = await import('../netlify/functions/tip-data.mts');
  async function call(handler, url, headers) {
    const res = await handler(new Request(url, { headers }), {});
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    return res;
  }
  const managerUrl = 'https://example.invalid/api/manager-data?check=1';
  const tipUrl = 'https://example.invalid/api/tip-data?check=1';
  assert.equal((await call(manager, managerUrl, { 'x-manager-passcode': 'tip' })).status, 503);
  env.TIP_WORKSHEET_PASSCODE = 'tip';
  assert.equal((await call(manager, managerUrl, {})).status, 401);
  assert.equal((await call(manager, managerUrl, { 'x-manager-passcode': 'manager' })).status, 401);
  assert.deepEqual(await (await call(manager, managerUrl, { 'x-manager-passcode': 'tip' })).json(), { ok: true });
  assert.equal((await call(tips, tipUrl, { 'x-tip-passcode': 'manager' })).status, 401);
  assert.deepEqual(await (await call(tips, tipUrl, { 'x-tip-passcode': 'tip' })).json(), { ok: true });

  let writes = 0;
  async function refresh(candidate) {
    if (!accept(candidate)) return false;
    writes += 1;
    await writeFile(join(live, 'data', 'business_review.json'), JSON.stringify(candidate));
    return true;
  }
  const healthy = review('2026-12-18T12:00:00Z', 1800, 1000);
  assert.equal(await refresh(broken), false);
  assert.equal(writes, 0);
  assert.equal(await readFile(join(live, 'data', 'business_review.json'), 'utf8'), priorText);
  assert.equal(await refresh(healthy), true);
  assert.equal(writes, 1);
  assert.equal(rollup(JSON.parse(await readFile(join(live, 'data', 'business_review.json'), 'utf8')), [day, day]).net, 1800);
  assert.equal(digest(await readFile(join(live, 'index.html'))), uiBefore);
  const later = review('2026-12-19T12:00:00Z', 1800, 1000);
  later.days[day].groups.Bar = 0;
  assert.equal(await refresh(later), false);
  assert.equal(writes, 1);
  assert.equal(await readFile(join(live, 'data', 'business_review.json'), 'utf8'), JSON.stringify(healthy));
  assert.deepEqual(await readdir(join(live, 'data')), ['business_review.json']);
});
