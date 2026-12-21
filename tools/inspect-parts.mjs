// Reports the muscle candidates in the parts list and whether their OBJ files exist.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePartsList } from './lib/parts-list.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const raw = join(root, 'data', 'raw');

export function listObjFiles(dir) {
  const out = new Map();
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) for (const [k, v] of listObjFiles(p)) out.set(k, v);
    else if (entry.toLowerCase().endsWith('.obj')) out.set(basename(entry, '.obj'), p);
  }
  return out;
}

const MUSCLE_HINT = /(muscle|brachii|femoris|dorsi|oblique|gluteus|vastus|deltoid|trapezius|pectoralis|rhomboid|soleus|gastrocnemius|serratus|teres|spinatus|subscapularis|adductor|sartorius|gracilis|psoas|iliacus|tibialis|peroneus|fibularis|extensor|flexor|brachialis|brachioradialis|sternocleidomastoid|splenius|levator scapulae|erector|longissimus|iliocostalis|spinalis|rectus|transversus|quadratus|tensor|pectineus|popliteus|plantaris|coracobrachialis|anconeus|supinator|pronator|scalen|infraspinatus|supraspinatus)/i;

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const parts = parsePartsList(readFileSync(join(raw, 'partof_parts_list_e.txt'), 'utf8'));
  const objs = listObjFiles(join(raw, 'obj'));
  const candidates = parts.filter((p) => MUSCLE_HINT.test(p.name));
  mkdirSync(join(root, 'data', 'inspect'), { recursive: true });
  const rows = candidates.map((p) => `${p.repId}\t${p.name}\t${objs.has(p.repId)}`);
  writeFileSync(join(root, 'data', 'inspect', 'muscle-candidates.tsv'), 'repId\tname\tobjExists\n' + rows.join('\n') + '\n');
  const allNames = parts.map((p) => `${p.repId}\t${p.name}\t${objs.has(p.repId)}`);
  writeFileSync(join(root, 'data', 'inspect', 'all-parts.tsv'), allNames.join('\n') + '\n');
  console.log(`parts: ${parts.length}, obj files: ${objs.size}, muscle candidates: ${candidates.length}, candidates without a file: ${candidates.filter((p) => !objs.has(p.repId)).length}`);
}
