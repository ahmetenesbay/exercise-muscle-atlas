import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
const file = process.argv[2], out = process.argv[3];
const buf = readFileSync(file);
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const root = new FBXLoader().parse(ab, '');
root.updateMatrixWorld(true);
const rows = [];
root.traverse((o) => {
  if (!o.isMesh) return;
  const b = new THREE.Box3().setFromObject(o);
  const s = b.getSize(new THREE.Vector3());
  rows.push([o.name, o.parent?.name ?? '', o.geometry.attributes.position.count, s.x.toFixed(3), s.y.toFixed(3), s.z.toFixed(3), b.getCenter(new THREE.Vector3()).toArray().map((v) => v.toFixed(3)).join(',')].join('\t'));
});
writeFileSync(out, rows.join('\n') + '\n');
const all = new THREE.Box3().setFromObject(root);
console.log('meshes', rows.length, 'bounds', all.min.toArray().map(v=>v.toFixed(2)), all.max.toArray().map(v=>v.toFixed(2)));
