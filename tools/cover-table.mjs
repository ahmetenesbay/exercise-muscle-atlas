// Örtme tablosunu modelden üretir: hangi derin kası hangi yüzeysel kas örtüyor (src/cover.js). Model değişince
// (npm run build:model) yeniden çalıştırılır: `node tools/cover-table.mjs`. Test (src/tests/cover.test.js) tablonun modelle
// uyuştuğunu denetler. Tarayıcı yüklemede hesap yapmaz, yalnız bu JSON'u okur.
import { writeFileSync } from 'node:fs';
import { loadBody } from '../src/tests/helpers/body-model.js';
import { coverShares, coverTable, coverBacking, withSplitAbs } from '../src/cover.js';

const t0 = performance.now();
const { meshes } = await loadBody();
const parts = meshes.filter((m) => m.kind !== 'bone');
// Ardı yeterince kas olmayan örtü kasları (düz karın: ardı karın boşluğu) tabloya girmez (COVER.backing).
const table = withSplitAbs(coverTable(coverShares(parts), { backing: coverBacking(parts) }));
const lines = Object.entries(table).map(([k, row]) => `  ${JSON.stringify(k)}: ${JSON.stringify(row)}`);
writeFileSync('src/data/cover.json', `{\n${lines.join(',\n')}\n}\n`);
const pairs = Object.values(table).reduce((s, r) => s + Object.keys(r).length, 0);
console.log(`src/data/cover.json: ${Object.keys(table).length} derin kas, ${pairs} çift, ${Math.round(performance.now() - t0)} ms`);
