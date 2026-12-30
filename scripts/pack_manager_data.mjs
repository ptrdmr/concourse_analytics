import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

// Leave room for the handler and runtime under the 250 MiB unpacked limit.
const budget = 240 * 1024 * 1024;
const data = join(process.cwd(), 'public', 'data');
const dest = join(process.cwd(), 'netlify', 'manager-data');
const tickets = join(data, 'tickets');
const months = JSON.parse(await readFile(join(tickets, 'months.json'), 'utf8'));
const files = (await readdir(tickets)).filter(name => name.endsWith('.json'));
if (!Array.isArray(months) || months.some(m => typeof m !== 'string' || !/^\d{4}-(0[1-9]|1[012])$/.test(m))
    || new Set(months).size !== months.length || files.length !== months.length + 1
    || months.some(m => !files.includes(`${m}.json`))) {
  throw new Error('Ticket months.json does not match the monthly ticket files');
}

await rm(dest, { recursive: true, force: true });
await mkdir(dest, { recursive: true });
let raw = 0;
let packed = 0;
let largest = 0;
for (const name of ['employees', 'booking_pace', 'months', ...months]) {
  const dir = name === 'employees' || name === 'booking_pace' ? data : tickets;
  const bytes = await readFile(join(dir, `${name}.json`));
  const gzip = gzipSync(bytes, { level: 9 });
  raw += bytes.length;
  packed += gzip.length;
  largest = Math.max(largest, gzip.length);
  if (packed > budget) throw new Error(`Manager data exceeds ${budget} bytes`);
  await writeFile(join(dest, `${name}.json.gz`), gzip);
}
console.log(`Manager data: ${months.length} ticket months, index, employees and booking pace: ${raw} -> ${packed} bytes; largest gzip ${largest} bytes.`);
