// Generates the cover table from the model: which superficial muscle covers which deep muscle (src/cover.js). Re-run when the model
// changes (npm run build:model): `node tools/cover-table.mjs`. The test (src/tests/cover.test.js) checks that the table
// matches the model. The browser does no computation at load, it only reads this JSON.
import { writeFileSync } from 'node:fs';
import { loadBody } from '../src/tests/helpers/body-model.js';
import { coverShares, coverTable, coverBacking, withSplitAbs } from '../src/cover.js';

const t0 = performance.now();
const { meshes } = await loadBody();
const parts = meshes.filter((m) => m.kind !== 'bone');
// Covering muscles without enough muscle behind them (rectus abdominis: the abdominal cavity is behind) stay out of the table (COVER.backing).
const table = withSplitAbs(coverTable(coverShares(parts), { backing: coverBacking(parts) }));
const lines = Object.entries(table).map(([k, row]) => `  ${JSON.stringify(k)}: ${JSON.stringify(row)}`);
writeFileSync('src/data/cover.json', `{\n${lines.join(',\n')}\n}\n`);
const pairs = Object.values(table).reduce((s, r) => s + Object.keys(r).length, 0);
console.log(`src/data/cover.json: ${Object.keys(table).length} deep muscles, ${pairs} pairs, ${Math.round(performance.now() - t0)} ms`);
