import { readFile } from 'node:fs/promises';
import { compareBrowserSecurityAudits } from '../dist/src/captureObservations.js';

const [before, after] = process.argv.slice(2);
if (!before || !after || process.argv.length !== 4) {
  throw new Error('Usage: node packages/telescope/scripts/compareSecurityAudits.mjs BEFORE.json AFTER.json');
}
async function load(filename) {
  const bytes = await readFile(filename);
  if (bytes.length > 128 * 1024) throw new Error('Security audit exceeds 128 KiB.');
  return JSON.parse(bytes.toString('utf8'));
}
const result = compareBrowserSecurityAudits(await load(before), await load(after));
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
if (result.status !== 'comparable') process.exitCode = 2;
