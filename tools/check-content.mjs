// Compares manifest.json with muscles.json and prints a summary.
import { readFileSync } from 'node:fs';
import { rankExercises } from '../src/catalog.js';
const manifest = JSON.parse(readFileSync('public/model/manifest.json', 'utf8'));
const content = JSON.parse(readFileSync('src/data/muscles.json', 'utf8'));
const keys = manifest.muscles.map((m) => m.key);
const missing = keys.filter((k) => !content[k]);
const extra = Object.keys(content).filter((k) => !keys.includes(k));
const catalog = JSON.parse(readFileSync('src/data/exercises.json', 'utf8'));
const unranked = keys.filter((k) => rankExercises(k, catalog).length === 0);
console.log(`model muscles: ${keys.length}, content: ${Object.keys(content).length}`);
console.log(`missing content: ${missing.join(', ') || 'none'}`);
console.log(`content not in the model: ${extra.join(', ') || 'none'}`);
console.log(`without ranked exercises (with a note): ${unranked.length}`);
process.exit(missing.length || extra.length ? 1 : 0);
