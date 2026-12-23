#!/usr/bin/env node
// MCP server over stdio (newline-delimited JSON-RPC 2.0). No dependencies: Node.js is enough.
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { PARAM_VALUES } from '../src/catalog.js';
import { exerciseDetails, exercisesForMuscle, listExercises, listMuscles } from './atlas.mjs';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const text = (description) => ({ type: 'string', maxLength: 200, description });
const equipment = { type: 'string', enum: PARAM_VALUES.load, description: 'Only exercises done with this equipment' };

const TOOLS = [
  { name: 'exercises_for_muscle', run: exercisesForMuscle, required: ['muscle'],
    description: 'Which exercises work a muscle, ranked by published EMG activation (%MVIC) with the study. Exercises without a measurement are listed separately, without a number.',
    properties: { muscle: text('Gym name (glutes, lats, rear delts) or anatomical name in English, Latin or Turkish'), equipment, limit: { type: 'integer', minimum: 1, maximum: 50, default: 10, description: 'Most exercises to return per list' } } },
  { name: 'exercise_details', run: exerciseDetails, required: ['exercise'],
    description: 'Which muscles an exercise works: every published EMG value (%MVIC), how it was measured, the citations, and a link to the 3D animation.',
    properties: { exercise: text('Exercise name or id, e.g. "barbell back squat"') } },
  { name: 'list_exercises', run: listExercises, description: 'The exercise catalogue, optionally filtered by words in the name or by equipment.',
    properties: { query: text('Words in the name, e.g. "squat"'), equipment } },
  { name: 'list_muscles', run: listMuscles, description: 'The muscles in the atlas. With a query, also what each matching muscle does.',
    properties: { query: text('Gym or anatomical name, e.g. "rotator cuff"') } },
];

/** Message for the first invalid argument, or null. */
function invalid(tool, args) {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return 'arguments must be an object';
  for (const k of tool.required ?? []) if (args[k] === undefined || args[k] === '') return `"${k}" is required`;
  for (const [k, v] of Object.entries(args)) {
    const p = Object.hasOwn(tool.properties, k) ? tool.properties[k] : null;
    if (!p) return `unknown argument "${k}"`;
    if (p.type === 'integer' ? !Number.isInteger(v) || v < p.minimum || v > p.maximum : typeof v !== 'string' || v.length > (p.maxLength ?? Infinity)) return `invalid value for "${k}"`;
    if (p.enum && !p.enum.includes(v)) return `"${k}" must be one of: ${p.enum.join(', ')}`;
  }
  return null;
}

class RpcError extends Error { constructor(code, message) { super(message); this.code = code; } }

function handle(method, params = {}) {
  if (method === 'initialize') return {
    protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0],
    capabilities: { tools: {} }, serverInfo: { name: 'exercise-muscle-atlas', version },
    instructions: 'Numbers are published EMG values. Give the source with a number, and never invent one for an unmeasured exercise.',
  };
  if (method === 'ping') return {};
  if (method === 'tools/list') return { tools: TOOLS.map(({ name, description, properties, required = [] }) => ({
    name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: false },
  })) };
  if (method === 'tools/call') {
    const tool = TOOLS.find((t) => t.name === params.name);
    if (!tool) throw new RpcError(-32602, `Unknown tool: ${params.name}`);
    const args = params.arguments ?? {}, problem = invalid(tool, args);
    // Tool problems go back as a result the assistant can read and correct, not as a protocol error.
    try {
      if (problem) throw new Error(problem);
      return { content: [{ type: 'text', text: JSON.stringify(tool.run(args)) }] };
    } catch (e) { return { content: [{ type: 'text', text: e.message }], isError: true }; }
  }
  throw new RpcError(-32601, `Unknown method: ${method}`);
}

const send = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return send({ id: null, error: { code: -32700, message: 'Invalid JSON' } }); }
  if (typeof msg?.method !== 'string') return send({ id: msg?.id ?? null, error: { code: -32600, message: 'Invalid request' } });
  if (msg.id === undefined) return; // notification
  try { send({ id: msg.id, result: handle(msg.method, msg.params) }); }
  catch (e) { send({ id: msg.id, error: { code: e.code ?? -32603, message: e.message } }); }
});
