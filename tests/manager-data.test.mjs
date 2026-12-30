import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

test('private export, authenticated manager reads and multipart gzip round trip', async t => {
  const root = await mkdtemp(fileURLToPath(new URL('./manager-fixture-', import.meta.url)));
  const cwd = process.cwd();
  t.after(async () => {
    process.chdir(cwd);
    delete globalThis.Netlify;
    await rm(root, { recursive: true, force: true });
  });
  const run = script => execFileSync(process.execPath, [
    fileURLToPath(new URL(`../scripts/${script}.mjs`, import.meta.url)),
  ], { cwd: root });
  const month = JSON.stringify([randomBytes(3_200_000).toString('base64')]);
  const sources = {
    'employees.json': '[]', 'booking_pace.json': '{}',
    'tickets/months.json': '["2026-12"]', 'tickets/2026-12.json': month,
  };
  for (const [path, text] of Object.entries({
    ...sources, 'summary.json': '{}', 'intraday/Bar/2026.json': '[]',
    'tips/months.json': '[]', 'gratuity.json': '[]', 'service_charges.json': '[]',
    'punches.json': '[]', '_employees_new.json': '[]', 'booking_snapshot.json': '{}',
    'ticket_index.json': '{}', 'unknown.json.tmp': '{}',
  })) {
    for (const dir of ['out', 'public']) {
      const file = join(root, dir, 'data', path);
      await mkdir(join(file, '..'), { recursive: true });
      await writeFile(file, text);
    }
  }
  run('strip_private_data');
  assert.deepEqual((await readdir(join(root, 'out/data'))).sort(), ['intraday', 'summary.json']);
  assert.deepEqual(await readdir(join(root, 'out/data/intraday/Bar')), ['2026.json']);
  run('pack_manager_data');
  assert.deepEqual((await readdir(join(root, 'netlify/manager-data'))).sort(),
    ['2026-12.json.gz', 'booking_pace.json.gz', 'employees.json.gz', 'months.json.gz']);

  process.chdir(root);
  const { default: handler } = await import('../netlify/functions/manager-data.mts');
  const env = {};
  globalThis.Netlify = { env: { get: key => env[key] } };
  async function request(query, status, headers = { 'x-manager-passcode': 'tip' }) {
    const res = await handler(new Request(`https://example.invalid/api/manager-data?${query}`, { headers }));
    assert.equal(res.status, status, query);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    return res;
  }
  await request('check=1', 503);
  env.TIP_WORKSHEET_PASSCODE = ' tip ';
  await request('check=1', 401, {});
  await request('file=employees', 401, { 'x-manager-passcode': 'manager' });
  assert.deepEqual(await (await request('check=1', 200)).json(), { ok: true });
  for (const query of ['file=../employees', 'file=2026-13', 'file=booking_snapshot',
    'file=months&part=-1', 'file=months&part=0.5']) await request(query, 400);
  await request('file=2025-01', 404);
  await request('file=months&part=1', 416);
  for (const [path, text] of Object.entries(sources)) {
    const name = path.replace('tickets/', '').replace('.json', '');
    const count = name === '2026-12' ? 2 : 1;
    const chunks = [];
    for (let part = 0; part < count; part++) {
      const res = await request(`file=${name}&part=${part}`, 200);
      assert.equal(res.headers.get('x-parts'), String(count));
      assert.equal(res.headers.get('content-encoding'), null);
      const bytes = Buffer.from(await res.arrayBuffer());
      assert.ok(bytes.length > 0 && bytes.length <= 3_000_000);
      chunks.push(bytes);
    }
    assert.equal(gunzipSync(Buffer.concat(chunks)).toString(), text);
  }
});
