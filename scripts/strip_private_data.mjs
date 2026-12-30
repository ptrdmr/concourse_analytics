import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

const data = join(process.cwd(), 'out', 'data');
// Publish only dashboard aggregates. New exports, temporary copies, ticket
// indexes, booking snapshots and employee intermediates stay private by default.
const publicFiles = new Set([
  'bowling_forecast.json', 'bowling_seasonality.json', 'business_review.json',
  'holiday_analysis.json', 'labor.json', 'labor_intraday.json', 'leagues.json',
  'modifier_transactions.json', 'modifiers.json', 'packages.json', 'payments.json',
  'reservation_counts.json', 'specialty_cocktails.json', 'summary.json', 'transactions.json',
]);

async function privateEntries(dir = data) {
  const targets = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory() && (dir === data ? entry.name === 'intraday' : !entry.name.startsWith('_'))) {
      targets.push(...await privateEntries(path));
      continue;
    }
    const allowed = dir === data ? publicFiles.has(entry.name) : /^(index|\d{4})\.json$/.test(entry.name);
    if (!entry.isFile() || !allowed) targets.push(path);
  }
  return targets;
}

for (const target of await privateEntries()) {
  await rm(target, { recursive: true, force: true });
}
if ((await privateEntries()).length) throw new Error('Private data remains in the published site');
console.log('Removed private data from the published site.');
