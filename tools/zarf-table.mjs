// Gövde ve uyluk zarflarını (çarpışma tarayıcısının kemik zarfı: eksen çevresinde 1 cm dilim × 10° açı, en dıştaki köşe) modelden
// üretip src/motion/zarf-data.js'e yazar. Poz kodu (src/motion/zarf.js) elin, sapın, dambılın vücudun içine girip girmediğini bu
// tabloyla ölçer: eskiden elle yazılmış elips ve kapsüller kullanılıyordu, eller leğenin, saplar karnın 7–12 cm içindeydi
// (raporlar/carpisma.md). Model değişince (npm run build:model) yeniden çalıştırılır: `node tools/zarf-table.mjs`.
// Test (src/tests/zarf.test.js) tablonun tarayıcının zarfıyla aynı olduğunu denetler.
import { writeFileSync } from 'node:fs';
import { prepareBody } from './carpisma.mjs';
import { ZARF_BONES } from '../src/motion/zarf.js';

const { vols } = await prepareBody();
const r3 = (v) => [+v.x.toFixed(5), +v.y.toFixed(5), +v.z.toFixed(5)];
const rows = ZARF_BONES.map((b) => {
  const V = vols.find((x) => x.bone === b);
  // Yarıçaplar milimetre tamsayısı (zarf 1 cm dilimlerle ölçülüyor; mm yuvarlama ölçümü değiştirmez).
  const r = Array.from(V.r, (x) => Math.round(x * 1000));
  return `  ${b}: { a: ${JSON.stringify(r3(V.a))}, u: ${JSON.stringify(r3(V.u))}, v: ${JSON.stringify(r3(V.v))}, c: ${JSON.stringify(r3(V.c))}, t0: ${+V.t0.toFixed(5)}, nT: ${V.nT},\r\n    r: '${Buffer.from(Uint16Array.from(r).buffer).toString('base64')}' },`;
});
writeFileSync('src/motion/zarf-data.js', [
  '// Üreten: node tools/zarf-table.mjs (elle düzenlemeyin). Kemik zarfları, bağlama uzayında: eksen a, kesit eksenleri u / v, merkez c,',
  '// dilim başlangıcı t0 (m), dilim sayısı nT; r: dilim × 36 açı yarıçap (mm, Uint16, base64).',
  'export const ZARF_DATA = {',
  ...rows,
  '};',
  '',
].join('\r\n'));
console.log(`src/motion/zarf-data.js: ${ZARF_BONES.length} kemik`);
