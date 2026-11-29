// Runs Jot's checks (scripts/check-*.ts):  npm test  runs them all,  npm run check -- actions  runs one.
// Each is bundled with esbuild into node_modules/.cache and run with node, as the app code imports browser bits.
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const all = readdirSync(here)
  .map((f) => /^check-(.+)\.ts$/.exec(f)?.[1])
  .filter(Boolean)
  .sort();
const wanted = process.argv.slice(2);
const names = wanted.length ? wanted : all;
const unknown = names.filter((n) => !all.includes(n));
if (unknown.length) {
  console.error(`No such check: ${unknown.join(', ')}. There are: ${all.join(', ')}`);
  process.exit(2);
}

const esbuild = join(root, 'node_modules', '.bin', 'esbuild');
const failed = [];
for (const name of names) {
  const out = join(root, 'node_modules', '.cache', `check-${name}.mjs`);
  if (names.length > 1) console.log(`\n── ${name}`);
  try {
    execFileSync(esbuild, [join(here, `check-${name}.ts`), '--bundle', '--platform=node', '--format=esm', `--outfile=${out}`, '--log-level=warning', '--define:import.meta.env.DEV=false'], { stdio: 'inherit' });
    execFileSync(process.execPath, [out], { stdio: 'inherit' });
  } catch {
    failed.push(name);
  }
}
if (names.length > 1) console.log(failed.length ? `\n${failed.length} of ${names.length} checks failed: ${failed.join(', ')}` : `\nAll ${names.length} checks passed`);
process.exit(failed.length ? 1 : 0);
